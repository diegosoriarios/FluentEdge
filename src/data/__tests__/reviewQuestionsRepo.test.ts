import {
  clearSqlResponses,
  mockSqlResponse,
  sqlCalls,
} from '../../test/sqlMock';
import {
  getReviewQuestion,
  insertReviewQuestion,
  listDueReviewQuestions,
  recordReviewAnswer,
  recordPendingReviewAnswerForMistake,
} from '../reviewQuestionsRepo';

beforeEach(() => {
  clearSqlResponses();
});

const EXERCISE = {
  question: 'She is ___ engineer.',
  options: ['a', 'an', 'the'],
  answerIndex: 1,
  explanation: 'Use "an" before a vowel sound.',
};

const ROW = {
  id: 'rq1',
  mistake_id: 'm1',
  question: EXERCISE.question,
  options_json: JSON.stringify(EXERCISE.options),
  answer_index: 1,
  explanation: EXERCISE.explanation,
  due_at: 100,
  created_at: 10,
  chosen_index: null,
  answered_at: null,
  viewed_at: null,
};

describe('insertReviewQuestion', () => {
  it('stores a pending review question with its due date', async () => {
    mockSqlResponse('SELECT id FROM review_questions WHERE mistake_id', []);
    const inserted = await insertReviewQuestion('m1', EXERCISE, 500, 100);
    expect(inserted).toMatchObject({
      mistakeId: 'm1',
      dueAt: 500,
      answerIndex: 1,
    });
    const call = sqlCalls().find(([sql]) =>
      sql.startsWith('INSERT INTO review_questions'),
    );
    expect(call?.[1]).toEqual([
      expect.stringMatching(/^rq_/),
      'm1',
      EXERCISE.question,
      JSON.stringify(EXERCISE.options),
      1,
      EXERCISE.explanation,
      500,
      100,
    ]);
  });

  it('skips insert when a pending question already exists', async () => {
    mockSqlResponse('SELECT id FROM review_questions WHERE mistake_id', [
      { id: 'rq_existing' },
    ]);
    expect(await insertReviewQuestion('m1', EXERCISE, 500)).toBeNull();
    expect(
      sqlCalls().some(([sql]) => sql.startsWith('INSERT INTO review_questions')),
    ).toBe(false);
  });
});

describe('getReviewQuestion', () => {
  it('maps a stored row to a record', async () => {
    mockSqlResponse('SELECT * FROM review_questions WHERE id = ?', [ROW]);
    await expect(getReviewQuestion('rq1')).resolves.toMatchObject({
      id: 'rq1',
      mistakeId: 'm1',
      options: EXERCISE.options,
      answerIndex: 1,
    });
  });
});

describe('listDueReviewQuestions', () => {
  it('queries due unanswered questions with the limit', async () => {
    mockSqlResponse('FROM review_questions WHERE answered_at IS NULL AND due_at <= ?', [
      ROW,
    ]);
    const questions = await listDueReviewQuestions(3, 1000);
    expect(questions).toHaveLength(1);
    const call = sqlCalls().find(([sql]) =>
      sql.includes('FROM review_questions WHERE answered_at IS NULL AND due_at <= ?'),
    );
    expect(call?.[1]).toEqual([1000, 3]);
  });
});

describe('recording answers', () => {
  it('marks a review question answered', async () => {
    await recordReviewAnswer('rq1', 2, 1000);
    const call = sqlCalls().find(([sql]) =>
      sql.startsWith('UPDATE review_questions SET chosen_index'),
    );
    expect(call?.[1]).toEqual([2, 1000, 'rq1']);
  });

  it('answers the oldest pending question for a mistake', async () => {
    mockSqlResponse('SELECT id FROM review_questions WHERE mistake_id', [
      { id: 'rq1' },
    ]);
    await recordPendingReviewAnswerForMistake('m1', 0, 1000);
    const call = sqlCalls().find(([sql]) =>
      sql.startsWith('UPDATE review_questions SET chosen_index'),
    );
    expect(call?.[1]).toEqual([0, 1000, 'rq1']);
  });
});
