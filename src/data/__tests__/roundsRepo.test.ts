import {
  clearSqlResponses,
  mockSqlResponse,
  sqlCalls,
} from '../../test/sqlMock';
import {
  createRound,
  getRoundProgress,
  isSessionCorrect,
  syncRoundProgress,
} from '../roundsRepo';
import type { SessionSummary } from '../../navigation/types';

beforeEach(() => {
  clearSqlResponses();
});

function session(overrides: Partial<SessionSummary>): SessionSummary {
  return {
    id: 's',
    createdAt: 1,
    prompt: 'q',
    response: '',
    evaluation: null,
    type: 'multiple_choice',
    exercise: null,
    chosenIndex: null,
    mistakeId: null,
    roundId: 'r1',
    roundIndex: 0,
    roundSize: 3,
    ...overrides,
  };
}

const roundRow = {
  id: 'r1',
  created_at: 10,
  size: 3,
  target_error_type: 'Articles',
  correct_count: 0,
  completed_at: null,
};

describe('createRound', () => {
  it('inserts a round with a target weakness', async () => {
    const round = await createRound('Articles', 3);
    expect(round.id).toMatch(/^r_/);
    const call = sqlCalls().find(([sql]) =>
      sql.startsWith('INSERT INTO rounds'),
    );
    expect(call?.[1]).toEqual([
      round.id,
      expect.any(Number),
      3,
      'Articles',
    ]);
  });
});

describe('isSessionCorrect', () => {
  it('checks MCQ answers against the exercise key', () => {
    const exercise = {
      question: 'q',
      options: ['a', 'b', 'c'],
      answerIndex: 1,
      explanation: 'e',
    };
    expect(isSessionCorrect(session({ exercise, chosenIndex: 1 }))).toBe(true);
    expect(isSessionCorrect(session({ exercise, chosenIndex: 0 }))).toBe(false);
  });

  it('treats a clean written evaluation as correct', () => {
    expect(
      isSessionCorrect(
        session({
          type: 'short_answer',
          evaluation: {
            has_errors: false,
            corrections: [],
            improved_paragraph: '',
            strengths: '',
          },
        }),
      ),
    ).toBe(true);
  });
});

describe('getRoundProgress', () => {
  it('derives answered and correct counts from round sessions', async () => {
    mockSqlResponse('SELECT * FROM rounds WHERE id = ?', [roundRow]);
    mockSqlResponse('SELECT * FROM sessions WHERE round_id', [
      {
        id: 's1',
        created_at: 1,
        prompt: 'q1',
        response: '',
        evaluation_json: null,
        type: 'multiple_choice',
        exercise_json: JSON.stringify({
          question: 'q1',
          options: ['a', 'b', 'c'],
          answerIndex: 1,
          explanation: 'e',
        }),
        chosen_index: 1,
        mistake_id: null,
        round_id: 'r1',
        round_index: 0,
        round_size: 3,
      },
      {
        id: 's2',
        created_at: 2,
        prompt: 'q2',
        response: '',
        evaluation_json: null,
        type: 'multiple_choice',
        exercise_json: JSON.stringify({
          question: 'q2',
          options: ['a', 'b', 'c'],
          answerIndex: 2,
          explanation: 'e',
        }),
        chosen_index: 0,
        mistake_id: null,
        round_id: 'r1',
        round_index: 1,
        round_size: 3,
      },
    ]);
    const progress = await getRoundProgress('r1');
    expect(progress).toMatchObject({
      answered: 2,
      totalCorrect: 1,
      currentIndex: 2,
      isComplete: false,
    });
  });
});

describe('syncRoundProgress', () => {
  it('writes the latest correct count and completion time', async () => {
    mockSqlResponse('SELECT * FROM rounds WHERE id = ?', [
      { ...roundRow, size: 1 },
    ]);
    mockSqlResponse('SELECT * FROM sessions WHERE round_id', [
      {
        id: 's1',
        created_at: 1,
        prompt: 'q1',
        response: '',
        evaluation_json: null,
        type: 'multiple_choice',
        exercise_json: JSON.stringify({
          question: 'q1',
          options: ['a', 'b', 'c'],
          answerIndex: 1,
          explanation: 'e',
        }),
        chosen_index: 1,
        mistake_id: null,
        round_id: 'r1',
        round_index: 0,
        round_size: 1,
      },
    ]);
    const progress = await syncRoundProgress('r1');
    expect(progress?.isComplete).toBe(true);
    const update = sqlCalls().find(([sql]) =>
      sql.startsWith('UPDATE rounds SET correct_count'),
    );
    expect(update?.[1]).toEqual([1, expect.any(Number), 'r1']);
  });
});
