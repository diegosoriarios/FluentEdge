import { getDb } from './db';
import type { MultipleChoiceExercise } from '../navigation/types';
import { createId } from '../utils/id';

export type ReviewQuestionRecord = MultipleChoiceExercise & {
  id: string;
  mistakeId: string;
  dueAt: number;
  createdAt: number;
  chosenIndex: number | null;
  answeredAt: number | null;
  viewedAt: number | null;
};

type ReviewQuestionRow = {
  id: string;
  mistake_id: string;
  question: string;
  options_json: string;
  answer_index: number;
  explanation: string;
  due_at: number;
  created_at: number;
  chosen_index: number | null;
  answered_at: number | null;
  viewed_at: number | null;
};

function rowToReviewQuestion(row: ReviewQuestionRow): ReviewQuestionRecord {
  return {
    id: row.id,
    mistakeId: row.mistake_id,
    question: row.question,
    options: JSON.parse(row.options_json) as string[],
    answerIndex: row.answer_index,
    explanation: row.explanation,
    dueAt: row.due_at,
    createdAt: row.created_at,
    chosenIndex: row.chosen_index,
    answeredAt: row.answered_at,
    viewedAt: row.viewed_at,
  };
}

export async function hasPendingReviewQuestion(
  mistakeId: string,
): Promise<boolean> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT id FROM review_questions WHERE mistake_id = ? AND answered_at IS NULL LIMIT 1',
    [mistakeId],
  );
  return result.rows.length > 0;
}

export async function insertReviewQuestion(
  mistakeId: string,
  exercise: MultipleChoiceExercise,
  dueAt: number,
  now = Date.now(),
): Promise<ReviewQuestionRecord | null> {
  if (await hasPendingReviewQuestion(mistakeId)) {
    return null;
  }
  const db = await getDb();
  const id = createId('rq_');
  await db.executeSql(
    'INSERT INTO review_questions (id, mistake_id, question, options_json, answer_index, explanation, due_at, created_at, chosen_index, answered_at, viewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)',
    [
      id,
      mistakeId,
      exercise.question,
      JSON.stringify(exercise.options),
      exercise.answerIndex,
      exercise.explanation,
      dueAt,
      now,
    ],
  );
  return {
    ...exercise,
    id,
    mistakeId,
    dueAt,
    createdAt: now,
    chosenIndex: null,
    answeredAt: null,
    viewedAt: null,
  };
}

export async function getReviewQuestion(
  id: string,
): Promise<ReviewQuestionRecord | null> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT * FROM review_questions WHERE id = ?',
    [id],
  );
  return result.rows.length > 0
    ? rowToReviewQuestion(result.rows.item(0) as ReviewQuestionRow)
    : null;
}

export async function listDueReviewQuestions(
  limit = 5,
  now = Date.now(),
): Promise<ReviewQuestionRecord[]> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT * FROM review_questions WHERE answered_at IS NULL AND due_at <= ? ORDER BY due_at ASC, created_at ASC LIMIT ?',
    [now, limit],
  );
  const questions: ReviewQuestionRecord[] = [];
  for (let i = 0; i < result.rows.length; i += 1) {
    questions.push(
      rowToReviewQuestion(result.rows.item(i) as ReviewQuestionRow),
    );
  }
  return questions;
}

export async function getNextDueReviewQuestion(
  now = Date.now(),
): Promise<ReviewQuestionRecord | null> {
  const [first] = await listDueReviewQuestions(1, now);
  return first ?? null;
}

export async function listUpcomingReviewQuestions(
  limit: number,
  until: number,
  now = Date.now(),
): Promise<ReviewQuestionRecord[]> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT * FROM review_questions WHERE answered_at IS NULL AND due_at > ? AND due_at <= ? ORDER BY due_at ASC, created_at ASC LIMIT ?',
    [now, until, limit],
  );
  const questions: ReviewQuestionRecord[] = [];
  for (let i = 0; i < result.rows.length; i += 1) {
    questions.push(
      rowToReviewQuestion(result.rows.item(i) as ReviewQuestionRow),
    );
  }
  return questions;
}

export async function countPendingReviewQuestions(
  now = Date.now(),
): Promise<number> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT COUNT(*) AS count FROM review_questions WHERE answered_at IS NULL AND due_at <= ?',
    [now],
  );
  return result.rows.item(0)?.count ?? 0;
}

export async function recordReviewAnswer(
  id: string,
  chosenIndex: number,
  now = Date.now(),
): Promise<void> {
  const db = await getDb();
  await db.executeSql(
    'UPDATE review_questions SET chosen_index = ?, answered_at = ?, viewed_at = NULL WHERE id = ?',
    [chosenIndex, now, id],
  );
}

export async function markReviewQuestionViewed(id: string): Promise<void> {
  const db = await getDb();
  await db.executeSql(
    'UPDATE review_questions SET viewed_at = ? WHERE id = ?',
    [Date.now(), id],
  );
}

export async function getAnsweredUnviewedReviewQuestion(): Promise<ReviewQuestionRecord | null> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT * FROM review_questions WHERE chosen_index IS NOT NULL AND viewed_at IS NULL ORDER BY answered_at DESC LIMIT 1',
  );
  return result.rows.length > 0
    ? rowToReviewQuestion(result.rows.item(0) as ReviewQuestionRow)
    : null;
}

export async function clearPendingReviewQuestion(
  mistakeId: string,
): Promise<void> {
  const db = await getDb();
  await db.executeSql(
    'DELETE FROM review_questions WHERE mistake_id = ? AND answered_at IS NULL',
    [mistakeId],
  );
}

export async function recordPendingReviewAnswerForMistake(
  mistakeId: string,
  chosenIndex: number,
  now = Date.now(),
): Promise<void> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT id FROM review_questions WHERE mistake_id = ? AND answered_at IS NULL ORDER BY due_at ASC LIMIT 1',
    [mistakeId],
  );
  if (result.rows.length === 0) {
    return;
  }
  const id = (result.rows.item(0) as { id: string }).id;
  await recordReviewAnswer(id, chosenIndex, now);
}

export async function listScheduledReviewQuestions(
  limit: number,
  until: number,
): Promise<ReviewQuestionRecord[]> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT * FROM review_questions WHERE answered_at IS NULL AND due_at <= ? ORDER BY due_at ASC, created_at ASC LIMIT ?',
    [until, limit],
  );
  const questions: ReviewQuestionRecord[] = [];
  for (let i = 0; i < result.rows.length; i += 1) {
    questions.push(
      rowToReviewQuestion(result.rows.item(i) as ReviewQuestionRow),
    );
  }
  return questions;
}
