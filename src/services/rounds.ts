import {
  createRound,
  getRound,
  getRoundProgress,
  insertSession,
  listSessionsForRound,
  syncRoundProgress,
  updateSessionEvaluation,
  upsertFromCorrections,
} from '../data';
import type {
  ExerciseType,
  Profile,
  RoundProgress,
  SessionSummary,
} from '../navigation/types';
import type { FollowUpContext, GeneratedExercise } from '../ai/tutor';
import {
  generateExercise,
  generateFollowUpExercise,
} from '../ai/tutor';
import { getPromptForProfile } from '../data/prompts';
import { createId } from '../utils/id';
import { logDebug } from './debugLog';

export const ROUND_SIZE = 3;

export const ROUND_QUESTION_TYPES: ExerciseType[] = [
  'multiple_choice',
  'short_answer',
  'multiple_choice',
];

const inFlight = new Map<string, Promise<string>>();

export type RoundStartResult = {
  roundId: string;
  sessionId: string;
};

function fallbackExercise(
  profile: Profile,
  type: ExerciseType,
): GeneratedExercise {
  if (type === 'short_answer') {
    return {
      type: 'short_answer',
      prompt: getPromptForProfile(profile),
      exercise: null,
    };
  }
  return {
    type: 'paragraph',
    prompt: getPromptForProfile(profile),
    exercise: null,
  };
}

export function targetErrorTypeFromSummary(
  weakSpotsSummary: string,
): string | null {
  const first = weakSpotsSummary
    .split(',')
    .map(part => part.trim())
    .find(part => part.length > 0);
  if (!first) {
    return null;
  }
  const [type] = first.split(':');
  return type?.trim() || null;
}

export async function startRound(
  profile: Profile,
  weakSpotsSummary = '',
  targetErrorType?: string | null,
): Promise<RoundStartResult> {
  const target =
    targetErrorType?.trim()
    || targetErrorTypeFromSummary(weakSpotsSummary)
    || profile.focusAreas[0]
    || 'Grammar';
  const round = await createRound(target, ROUND_SIZE);
  const type = ROUND_QUESTION_TYPES[0];
  const context: FollowUpContext = {
    targetErrorType: target,
    roundIndex: 0,
    roundSize: ROUND_SIZE,
  };

  let generated: GeneratedExercise;
  try {
    generated = await generateFollowUpExercise(
      type,
      context,
      profile,
      weakSpotsSummary,
    );
  } catch (error) {
    logDebug(
      'rounds',
      `first question generation failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    generated = fallbackExercise(profile, type);
  }

  const sessionId = createId('s_');
  await insertSession(sessionId, generated.prompt, generated.type, generated.exercise, {
    roundId: round.id,
    roundIndex: 0,
    roundSize: ROUND_SIZE,
  });
  return { roundId: round.id, sessionId };
}

function previousFromSession(session: SessionSummary): FollowUpContext['previous'] {
  if (session.type === 'multiple_choice' && session.exercise) {
    const chosen =
      session.chosenIndex != null
        ? session.exercise.options[session.chosenIndex]
        : '';
    return {
      type: session.type,
      prompt: session.exercise.question,
      answer: chosen,
      correct: session.chosenIndex === session.exercise.answerIndex,
      correctAnswer:
        session.exercise.options[session.exercise.answerIndex] ?? '',
      explanation: session.exercise.explanation,
    };
  }
  return {
    type: session.type,
    prompt: session.prompt,
    answer: session.response,
    correct:
      session.evaluation != null &&
      session.evaluation.corrections.length === 0,
    corrections: session.evaluation?.corrections ?? [],
  };
}

export async function prepareNextRoundQuestion(
  roundId: string,
  profile: Profile,
  weakSpotsSummary = '',
): Promise<string> {
  const pending = inFlight.get(roundId);
  if (pending) {
    return pending;
  }
  const task = (async () => {
    const progress = await getRoundProgress(roundId);
    if (!progress) {
      throw new Error('Round not found.');
    }
    const sessions = await listSessionsForRound(roundId);
    const existing = sessions.find(
      session => session.roundIndex === progress.answered,
    );
    if (existing) {
      return existing.id;
    }
    const nextIndex = progress.answered;
    if (nextIndex >= progress.size) {
      throw new Error('Round is already complete.');
    }
    const previous = sessions[sessions.length - 1];
    const type = ROUND_QUESTION_TYPES[nextIndex] ?? 'multiple_choice';
    const context: FollowUpContext = {
      targetErrorType: progress.targetErrorType ?? 'Grammar',
      roundIndex: nextIndex,
      roundSize: progress.size,
      previous: previous ? previousFromSession(previous) : undefined,
    };

    let generated: GeneratedExercise;
    try {
      generated = await generateFollowUpExercise(
        type,
        context,
        profile,
        weakSpotsSummary,
      );
    } catch (error) {
      logDebug(
        'rounds',
        `follow-up generation failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      try {
        generated = await generateExercise(type, profile, weakSpotsSummary);
      } catch {
        generated = fallbackExercise(profile, type);
      }
    }

    const sessionId = createId('s_');
    await insertSession(sessionId, generated.prompt, generated.type, generated.exercise, {
      roundId,
      roundIndex: nextIndex,
      roundSize: progress.size,
    });
    return sessionId;
  })();
  inFlight.set(roundId, task);
  try {
    return await task;
  } finally {
    inFlight.delete(roundId);
  }
}

export async function recordRoundAnswerMistake(
  session: SessionSummary,
  targetErrorType: string | null,
): Promise<void> {
  if (
    session.type !== 'multiple_choice' ||
    !session.exercise ||
    session.chosenIndex == null ||
    session.chosenIndex === session.exercise.answerIndex
  ) {
    return;
  }
  const chosen = session.exercise.options[session.chosenIndex];
  const correct = session.exercise.options[session.exercise.answerIndex];
  if (!chosen || !correct || !targetErrorType) {
    return;
  }
  const correction = {
    original_phrase: chosen,
    corrected_phrase: correct,
    error_type: targetErrorType,
    explanation: session.exercise.explanation,
    quick_tip: `Remember the correct form: ${correct}`,
  };
  await upsertFromCorrections(
    [correction],
    Date.now(),
    { sourceQuestion: session.exercise.question },
  );
  await updateSessionEvaluation(session.id, {
    has_errors: true,
    corrections: [correction],
    improved_paragraph: '',
    strengths: '',
  }).catch(() => {});
}

export async function finishRound(roundId: string): Promise<RoundProgress | null> {
  return syncRoundProgress(roundId);
}

export async function getRoundForResult(
  roundId: string,
): Promise<RoundProgress | null> {
  return getRoundProgress(roundId);
}

export async function getRoundById(roundId: string) {
  return getRound(roundId);
}
