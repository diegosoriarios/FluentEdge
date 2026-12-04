import { getDb } from './db';
import { listSessionsForRound } from './sessionsRepo';
import type {
  RoundProgress,
  RoundRecord,
  SessionSummary,
} from '../navigation/types';
import { createId } from '../utils/id';

type RoundRow = {
  id: string;
  created_at: number;
  size: number;
  target_error_type: string | null;
  correct_count: number;
  completed_at: number | null;
};

function rowToRound(row: RoundRow): RoundRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    size: row.size,
    targetErrorType: row.target_error_type,
    correctCount: row.correct_count,
    completedAt: row.completed_at,
  };
}

export function isSessionCorrect(session: SessionSummary): boolean {
  if (session.type === 'multiple_choice') {
    return (
      session.exercise != null &&
      session.chosenIndex != null &&
      session.chosenIndex === session.exercise.answerIndex
    );
  }
  return session.evaluation != null && session.evaluation.corrections.length === 0;
}

export function isSessionAnswered(session: SessionSummary): boolean {
  if (session.type === 'multiple_choice') {
    return session.chosenIndex != null;
  }
  return session.evaluation != null;
}

export async function createRound(
  targetErrorType: string | null,
  size = 3,
): Promise<RoundRecord> {
  const db = await getDb();
  const round: RoundRecord = {
    id: createId('r_'),
    createdAt: Date.now(),
    size,
    targetErrorType,
    correctCount: 0,
    completedAt: null,
  };
  await db.executeSql(
    'INSERT INTO rounds (id, created_at, size, target_error_type, correct_count, completed_at) VALUES (?, ?, ?, ?, 0, NULL)',
    [round.id, round.createdAt, round.size, targetErrorType],
  );
  return round;
}

export async function getRound(id: string): Promise<RoundRecord | null> {
  const db = await getDb();
  const [result] = await db.executeSql('SELECT * FROM rounds WHERE id = ?', [id]);
  return result.rows.length > 0
    ? rowToRound(result.rows.item(0) as RoundRow)
    : null;
}

export async function getRoundProgress(
  roundId: string,
): Promise<RoundProgress | null> {
  const round = await getRound(roundId);
  if (!round) {
    return null;
  }
  const sessions = await listSessionsForRound(roundId);
  const answered = sessions.filter(isSessionAnswered).length;
  const totalCorrect = sessions.filter(isSessionCorrect).length;
  return {
    ...round,
    answered,
    totalCorrect,
    currentIndex: Math.min(answered, round.size - 1),
    isComplete: round.completedAt != null || answered >= round.size,
  };
}

export async function syncRoundProgress(roundId: string): Promise<RoundProgress | null> {
  const progress = await getRoundProgress(roundId);
  if (!progress) {
    return null;
  }
  const db = await getDb();
  const completedAt = progress.isComplete
    ? progress.completedAt ?? Date.now()
    : null;
  await db.executeSql(
    'UPDATE rounds SET correct_count = ?, completed_at = ? WHERE id = ?',
    [progress.totalCorrect, completedAt, roundId],
  );
  return { ...progress, correctCount: progress.totalCorrect, completedAt };
}

export async function getActiveRound(): Promise<RoundProgress | null> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT * FROM rounds WHERE completed_at IS NULL ORDER BY created_at DESC LIMIT 1',
  );
  if (result.rows.length === 0) {
    return null;
  }
  const progress = await getRoundProgress(
    (result.rows.item(0) as RoundRow).id,
  );
  if (!progress || progress.isComplete) {
    return null;
  }
  return progress;
}

export async function listRounds(limit = 20): Promise<RoundProgress[]> {
  const db = await getDb();
  const [result] = await db.executeSql(
    'SELECT * FROM rounds ORDER BY created_at DESC LIMIT ?',
    [limit],
  );
  const rounds: RoundProgress[] = [];
  for (let i = 0; i < result.rows.length; i += 1) {
    const round = rowToRound(result.rows.item(i) as RoundRow);
    const sessions = await listSessionsForRound(round.id);
    const answered = sessions.filter(isSessionAnswered).length;
    rounds.push({
      ...round,
      answered,
      totalCorrect: sessions.filter(isSessionCorrect).length,
      currentIndex: Math.min(answered, round.size - 1),
      isComplete: round.completedAt != null || answered >= round.size,
    });
  }
  return rounds;
}
