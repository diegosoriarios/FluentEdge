import notifee, {
  AndroidImportance,
  AuthorizationStatus,
  EventType,
  TimestampTrigger,
  TriggerType,
} from '@notifee/react-native';
import type { Notification } from '@notifee/react-native';
import { Platform } from 'react-native';
import {
  countUnansweredDailyQuestions,
  ensureQuestionsSeeded,
  getAnsweredDailyQuestions,
  getDailyQuestionWindow,
  getRecentErrorTypeLists,
  getUnansweredDailyQuestions,
  insertGeneratedDailyQuestion,
  listScheduledReviewQuestions,
} from '../data';
import type { DailyQuestionRecord } from '../data/questions';
import type { ReviewQuestionRecord } from '../data/reviewQuestionsRepo';
import { summarizeWeakSpotsFromLists } from '../ai/adaptive';
import { generateDailyQuestion } from '../ai/tutor';
import type { Profile } from '../navigation/types';
import { logDebug } from '../services/debugLog';
import { ensureReviewQuestions } from '../services/reviewQuestions';
import { runScheduledExclusively, verifyTriggersRegistered } from './scheduler';

export const DAILY_NOTIFICATION_ID = 'daily-practice';
export const TEST_NOTIFICATION_ID = 'daily-practice-test';
export const ANDROID_CHANNEL_ID = 'daily-practice';
export const IOS_CATEGORY_ID = 'daily_question';
export const DEFAULT_HOUR = 19;
export const DEFAULT_MINUTE = 0;
export const DAILY_WINDOW_DAYS = 14;
export const MAX_GENERATED_PER_REPLENISH = 1;
export const LOG_TAG = 'notifications';
export const STUDY_REMINDER_PRESS_ACTION_ID = 'open-study';

export function buildDailyTriggerId(dayIndex: number): string {
  return `${DAILY_NOTIFICATION_ID}-d${dayIndex}`;
}

export function buildIosCategoryId(dayIndex: number): string {
  return `${IOS_CATEGORY_ID}_${dayIndex}`;
}

export function isDailyTriggerId(id: string): boolean {
  return id === DAILY_NOTIFICATION_ID || /^daily-practice-d\d+$/.test(id);
}

export type PressActionPayload =
  | { kind: 'answer'; questionId: string; index: number }
  | { kind: 'open'; questionId: string }
  | {
      kind: 'review-answer';
      reviewQuestionId: string;
      mistakeId: string;
      index: number;
    }
  | { kind: 'open-review'; reviewQuestionId: string }
  | { kind: 'study' };

export function buildAnswerActionId(
  questionId: string,
  index: number,
): string {
  return `answer|${questionId}|${index}`;
}

export function buildOpenActionId(questionId: string): string {
  return `open|${questionId}`;
}

export function buildReviewAnswerActionId(
  reviewQuestionId: string,
  mistakeId: string,
  index: number,
): string {
  return `review-answer|${reviewQuestionId}|${mistakeId}|${index}`;
}

export function buildReviewOpenActionId(reviewQuestionId: string): string {
  return `open-review|${reviewQuestionId}`;
}

export function parsePressAction(
  id: string | undefined,
): PressActionPayload | null {
  if (!id) {
    return null;
  }
  if (id === STUDY_REMINDER_PRESS_ACTION_ID) {
    return { kind: 'study' };
  }
  const parts = id.split('|');
  if (parts[0] === 'answer' && parts.length === 3) {
    const index = Number.parseInt(parts[2], 10);
    if (Number.isInteger(index) && index >= 0) {
      return { kind: 'answer', questionId: parts[1], index };
    }
  }
  if (parts[0] === 'open' && parts.length === 2) {
    return { kind: 'open', questionId: parts[1] };
  }
  if (parts[0] === 'review-answer' && parts.length === 4) {
    const index = Number.parseInt(parts[3], 10);
    if (Number.isInteger(index) && index >= 0) {
      return {
        kind: 'review-answer',
        reviewQuestionId: parts[1],
        mistakeId: parts[2],
        index,
      };
    }
  }
  if (parts[0] === 'open-review' && parts.length === 2) {
    return { kind: 'open-review', reviewQuestionId: parts[1] };
  }
  return null;
}

function baseOccurrence(
  hour: number,
  minute: number,
  now: number,
): Date {
  const date = new Date(now);
  date.setHours(hour, minute, 0, 0);
  if (date.getTime() <= now) {
    date.setDate(date.getDate() + 1);
  }
  return date;
}

export function nextOccurrence(
  hour: number,
  minute: number,
  now = Date.now(),
): number {
  return baseOccurrence(hour, minute, now).getTime();
}

export function dailyTriggerTimestamp(
  hour: number,
  minute: number,
  dayOffset: number,
  now = Date.now(),
): number {
  const date = baseOccurrence(hour, minute, now);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

export async function ensureNotificationPermission(): Promise<boolean> {
  const settings = await notifee.requestPermission();
  return (
    settings.authorizationStatus === AuthorizationStatus.AUTHORIZED ||
    settings.authorizationStatus === AuthorizationStatus.PROVISIONAL
  );
}

async function ensureAndroidChannel(): Promise<void> {
  await notifee.createChannel({
    id: ANDROID_CHANNEL_ID,
    name: 'Daily practice',
    importance: AndroidImportance.HIGH,
  });
}

function questionNotification(
  id: string,
  title: string,
  question: DailyQuestionRecord,
  categoryId: string = IOS_CATEGORY_ID,
): Notification {
  return {
    id,
    title,
    body: question.question,
    android: {
      channelId: ANDROID_CHANNEL_ID,
      smallIcon: 'ic_notification',
      pressAction: {
        id: buildOpenActionId(question.id),
        launchActivity: 'default',
      },
      actions: question.options.map((option, index) => ({
        title: option,
        pressAction: { id: buildAnswerActionId(question.id, index) },
      })),
    },
    ios: {
      categoryId,
    },
  };
}

function reviewNotification(
  id: string,
  title: string,
  question: ReviewQuestionRecord,
  categoryId: string,
): Notification {
  return {
    id,
    title,
    body: question.question,
    android: {
      channelId: ANDROID_CHANNEL_ID,
      smallIcon: 'ic_notification',
      pressAction: {
        id: buildReviewOpenActionId(question.id),
        launchActivity: 'default',
      },
      actions: question.options.map((option, index) => ({
        title: option,
        pressAction: {
          id: buildReviewAnswerActionId(
            question.id,
            question.mistakeId,
            index,
          ),
        },
      })),
    },
    ios: {
      categoryId,
    },
  };
}

type CategoryAction = { id: string; title: string };

async function registerIosCategories(
  entries: { id: string; actions: CategoryAction[] }[],
): Promise<void> {
  if (Platform.OS !== 'ios' || entries.length === 0) {
    return;
  }
  await notifee.setNotificationCategories(
    entries.map(({ id, actions }) => ({
      id,
      actions: actions.map(action => ({
        id: action.id,
        title: action.title,
        foreground: false,
      })),
    })),
  );
}

function dailyCategoryActions(question: DailyQuestionRecord): CategoryAction[] {
  return question.options.map((option, index) => ({
    id: buildAnswerActionId(question.id, index),
    title: option,
  }));
}

function reviewCategoryActions(question: ReviewQuestionRecord): CategoryAction[] {
  return question.options.map((option, index) => ({
    id: buildReviewAnswerActionId(question.id, question.mistakeId, index),
    title: option,
  }));
}

async function cancelDailyTriggers(): Promise<void> {
  try {
    const ids = await notifee.getTriggerNotificationIds();
    const dailyIds = ids.filter(isDailyTriggerId);
    if (dailyIds.length > 0) {
      await notifee.cancelTriggerNotifications(dailyIds);
    }
  } catch (error) {
    logDebug(LOG_TAG, 'failed to cancel previous daily triggers', error);
  }
}

async function topUpQuestionPool(
  profile: Profile,
  deficit: number,
  weakSpotsSummary = '',
): Promise<number> {
  const target = Math.min(deficit, MAX_GENERATED_PER_REPLENISH);
  let inserted = 0;
  for (let attempt = 0; attempt < target; attempt += 1) {
    try {
      const question = await generateDailyQuestion(profile, weakSpotsSummary);
      if (!question) {
        logDebug(LOG_TAG, 'model did not return a multiple-choice question');
        break;
      }
      const insertedRow = await insertGeneratedDailyQuestion(question);
      if (!insertedRow) {
        logDebug(LOG_TAG, 'generated question duplicates an existing one');
        break;
      }
      inserted += 1;
    } catch (error) {
      logDebug(LOG_TAG, 'daily question generation failed', error);
      break;
    }
  }
  if (inserted > 0) {
    logDebug(LOG_TAG, `generated ${inserted} new daily question(s)`);
  }
  return inserted;
}

async function topUpPoolIfThin(
  profile: Profile | null,
  weakSpotsSummary = '',
): Promise<void> {
  if (!profile) {
    return;
  }
  try {
    const unanswered = await countUnansweredDailyQuestions();
    if (unanswered < DAILY_WINDOW_DAYS) {
      await topUpQuestionPool(
        profile,
        DAILY_WINDOW_DAYS - unanswered,
        weakSpotsSummary,
      );
    }
  } catch (error) {
    logDebug(LOG_TAG, 'daily question pool top-up failed', error);
  }
}

type ScheduledItem =
  | { kind: 'daily'; question: DailyQuestionRecord }
  | { kind: 'review'; question: ReviewQuestionRecord };

function localDayStart(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function assignReviewDays(
  reviews: ReviewQuestionRecord[],
  now = Date.now(),
  windowDays = DAILY_WINDOW_DAYS,
): Map<number, ReviewQuestionRecord> {
  const assigned = new Map<number, ReviewQuestionRecord>();
  const used = new Set<number>();
  const today = localDayStart(now);
  for (const review of reviews) {
    const dueDay = localDayStart(review.dueAt);
    let day = Math.max(0, Math.round((dueDay - today) / 86_400_000));
    while (day < windowDays && used.has(day)) {
      day += 1;
    }
    if (day < windowDays) {
      used.add(day);
      assigned.set(day, review);
    }
  }
  return assigned;
}

export async function refreshDailyNotification(
  profile: Profile | null = null,
  hour = DEFAULT_HOUR,
  minute = DEFAULT_MINUTE,
): Promise<DailyQuestionRecord | null> {
  return runScheduledExclusively(async () => {
    await ensureQuestionsSeeded();
    let weakSpotsSummary = '';
    if (profile) {
      try {
        const lists = await getRecentErrorTypeLists(20);
        weakSpotsSummary = summarizeWeakSpotsFromLists(lists);
      } catch (error) {
        logDebug(LOG_TAG, 'weak spot summary failed', error);
      }
      await ensureReviewQuestions(profile).catch(error => {
        logDebug(LOG_TAG, 'review question top-up failed', error);
      });
    }
    await topUpPoolIfThin(profile, weakSpotsSummary);
    const window = await getDailyQuestionWindow(DAILY_WINDOW_DAYS);
    const reviews = await listScheduledReviewQuestions(
      DAILY_WINDOW_DAYS,
      dailyTriggerTimestamp(hour, minute, DAILY_WINDOW_DAYS) + 86_400_000,
    ).catch(() => []);
    const reviewByDay = assignReviewDays(reviews);

    if (window.length === 0 && reviewByDay.size === 0) {
      logDebug(
        LOG_TAG,
        'no daily questions available — nothing scheduled',
      );
      return null;
    }

    await ensureAndroidChannel();
    await cancelDailyTriggers();

    const scheduled: (ScheduledItem | null)[] = [];
    for (let day = 0; day < DAILY_WINDOW_DAYS; day += 1) {
      const review = reviewByDay.get(day);
      if (review) {
        scheduled.push({ kind: 'review', question: review });
      } else if (window.length > 0) {
        scheduled.push({
          kind: 'daily',
          question: window[day % window.length],
        });
      } else {
        scheduled.push(null);
      }
    }

    await registerIosCategories(
      scheduled.flatMap((item, day) =>
        item
          ? [
              {
                id: buildIosCategoryId(day),
                actions:
                  item.kind === 'review'
                    ? reviewCategoryActions(item.question)
                    : dailyCategoryActions(item.question),
              },
            ]
          : [],
      ),
    );

    const first: Date = new Date(
      dailyTriggerTimestamp(hour, minute, 0),
    );
    let firstDaily: DailyQuestionRecord | null = null;
    for (let day = 0; day < DAILY_WINDOW_DAYS; day += 1) {
      const item = scheduled[day];
      if (!item) {
        continue;
      }
      if (item.kind === 'daily' && !firstDaily) {
        firstDaily = item.question;
      }
      const trigger: TimestampTrigger = {
        type: TriggerType.TIMESTAMP,
        timestamp: dailyTriggerTimestamp(hour, minute, day),
      };
      await notifee.createTriggerNotification(
        item.kind === 'review'
          ? reviewNotification(
              buildDailyTriggerId(day),
              'Review time',
              item.question,
              buildIosCategoryId(day),
            )
          : questionNotification(
              buildDailyTriggerId(day),
              'Daily grammar practice',
              item.question,
              buildIosCategoryId(day),
            ),
        trigger,
      );
    }
    logDebug(
      LOG_TAG,
      `daily question window scheduled: ${window.length} questions, `
        + `${reviewByDay.size} review(s) over ${DAILY_WINDOW_DAYS} days, `
        + `first at ${first.toISOString()}`,
    );
    await verifyTriggersRegistered(LOG_TAG);

    return firstDaily;
  });
}

export function buildTestNotification(
  question: DailyQuestionRecord,
): Notification {
  return questionNotification(
    TEST_NOTIFICATION_ID,
    'Daily grammar practice (test)',
    question,
  );
}

export async function sendTestQuestionNotification(): Promise<DailyQuestionRecord> {
  const granted = await ensureNotificationPermission();
  if (!granted) {
    throw new Error('Notification permission was not granted.');
  }
  await ensureAndroidChannel();
  await ensureQuestionsSeeded();
  const question =
    (await getUnansweredDailyQuestions(1))[0] ??
    (await getAnsweredDailyQuestions(1))[0] ??
    null;
  if (!question) {
    throw new Error('No question available to send.');
  }
  await registerIosCategories([
    { id: IOS_CATEGORY_ID, actions: dailyCategoryActions(question) },
  ]);
  await notifee.displayNotification(buildTestNotification(question));
  return question;
}

export async function enableDailyNotifications(
  profile: Profile | null = null,
): Promise<boolean> {
  const granted = await ensureNotificationPermission();
  if (!granted) {
    logDebug(LOG_TAG, 'enable skipped: notification permission not granted');
    return false;
  }
  await ensureAndroidChannel();
  await refreshDailyNotification(profile);
  if (Platform.OS === 'android') {
    try {
      const batteryRestricted = await notifee.isBatteryOptimizationEnabled();
      if (batteryRestricted) {
        logDebug(
          LOG_TAG,
          'battery optimization is enabled — scheduled reminders may be '
            + 'delayed or dropped on this device. Disable it via Settings > '
            + 'Notification diagnostics.',
        );
      }
    } catch (error) {
      logDebug(LOG_TAG, 'battery optimization check failed', error);
    }
  }
  return true;
}

export async function disableDailyNotifications(): Promise<void> {
  try {
    await cancelDailyTriggers();
    logDebug(LOG_TAG, 'daily question notifications cancelled');
  } catch (error) {
    logDebug(LOG_TAG, 'failed to cancel daily notifications', error);
  }
}

export { EventType };
