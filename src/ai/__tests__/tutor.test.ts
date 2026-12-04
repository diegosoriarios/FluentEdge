import type { Profile } from '../../navigation/types';
import { Platform } from 'react-native';
import { initLlama } from 'llama.rn';
import {
  buildClozeReviewSystemPrompt,
  buildExerciseGenSystemPrompt,
  buildFollowUpSystemPrompt,
  buildGradingSystemPrompt,
  buildMicroLessonSystemPrompt,
  buildPromptGenSystemPrompt,
  cleanGeneratedPrompt,
  ensureModelLoaded,
  evaluateWriting,
  filterPhantomCorrections,
  generateClozeReviewQuestion,
  generateExercise,
  generateMicroLesson,
  isEvaluation,
  isGenerationInFlight,
  isLowQualityPrompt,
  isMultipleChoice,
  parseEvaluation,
  parseMultipleChoice,
  releaseModel,
  sanitizeForGrading,
} from '../tutor';

jest.mock('llama.rn', () => ({
  initLlama: jest.fn(),
}));

jest.mock('../../services/modelManager', () => ({
  getVerifiedModelPath: jest.fn(() =>
    Promise.resolve('/tmp/documents/model.gguf'),
  ),
}));

const PROFILE: Profile = {
  level: 'B1',
  goal: 'business',
  nativeLanguage: 'Portuguese',
  focusAreas: ['grammar', 'tone'],
  completedAt: '2026-09-12T00:00:00.000Z',
};

const VALID_EVALUATION = {
  has_errors: true,
  corrections: [
    {
      original_phrase: 'he go to school',
      corrected_phrase: 'he goes to school',
      error_type: 'Subject-Verb Agreement',
      explanation: 'Third person singular takes -s in present simple.',
      quick_tip: 'He/she/it + verb-s.',
    },
  ],
  improved_paragraph: 'He goes to school every day.',
  strengths: 'Good vocabulary range.',
};

describe('buildGradingSystemPrompt', () => {
  it('includes profile fields and weak spots summary', () => {
    const prompt = buildGradingSystemPrompt(
      PROFILE,
      'verb_tense:12, articles:3',
    );
    expect(prompt).toContain('- Level: B1');
    expect(prompt).toContain('- Native language: Portuguese');
    expect(prompt).toContain('- Goal: business');
    expect(prompt).toContain('- Focus: grammar, tone');
    expect(prompt).toContain('- Recurring mistakes: verb_tense:12, articles:3');
    expect(prompt).toContain('Respond ONLY with JSON matching the given schema.');
  });

  it('omits the recurring mistakes line when the summary is empty', () => {
    const prompt = buildGradingSystemPrompt(PROFILE, '');
    expect(prompt).not.toContain('Recurring mistakes');
  });

  it('falls back when native language is missing and focus is empty', () => {
    const prompt = buildGradingSystemPrompt({
      ...PROFILE,
      nativeLanguage: null,
      focusAreas: [],
    });
    expect(prompt).toContain('- Native language: not provided');
    expect(prompt).toContain('- Focus: grammar');
  });
});

describe('buildPromptGenSystemPrompt', () => {
  it('targets prompt generation and includes the profile', () => {
    const prompt = buildPromptGenSystemPrompt(PROFILE, 'word_choice:7');
    expect(prompt).toContain('Write one practice prompt');
    expect(prompt).toContain('- Level: B1');
    expect(prompt).toContain('- Recurring mistakes: word_choice:7');
    expect(prompt).toContain('Respond ONLY with the prompt text.');
    expect(prompt).not.toContain('JSON');
  });

  it('omits the recurring mistakes line when the summary is empty', () => {
    const prompt = buildPromptGenSystemPrompt(PROFILE, '');
    expect(prompt).not.toContain('Recurring mistakes');
  });

  it('forbids fill-in-the-blank and multiple-choice tasks', () => {
    const prompt = buildPromptGenSystemPrompt(PROFILE, '');
    expect(prompt).toContain(
      'Never write fill-in-the-blank, multiple-choice, matching, or single-word-answer tasks.',
    );
    expect(prompt).toContain('The task must be open-ended');
  });

  it('tells the grader to ignore artifacts and identical corrections', () => {
    const prompt = buildGradingSystemPrompt(PROFILE, '');
    expect(prompt).toContain(
      'Ignore stray symbols, emojis, or accidental punctuation artifacts',
    );
    expect(prompt).toContain(
      'Never report a correction whose corrected phrase is identical to the original phrase.',
    );
    expect(prompt).toContain(
      'If you are not sure there is an error, do not report a correction.',
    );
    expect(prompt).toContain('saying why the original is wrong');
  });
});

describe('sanitizeForGrading', () => {
  it('strips stray symbols and emoji but keeps words', () => {
    expect(sanitizeForGrading('He goes *to school# every day.')).toBe(
      'He goes to school every day.',
    );
    expect(sanitizeForGrading('I am happy 🙂 today')).toBe(
      'I am happy  today',
    );
  });

  it('keeps legitimate prose punctuation and numbers', () => {
    const text = 'She said "wait" — then left. I have 2 cats: both sleep.';
    expect(sanitizeForGrading(text)).toBe(text);
  });

  it('preserves Spanish letters and marks', () => {
    const text = '¿Qué dices? ¡Muy bien! El niño tiene corazón.';
    expect(sanitizeForGrading(text)).toBe(text);
  });
});

describe('filterPhantomCorrections', () => {
  const base = {
    has_errors: true,
    improved_paragraph: 'x',
    strengths: 'y',
  };

  it('drops corrections whose phrases are identical', () => {
    const evaluation = filterPhantomCorrections({
      ...base,
      corrections: [
        {
          original_phrase: 'we are seeing a positive result',
          corrected_phrase: 'we are seeing a positive result',
          error_type: 'Word Choice',
          explanation: 'why',
          quick_tip: 'tip',
        },
      ],
    });
    expect(evaluation.corrections).toHaveLength(0);
    expect(evaluation.has_errors).toBe(false);
  });

  it('drops corrections that differ only by case or punctuation', () => {
    const evaluation = filterPhantomCorrections({
      ...base,
      corrections: [
        {
          original_phrase: 'We are seeing a positive result.',
          corrected_phrase: 'we are seeing a positive result',
          error_type: 'Word Choice',
          explanation: 'why',
          quick_tip: 'tip',
        },
      ],
    });
    expect(evaluation.corrections).toHaveLength(0);
    expect(evaluation.has_errors).toBe(false);
  });

  it('keeps genuine corrections and the has_errors flag', () => {
    const evaluation = filterPhantomCorrections({
      ...base,
      corrections: [
        {
          original_phrase: 'we is seeing a positive result',
          corrected_phrase: 'we are seeing a positive result',
          error_type: 'Subject-Verb Agreement',
          explanation: 'why',
          quick_tip: 'tip',
        },
      ],
    });
    expect(evaluation.corrections).toHaveLength(1);
    expect(evaluation.has_errors).toBe(true);
  });

  it('drops corrections whose explanation claims there is no error', () => {
    const evaluation = filterPhantomCorrections({
      ...base,
      corrections: [
        {
          original_phrase: 'He go to school.',
          corrected_phrase: 'He goes to school.',
          error_type: 'Subject-Verb Agreement',
          explanation: 'No error, the sentence is fine.',
          quick_tip: 'Keep it up!',
        },
      ],
    });
    expect(evaluation.corrections).toHaveLength(0);
    expect(evaluation.has_errors).toBe(false);
  });

  it('drops corrections with Spanish no-error explanations', () => {
    const evaluation = filterPhantomCorrections({
      ...base,
      corrections: [
        {
          original_phrase: 'Ella fue al mercado.',
          corrected_phrase: 'Ella fue al mercado ayer.',
          error_type: 'Word Choice',
          explanation: 'Sin error, la frase es correcta.',
          quick_tip: 'Ningún cambio necesario.',
        },
      ],
    });
    expect(evaluation.corrections).toHaveLength(0);
    expect(evaluation.has_errors).toBe(false);
  });

  it('keeps corrections whose explanations explain the mistake', () => {
    const evaluation = filterPhantomCorrections({
      ...base,
      corrections: [
        {
          original_phrase: 'He go to school.',
          corrected_phrase: 'He goes to school.',
          error_type: 'Subject-Verb Agreement',
          explanation:
            'Third person singular takes -s in the present simple.',
          quick_tip: 'He/she/it + verb-s.',
        },
        {
          original_phrase: 'Ella fue al mercado.',
          corrected_phrase: 'Ella fue al mercado ayer.',
          error_type: 'Word Choice',
          explanation: 'La frase original no indica cuándo ocurrió.',
          quick_tip: 'Añade un marcador de tiempo.',
        },
      ],
    });
    expect(evaluation.corrections).toHaveLength(2);
    expect(evaluation.has_errors).toBe(true);
  });
});

describe('isLowQualityPrompt', () => {
  it('rejects fill-in-the-blank prompts', () => {
    expect(isLowQualityPrompt('I ___ here since 2019.')).toBe(true);
    expect(isLowQualityPrompt('She __ the report yesterday.')).toBe(true);
  });

  it('rejects explicit fill-blank or choose instructions', () => {
    expect(isLowQualityPrompt('Fill in the blank with the right word.')).toBe(
      true,
    );
    expect(
      isLowQualityPrompt('Choose the correct option to complete the sentence.'),
    ).toBe(true);
  });

  it('rejects multiple-choice option lists', () => {
    expect(
      isLowQualityPrompt(
        'Which sentence is correct?\na) We discussed about the plan.\nb) We discussed the plan.',
      ),
    ).toBe(true);
    expect(
      isLowQualityPrompt('Pick one:\n(A) email\n(B) report\n(C) memo'),
    ).toBe(true);
  });

  it('accepts open-ended writing prompts', () => {
    expect(
      isLowQualityPrompt(
        'Write a short email to a colleague apologizing for missing a meeting and proposing a new time.',
      ),
    ).toBe(false);
    expect(
      isLowQualityPrompt(
        'Describe a city street as if it were a character with a personality.',
      ),
    ).toBe(false);
  });
});

describe('language parameterization', () => {
  it('builds a Spanish grading prompt with taxonomy and explanation language', () => {
    const prompt = buildGradingSystemPrompt(
      { ...PROFILE, targetLanguage: 'es', explanationLanguage: 'en' },
      'ser_vs_estar:4',
    );
    expect(prompt).toContain('You are a Spanish writing tutor.');
    expect(prompt).toContain('- Explanation language: English');
    expect(prompt).toContain('Ser vs Estar');
    expect(prompt).toContain('natural Spanish');
    expect(prompt).toContain('in English');
  });

  it('defaults the explanation language to the target language', () => {
    const prompt = buildGradingSystemPrompt({ ...PROFILE, targetLanguage: 'es' });
    expect(prompt).toContain('- Explanation language: Spanish');
  });

  it('targets Spanish in prompt generation', () => {
    const prompt = buildPromptGenSystemPrompt({ ...PROFILE, targetLanguage: 'es' });
    expect(prompt).toContain('You are a Spanish writing tutor.');
    expect(prompt).toContain('in Spanish');
  });

  it('defaults to English when no language is set', () => {
    const prompt = buildGradingSystemPrompt(PROFILE);
    expect(prompt).toContain('You are an English writing tutor.');
    expect(prompt).toContain('Verb Tense');
  });
});

describe('cleanGeneratedPrompt', () => {
  it('keeps plain text as-is', () => {
    expect(cleanGeneratedPrompt('  Describe your morning routine. ')).toBe(
      'Describe your morning routine.',
    );
  });

  it('strips markdown fences', () => {
    expect(cleanGeneratedPrompt('```\nDescribe your city.\n```')).toBe(
      'Describe your city.',
    );
  });

  it('strips wrapping quotes', () => {
    expect(cleanGeneratedPrompt('"Describe your city."')).toBe(
      'Describe your city.',
    );
  });
});

describe('isEvaluation', () => {
  it('accepts a valid evaluation', () => {
    expect(isEvaluation(VALID_EVALUATION)).toBe(true);
  });

  it('rejects non-objects', () => {
    expect(isEvaluation(null)).toBe(false);
    expect(isEvaluation('text')).toBe(false);
    expect(isEvaluation([])).toBe(false);
  });

  it('rejects wrong field types', () => {
    expect(isEvaluation({ ...VALID_EVALUATION, has_errors: 'yes' })).toBe(false);
    expect(
      isEvaluation({ ...VALID_EVALUATION, corrections: 'none' }),
    ).toBe(false);
  });

  it('rejects corrections with missing fields', () => {
    const broken = {
      ...VALID_EVALUATION,
      corrections: [{ original_phrase: 'x' }],
    };
    expect(isEvaluation(broken)).toBe(false);
  });
});

describe('parseEvaluation', () => {
  it('parses plain JSON', () => {
    expect(parseEvaluation(JSON.stringify(VALID_EVALUATION))).toEqual(
      VALID_EVALUATION,
    );
  });

  it('parses JSON wrapped in markdown fences', () => {
    const fenced = '```json\n' + JSON.stringify(VALID_EVALUATION) + '\n```';
    expect(parseEvaluation(fenced)).toEqual(VALID_EVALUATION);
  });

  it('parses JSON wrapped in XML-style tags', () => {
    const tagged = '<json>\n' + JSON.stringify(VALID_EVALUATION) + '\n</json>';
    expect(parseEvaluation(tagged)).toEqual(VALID_EVALUATION);
  });

  it('parses JSON with prose before and after', () => {
    const noisy =
      'Here is my evaluation:\n' +
      JSON.stringify(VALID_EVALUATION) +
      '\nHope this helps!';
    expect(parseEvaluation(noisy)).toEqual(VALID_EVALUATION);
  });

  it('throws when no JSON object is present', () => {
    expect(() => parseEvaluation('<json>no object here</json>')).toThrow();
  });

  it('throws on malformed JSON', () => {
    expect(() => parseEvaluation('{not json}')).toThrow();
  });

  it('throws on schema-violating JSON', () => {
    expect(() => parseEvaluation('{"has_errors": true}')).toThrow();
  });
});

const VALID_MCQ = {
  question: 'Which sentence is correct?',
  options: ['She like tea.', 'She likes tea.', 'She liking tea.'],
  answer_index: 1,
  explanation: 'Third person singular takes -s in present simple.',
};

describe('parseMultipleChoice', () => {
  it('parses plain JSON and maps answer_index to answerIndex', () => {
    const parsed = parseMultipleChoice(JSON.stringify(VALID_MCQ));
    expect(parsed.answerIndex).toBe(1);
    expect(parsed.options).toHaveLength(3);
    expect(parsed.question).toContain('correct');
  });

  it('parses fenced JSON with prose around it', () => {
    const noisy =
      'Here is your question:\n```json\n' +
      JSON.stringify(VALID_MCQ) +
      '\n```';
    expect(parseMultipleChoice(noisy).answerIndex).toBe(1);
  });

  it('rejects the wrong number of options', () => {
    expect(() =>
      parseMultipleChoice(
        JSON.stringify({ ...VALID_MCQ, options: ['a', 'b'] }),
      ),
    ).toThrow();
  });

  it('rejects duplicate options', () => {
    expect(() =>
      parseMultipleChoice(
        JSON.stringify({
          ...VALID_MCQ,
          options: ['She like tea.', 'She like tea.', 'She liking tea.'],
        }),
      ),
    ).toThrow();
  });

  it('rejects an out-of-range answer index', () => {
    expect(() =>
      parseMultipleChoice(JSON.stringify({ ...VALID_MCQ, answer_index: 3 })),
    ).toThrow();
  });

  it('rejects a missing explanation', () => {
    expect(() =>
      parseMultipleChoice(JSON.stringify({ ...VALID_MCQ, explanation: '  ' })),
    ).toThrow();
  });

  it('rejects an empty question', () => {
    expect(() =>
      parseMultipleChoice(JSON.stringify({ ...VALID_MCQ, question: '' })),
    ).toThrow();
  });

  it('rejects non-JSON output', () => {
    expect(() => parseMultipleChoice('no json here')).toThrow();
  });
});

describe('isMultipleChoice', () => {
  it('accepts a valid exercise object', () => {
    expect(
      isMultipleChoice({
        question: 'q',
        options: ['a', 'b', 'c'],
        answerIndex: 0,
        explanation: 'e',
      }),
    ).toBe(true);
  });

  it('rejects non-objects and bad fields', () => {
    expect(isMultipleChoice(null)).toBe(false);
    expect(isMultipleChoice('x')).toBe(false);
    expect(
      isMultipleChoice({
        question: 'q',
        options: ['a', 'b', 'c'],
        answerIndex: 7,
        explanation: 'e',
      }),
    ).toBe(false);
  });
});

describe('buildFollowUpSystemPrompt', () => {
  it('includes the round target and previous answer context', () => {
    const prompt = buildFollowUpSystemPrompt(
      'multiple_choice',
      {
        targetErrorType: 'Articles',
        roundIndex: 1,
        roundSize: 3,
        previous: {
          type: 'multiple_choice',
          prompt: 'She is ___ engineer.',
          answer: 'a',
          correct: false,
          correctAnswer: 'an',
          explanation: 'Use an before a vowel sound.',
        },
      },
      PROFILE,
      'articles:4',
    );
    expect(prompt).toContain('Round focus: Articles');
    expect(prompt).toContain('Question 2 of 3');
    expect(prompt).toContain('Previous question: "She is ___ engineer."');
    expect(prompt).toContain('Result: incorrect');
    expect(prompt).toContain('simpler, clearer example');
    expect(prompt).toContain('Respond ONLY with JSON');
  });

  it('asks for a short-answer follow-up when requested', () => {
    const prompt = buildFollowUpSystemPrompt(
      'short_answer',
      { targetErrorType: 'Verb Tense', roundIndex: 1, roundSize: 3 },
      PROFILE,
    );
    expect(prompt).toContain('1-3 sentences');
    expect(prompt).not.toContain('Respond ONLY with JSON');
  });
});

describe('buildExerciseGenSystemPrompt', () => {
  it('delegates paragraph to the open-ended prompt builder', () => {
    expect(buildExerciseGenSystemPrompt('paragraph', PROFILE, '')).toBe(
      buildPromptGenSystemPrompt(PROFILE, ''),
    );
  });

  it('asks for 1-3 sentence answers for short answer', () => {
    const prompt = buildExerciseGenSystemPrompt('short_answer', PROFILE, '');
    expect(prompt).toContain('1-3 sentences');
    expect(prompt).toContain(
      'Never write fill-in-the-blank, multiple-choice',
    );
    expect(prompt).toContain('Respond ONLY with the question text.');
  });

  it('asks for exactly three options for multiple choice', () => {
    const prompt = buildExerciseGenSystemPrompt('multiple_choice', PROFILE, '');
    expect(prompt).toContain('exactly 3 options');
    expect(prompt).toContain('Exactly one option is correct');
    expect(prompt).toContain('why each wrong option is incorrect');
    expect(prompt).toContain('Respond ONLY with JSON matching the given schema.');
  });
});

describe('buildGradingSystemPrompt short-answer variant', () => {
  it('grades brief answers to the question', () => {
    const prompt = buildGradingSystemPrompt(PROFILE, '', 'short_answer');
    expect(prompt).toContain('1-3 sentences');
    expect(prompt).toContain('answers the question correctly');
    expect(prompt).toContain(
      'corrected version of the response, same meaning and length',
    );
  });

  it('keeps the full-rewrite rule for paragraphs', () => {
    const prompt = buildGradingSystemPrompt(PROFILE, '', 'paragraph');
    expect(prompt).toContain('full rewrite, same meaning');
    expect(prompt).not.toContain('answers the question correctly');
  });
});

describe('ensureModelLoaded', () => {
  const initLlamaMock = jest.mocked(initLlama);
  const mockContext = { release: jest.fn() };

  beforeEach(() => {
    initLlamaMock.mockReset();
    initLlamaMock.mockResolvedValue(
      mockContext as unknown as Awaited<ReturnType<typeof initLlama>>,
    );
  });

  it('offloads to gpu on ios and falls back to cpu when it fails', async () => {
    initLlamaMock.mockRejectedValueOnce(new Error('metal unavailable'));
    const context = await ensureModelLoaded('full');
    expect(context).toBeDefined();
    expect(initLlamaMock).toHaveBeenCalledTimes(2);
    expect(initLlamaMock.mock.calls[0][0].n_gpu_layers).toBeGreaterThan(0);
    expect(initLlamaMock.mock.calls[1][0].n_gpu_layers).toBe(0);
    for (const [options] of initLlamaMock.mock.calls) {
      expect(typeof options.n_threads).toBe('number');
      expect(options.n_threads).toBeGreaterThan(0);
      expect(options.n_ctx).toBeGreaterThan(0);
    }
  });

  it('reuses the cached context on subsequent calls', async () => {
    await ensureModelLoaded('full');
    const callsBefore = initLlamaMock.mock.calls.length;
    await ensureModelLoaded('full');
    expect(initLlamaMock).toHaveBeenCalledTimes(callsBefore);
  });

  it('pins conservative context init params', async () => {
    initLlamaMock.mockReset();
    initLlamaMock.mockResolvedValue({
      release: jest.fn(),
    } as unknown as Awaited<ReturnType<typeof initLlama>>);
    await releaseModel();
    await ensureModelLoaded('full');
    const options = initLlamaMock.mock.calls[0][0];
    expect(options.flash_attn_type).toBe('off');
    expect(options.cache_type_k).toBe('f16');
    expect(options.cache_type_v).toBe('f16');
    expect(options.use_mlock).toBe(Platform.OS !== 'android');
  });
});

describe('generation serialization and release guard', () => {
  const initLlamaMock = jest.mocked(initLlama);
  let completionMock: jest.Mock;
  let contextMock: { release: jest.Mock; completion: jest.Mock };

  const flushAsync = async () => {
    await new Promise<void>(resolve => setTimeout(() => resolve(), 0));
    await new Promise<void>(resolve => setTimeout(() => resolve(), 0));
  };

  beforeEach(async () => {
    initLlamaMock.mockReset();
    completionMock = jest.fn(() =>
      Promise.resolve({ text: JSON.stringify(VALID_EVALUATION) }),
    );
    contextMock = {
      release: jest.fn(() => Promise.resolve()),
      completion: completionMock,
    };
    initLlamaMock.mockResolvedValue(
      contextMock as unknown as Awaited<ReturnType<typeof initLlama>>,
    );
    await releaseModel();
  });

  it('skips release while a completion is in flight', async () => {
    let resolveCompletion!: (value: { text: string }) => void;
    completionMock.mockImplementationOnce(
      () =>
        new Promise<{ text: string }>(resolve => {
          resolveCompletion = resolve;
        }),
    );

    const pending = evaluateWriting(PROFILE, 'Write about your day.', 'I goed home.');
    await flushAsync();
    expect(isGenerationInFlight()).toBe(true);

    await releaseModel();
    expect(contextMock.release).not.toHaveBeenCalled();

    resolveCompletion({ text: JSON.stringify(VALID_EVALUATION) });
    const evaluation = await pending;
    expect(evaluation.has_errors).toBe(true);
    await flushAsync();
    expect(isGenerationInFlight()).toBe(false);

    await releaseModel();
    expect(contextMock.release).toHaveBeenCalledTimes(1);
  });

  it('serializes overlapping generations on one context', async () => {
    let inside = false;
    let overlapped = false;
    completionMock.mockImplementation(async () => {
      if (inside) {
        overlapped = true;
      }
      inside = true;
      await new Promise<void>(resolve => setTimeout(() => resolve(), 5));
      inside = false;
      return { text: JSON.stringify(VALID_EVALUATION) };
    });

    await Promise.all([
      evaluateWriting(PROFILE, 'Describe your routine.', 'I go to work.'),
      generateExercise('paragraph', PROFILE),
    ]);
    expect(overlapped).toBe(false);
  });
});

describe('buildClozeReviewSystemPrompt', () => {
  it('embeds the mistake details and schema instructions', () => {
    const prompt = buildClozeReviewSystemPrompt(
      {
        errorType: 'Subject-Verb Agreement',
        originalPhrase: 'he go to school',
        correctedPhrase: 'he goes to school',
        explanation: 'Third person singular takes -s.',
      },
      PROFILE,
    );
    expect(prompt).toContain('he go to school');
    expect(prompt).toContain('he goes to school');
    expect(prompt).toContain('Subject-Verb Agreement');
    expect(prompt).toContain('exactly 3 options');
    expect(prompt).toContain("user's original incorrect wording");
  });
});

describe('buildMicroLessonSystemPrompt', () => {
  it('targets the error type with plain-text rules', () => {
    const prompt = buildMicroLessonSystemPrompt('Articles', PROFILE);
    expect(prompt).toContain('Mistake type: Articles');
    expect(prompt).toContain('at most 3 short sentences');
    expect(prompt).toContain('plain text only');
  });
});

describe('generateClozeReviewQuestion', () => {
  const initLlamaMock = jest.mocked(initLlama);

  beforeEach(async () => {
    initLlamaMock.mockReset();
    initLlamaMock.mockResolvedValue({
      release: jest.fn(() => Promise.resolve()),
      completion: jest.fn(() =>
        Promise.resolve({
          text: JSON.stringify({
            question: 'He ___ to school every day.',
            options: ['go', 'goes', 'gone'],
            answer_index: 1,
            explanation: 'Third person singular takes -s.',
          }),
        }),
      ),
    } as unknown as Awaited<ReturnType<typeof initLlama>>);
    await releaseModel();
  });

  it('returns a validated exercise from the model output', async () => {
    const exercise = await generateClozeReviewQuestion(
      {
        errorType: 'Subject-Verb Agreement',
        originalPhrase: 'he go to school',
        correctedPhrase: 'he goes to school',
        explanation: 'Third person singular takes -s.',
      },
      PROFILE,
    );
    expect(exercise).toEqual({
      question: 'He ___ to school every day.',
      options: ['go', 'goes', 'gone'],
      answerIndex: 1,
      explanation: 'Third person singular takes -s.',
    });
  });

  it('propagates schema validation failures', async () => {
    jest.mocked(initLlama).mockResolvedValueOnce({
      release: jest.fn(() => Promise.resolve()),
      completion: jest.fn(() =>
        Promise.resolve({ text: 'no json here' }),
      ),
    } as unknown as Awaited<ReturnType<typeof initLlama>>);
    await expect(
      generateClozeReviewQuestion(
        {
          errorType: 'x',
          originalPhrase: 'a b',
          correctedPhrase: 'a c',
          explanation: 'e',
        },
        PROFILE,
      ),
    ).rejects.toThrow();
  });
});

describe('generateMicroLesson', () => {
  const initLlamaMock = jest.mocked(initLlama);
  let completionMock: jest.Mock;

  beforeEach(async () => {
    initLlamaMock.mockReset();
    completionMock = jest.fn(() =>
      Promise.resolve({ text: 'Use "an" before vowel sounds.' }),
    );
    initLlamaMock.mockResolvedValue({
      release: jest.fn(() => Promise.resolve()),
      completion: completionMock,
    } as unknown as Awaited<ReturnType<typeof initLlama>>);
    await releaseModel();
  });

  it('returns the cleaned lesson and caches repeat requests', async () => {
    const first = await generateMicroLesson('Articles', PROFILE);
    expect(first).toBe('Use "an" before vowel sounds.');
    const second = await generateMicroLesson('Articles', PROFILE);
    expect(second).toBe(first);
    expect(completionMock).toHaveBeenCalledTimes(1);
  });

  it('regenerates for a different error type', async () => {
    await generateMicroLesson('Word Order', PROFILE);
    await generateMicroLesson('Prepositions', PROFILE);
    expect(completionMock).toHaveBeenCalledTimes(2);
    const secondCallMessages = completionMock.mock.calls[1][0].messages;
    expect(JSON.stringify(secondCallMessages)).toContain('Prepositions');
  });
});
