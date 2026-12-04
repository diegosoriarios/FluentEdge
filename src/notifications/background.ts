import notifee, { EventType } from '@notifee/react-native';
import {
  getReviewQuestion,
  recordDailyAnswer,
  recordReviewAnswer,
  recordReviewOutcome,
} from '../data';
import { parsePressAction } from './dailyQuestion';

notifee.onBackgroundEvent(async ({ type, detail }) => {
  if (type !== EventType.ACTION_PRESS) {
    return;
  }
  const action = parsePressAction(detail.pressAction?.id);
  if (action?.kind !== 'answer' && action?.kind !== 'review-answer') {
    return;
  }
  try {
    if (action.kind === 'answer') {
      await recordDailyAnswer(action.questionId, action.index);
    } else {
      const question = await getReviewQuestion(action.reviewQuestionId);
      const correct = question?.answerIndex === action.index;
      await recordReviewAnswer(action.reviewQuestionId, action.index);
      await recordReviewOutcome(action.mistakeId, correct);
    }
    const notificationId = detail.notification?.id;
    if (notificationId) {
      await notifee.cancelDisplayedNotification(notificationId);
    }
  } catch (error) {
    console.warn('Failed to record background answer', error);
  }
});
