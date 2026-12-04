import {
  hasPendingReviewQuestion,
  insertReviewQuestion,
  listDueMistakes,
  listUpcomingMistakes,
} from '../data';
import type { MistakeRecord } from '../data/mistakesRepo';
import { generateClozeReviewQuestion } from '../ai/tutor';
import type { Profile } from '../navigation/types';
import { logDebug } from './debugLog';

export const REVIEW_HORIZON_DAYS = 7;
export const MAX_REVIEW_QUESTIONS_PER_RUN = 2;

const inFlight = new Set<string>();

async function ensureForMistake(
  mistake: MistakeRecord,
  profile: Profile,
): Promise<boolean> {
  if (inFlight.has(mistake.id)) {
    return false;
  }
  if (await hasPendingReviewQuestion(mistake.id).catch(() => true)) {
    return false;
  }
  inFlight.add(mistake.id);
  try {
    const exercise = await generateClozeReviewQuestion(
      {
        errorType: mistake.errorType,
        originalPhrase: mistake.originalPhrase,
        correctedPhrase: mistake.correctedPhrase,
        explanation: mistake.explanation,
        sourceQuestion: mistake.sourceQuestion,
      },
      profile,
    );
    const inserted = await insertReviewQuestion(
      mistake.id,
      exercise,
      mistake.dueAt,
    );
    if (inserted) {
      logDebug('ai', `stored review question (${mistake.id})`);
    }
    return inserted != null;
  } catch (error) {
    logDebug(
      'ai',
      `review question generation failed (${
        error instanceof Error ? error.message : String(error)
      })`,
    );
    return false;
  } finally {
    inFlight.delete(mistake.id);
  }
}

export async function ensureReviewQuestions(
  profile: Profile,
  now = Date.now(),
  limit = MAX_REVIEW_QUESTIONS_PER_RUN,
): Promise<number> {
  const horizon = now + REVIEW_HORIZON_DAYS * 86_400_000;
  const [due, upcoming] = await Promise.all([
    listDueMistakes(limit, now).catch(() => []),
    listUpcomingMistakes(limit, horizon, now).catch(() => []),
  ]);
  const seen = new Set<string>();
  const candidates: MistakeRecord[] = [];
  for (const mistake of [...due, ...upcoming]) {
    if (seen.has(mistake.id)) {
      continue;
    }
    seen.add(mistake.id);
    candidates.push(mistake);
    if (candidates.length >= limit) {
      break;
    }
  }

  let inserted = 0;
  for (const mistake of candidates) {
    if (await ensureForMistake(mistake, profile)) {
      inserted += 1;
    }
  }
  return inserted;
}
