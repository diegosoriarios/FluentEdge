import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import {
  ChecksumMismatchError,
  ConfigError,
  DownloadError,
  LowStorageError,
  assertModelConfigured,
  checkFreeSpace,
  deleteModelFiles,
  findExistingTask,
  getDownloadedVariant,
  removePartFile,
  startDownload,
  toManagerError,
  watchTask,
} from '../services/modelManager';
import type {
  DownloadCallbacks,
  ManagedDownload,
  NetworkChoice,
} from '../services/modelManager';
import { BACKGROUND_DOWNLOAD_ENABLED } from '../services/modelManager';
import type { ModelVariant } from '../ai/modelConfig';
import {
  checkDeviceCapabilities,
} from '../services/deviceCapabilities';
import type { DeviceCapability } from '../services/deviceCapabilities';
import {
  ensureModelLoaded,
  evaluateWriting,
  generateClozeReviewQuestion as generateClozeReviewQuestionTutor,
  generateExercise as generateExerciseTutor,
  generateFollowUpExercise as generateFollowUpExerciseTutor,
  generateMicroLesson as generateMicroLessonTutor,
  isGenerationInFlight,
  releaseModel as releaseTutorModel,
} from '../ai/tutor';
import type {
  ClozeMistakeInput,
  EvaluateCallbacks,
  FollowUpContext,
  GeneratedExercise,
} from '../ai/tutor';
import {
  clearExerciseCache,
  enqueueGeneration,
} from '../services/exerciseCache';
import type {
  Evaluation,
  ExerciseType,
  MultipleChoiceExercise,
  Profile,
} from '../navigation/types';
import { ensureNotificationPermission } from '../notifications/dailyQuestion';
import { logDebug } from '../services/debugLog';

export type ModelState =
  | 'not-downloaded'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'ready'
  | 'error';

type ModelContextValue = {
  modelState: ModelState;
  progress: number;
  errorMessage: string | null;
  activeVariant: ModelVariant;
  deviceCapability: DeviceCapability | null;
  pauseSupported: boolean;
  refreshCapability: () => Promise<void>;
  startDownload: (network: NetworkChoice, variant?: ModelVariant) => void;
  pauseDownload: () => void;
  resumeDownload: () => void;
  cancelDownload: () => void;
  deleteModel: (variant?: ModelVariant) => void;
  evaluate: (
    profile: Profile,
    prompt: string,
    response: string,
    weakSpotsSummary?: string,
    callbacks?: EvaluateCallbacks,
    type?: ExerciseType,
  ) => Promise<Evaluation>;
  generatePrompt: (profile: Profile, weakSpotsSummary?: string) => Promise<string>;
  generateExercise: (
    profile: Profile,
    type: ExerciseType,
    weakSpotsSummary?: string,
  ) => Promise<GeneratedExercise>;
  generateFollowUpExercise: (
    profile: Profile,
    type: ExerciseType,
    context: FollowUpContext,
    weakSpotsSummary?: string,
  ) => Promise<GeneratedExercise>;
  generateClozeReviewQuestion: (
    mistake: ClozeMistakeInput,
    profile: Profile,
  ) => Promise<MultipleChoiceExercise>;
  generateMicroLesson: (
    errorType: string,
    profile: Profile,
  ) => Promise<string>;
};

const ModelContext = createContext<ModelContextValue | null>(null);

export const MODEL_IDLE_RELEASE_MS = 60_000;
export const MODEL_RELEASE_RETRY_MS = 15_000;

function describeError(error: unknown): string {
  if (error instanceof LowStorageError) {
    return 'Not enough free storage on this device. Free up space and try again.';
  }
  if (error instanceof ChecksumMismatchError) {
    return 'Download failed verification. The file was removed — please retry.';
  }
  if (error instanceof ConfigError) {
    return error.message;
  }
  if (error instanceof DownloadError) {
    return `Download failed${error.code ? ` (code ${error.code})` : ''}. Retrying resumes where it stopped.`;
  }
  return error instanceof Error ? error.message : 'Unexpected error.';
}

export function ModelProvider({ children }: { children: ReactNode }) {
  const [modelState, setModelState] = useState<ModelState>('not-downloaded');
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeVariant, setActiveVariant] = useState<ModelVariant>('full');
  const [deviceCapability, setDeviceCapability] =
    useState<DeviceCapability | null>(null);
  const taskRef = useRef<ManagedDownload | null>(null);
  const releaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevStateRef = useRef<ModelState>(modelState);
  const modelStateRef = useRef(modelState);
  const activeVariantRef = useRef(activeVariant);

  useEffect(() => {
    if (prevStateRef.current !== modelState) {
      logDebug('model', `state ${prevStateRef.current} -> ${modelState}`);
      prevStateRef.current = modelState;
    }
  }, [modelState]);

  const makeCallbacks = useCallback((): DownloadCallbacks => {
    return {
      onProgress: percent => setProgress(percent),
      onVerifying: () => setModelState('verifying'),
      onReady: () => {
        taskRef.current = null;
        setProgress(1);
        setErrorMessage(null);
        setModelState('ready');
      },
      onError: error => {
        taskRef.current = null;
        setErrorMessage(describeError(error));
        setModelState('error');
      },
    };
  }, []);

  const refreshCapability = useCallback(async () => {
    try {
      setDeviceCapability(await checkDeviceCapabilities());
    } catch (error) {
      console.warn('Failed to check device capabilities', error);
    }
  }, []);

  const prewarmModel = useCallback(() => {
    if (modelStateRef.current !== 'ready') {
      return;
    }
    ensureModelLoaded(activeVariantRef.current)
      .then(() => {
        logDebug('model', 'model pre-warmed');
      })
      .catch(error => {
        logDebug('model', 'pre-warm failed', error);
      });
  }, []);

  useEffect(() => {
    modelStateRef.current = modelState;
    if (modelState === 'ready') {
      prewarmModel();
    }
  }, [modelState, prewarmModel]);

  useEffect(() => {
    activeVariantRef.current = activeVariant;
  }, [activeVariant]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await refreshCapability();
      try {
        const downloaded = await getDownloadedVariant();
        logDebug('model', `startup: downloaded variant = ${downloaded ?? 'none'}`);
        if (downloaded && !cancelled) {
          setActiveVariant(downloaded);
          setProgress(1);
          setModelState('ready');
          return;
        }
        for (const variant of ['full', 'small'] as ModelVariant[]) {
          const existing = await findExistingTask(variant);
          if (existing && !cancelled && BACKGROUND_DOWNLOAD_ENABLED) {
            taskRef.current = {
              pause: () => {
                existing.pause().catch(() => {});
              },
              resume: () => {
                existing.resume().catch(() => {});
              },
              stop: () => {
                existing.stop().catch(() => {});
              },
            };
            setActiveVariant(variant);
            setProgress(
              existing.bytesTotal > 0
                ? existing.bytesDownloaded / existing.bytesTotal
                : 0,
            );
            setModelState(
              existing.state === 'PAUSED' ? 'paused' : 'downloading',
            );
            watchTask(existing, variant, makeCallbacks());
            return;
          }
        }
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(describeError(toManagerError(error)));
          setModelState('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [makeCallbacks, refreshCapability]);

  const startDownloadImpl = useCallback(
    (network: NetworkChoice, variant: ModelVariant = 'full') => {
      logDebug('model', `startDownload requested network=${network} variant=${variant}`);
      try {
        assertModelConfigured(variant);
      } catch (error) {
        setErrorMessage(describeError(toManagerError(error)));
        setModelState('error');
        return;
      }
      checkFreeSpace(variant)
        .then(async () => {
          try {
            const granted = await ensureNotificationPermission();
            logDebug('model', `notification permission granted=${granted}`);
          } catch (error) {
            logDebug('model', 'notification permission request failed', error);
          }
          setActiveVariant(variant);
          taskRef.current = startDownload(variant, network, makeCallbacks());
          setProgress(0);
          setErrorMessage(null);
          setModelState('downloading');
        })
        .catch(error => {
          setErrorMessage(describeError(toManagerError(error)));
          setModelState('error');
        });
    },
    [makeCallbacks],
  );

  const pauseDownload = useCallback(() => {
    logDebug('model', 'pause requested');
    taskRef.current?.pause();
    setModelState('paused');
  }, []);

  const resumeDownload = useCallback(() => {
    logDebug('model', 'resume requested');
    taskRef.current?.resume();
    setModelState('downloading');
  }, []);

  const cancelDownload = useCallback(async () => {
    logDebug('model', 'cancel requested');
    taskRef.current?.stop();
    taskRef.current = null;
    await removePartFile(activeVariant).catch(() => {});
    setProgress(0);
    setErrorMessage(null);
    setModelState('not-downloaded');
  }, [activeVariant]);

  const deleteModelImpl = useCallback(
    async (variant: ModelVariant = activeVariant) => {
      taskRef.current?.stop();
      taskRef.current = null;
      await releaseTutorModel().catch(() => {});
      clearExerciseCache();
      await deleteModelFiles(variant).catch(() => {});
      await refreshCapability();
      const remaining = await getDownloadedVariant().catch(() => null);
      if (remaining) {
        setActiveVariant(remaining);
        setModelState('ready');
      } else {
        setProgress(0);
        setErrorMessage(null);
        setModelState('not-downloaded');
      }
    },
    [activeVariant, refreshCapability],
  );

  const evaluate = useCallback(
    async (
      profile: Profile,
      prompt: string,
      response: string,
      weakSpotsSummary = '',
      callbacks?: EvaluateCallbacks,
      type: ExerciseType = 'paragraph',
    ) => {
      return evaluateWriting(
        profile,
        prompt,
        response,
        weakSpotsSummary,
        callbacks,
        type,
      );
    },
    [],
  );

  const generatePrompt = useCallback(
    async (profile: Profile, weakSpotsSummary = '') => {
      const generated = await enqueueGeneration(() =>
        generateExerciseTutor('paragraph', profile, weakSpotsSummary),
      );
      return generated.prompt;
    },
    [],
  );

  const generateExercise = useCallback(
    async (profile: Profile, type: ExerciseType, weakSpotsSummary = '') => {
      return enqueueGeneration(() =>
        generateExerciseTutor(type, profile, weakSpotsSummary),
      );
    },
    [],
  );

  const generateFollowUpExercise = useCallback(
    async (
      profile: Profile,
      type: ExerciseType,
      context: FollowUpContext,
      weakSpotsSummary = '',
    ) => {
      return enqueueGeneration(() =>
        generateFollowUpExerciseTutor(type, context, profile, weakSpotsSummary),
      );
    },
    [],
  );

  const generateClozeReviewQuestion = useCallback(
    async (mistake: ClozeMistakeInput, profile: Profile) => {
      return enqueueGeneration(() =>
        generateClozeReviewQuestionTutor(mistake, profile),
      );
    },
    [],
  );

  const generateMicroLesson = useCallback(
    async (errorType: string, profile: Profile) => {
      return generateMicroLessonTutor(errorType, profile);
    },
    [],
  );

  useEffect(() => {
    const clearReleaseTimer = () => {
      if (releaseTimerRef.current != null) {
        clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
      }
    };
    const scheduleRelease = (delay: number = MODEL_IDLE_RELEASE_MS) => {
      if (releaseTimerRef.current != null) {
        return;
      }
      releaseTimerRef.current = setTimeout(() => {
        releaseTimerRef.current = null;
        if (isGenerationInFlight()) {
          logDebug('ai', 'release deferred, generation in flight');
          scheduleRelease(MODEL_RELEASE_RETRY_MS);
          return;
        }
        logDebug('ai', 'idle timeout reached, releasing model');
        releaseTutorModel().catch(() => {});
      }, delay);
    };
    const subscription = AppState.addEventListener('change', state => {
      if (state.match('background')) {
        scheduleRelease();
      } else if (state === 'active') {
        clearReleaseTimer();
        prewarmModel();
      }
    });
    return () => {
      subscription.remove();
      clearReleaseTimer();
    };
  }, [prewarmModel]);

  const value = useMemo(
    () => ({
      modelState,
      progress,
      errorMessage,
      activeVariant,
      deviceCapability,
      pauseSupported: BACKGROUND_DOWNLOAD_ENABLED,
      refreshCapability,
      startDownload: startDownloadImpl,
      pauseDownload,
      resumeDownload,
      cancelDownload,
      deleteModel: deleteModelImpl,
      evaluate,
      generatePrompt,
      generateExercise,
      generateFollowUpExercise,
      generateClozeReviewQuestion,
      generateMicroLesson,
    }),
    [
      modelState,
      progress,
      errorMessage,
      activeVariant,
      deviceCapability,
      refreshCapability,
      startDownloadImpl,
      pauseDownload,
      resumeDownload,
      cancelDownload,
        deleteModelImpl,
        evaluate,
        generatePrompt,
        generateExercise,
        generateFollowUpExercise,
        generateClozeReviewQuestion,
        generateMicroLesson,
      ],
    );

  return <ModelContext.Provider value={value}>{children}</ModelContext.Provider>;
}

export function useModel(): ModelContextValue {
  const value = useContext(ModelContext);
  if (!value) {
    throw new Error('useModel must be used within ModelProvider');
  }
  return value;
}
