import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Screen } from '../../components/Screen';
import {
  AnswerChoices,
  AppText,
  Button,
  Card,
  SectionLabel,
} from '../../components/ui';
import { spacing } from '../../theme';
import {
  getReviewQuestion,
  markReviewQuestionViewed,
  recordReviewAnswer,
  recordReviewOutcome,
} from '../../data';
import type { ReviewQuestionRecord } from '../../data/reviewQuestionsRepo';
import type { RootStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'Review'>;

export function ReviewScreen({ route }: Props) {
  const { reviewQuestionId } = route.params;
  const [question, setQuestion] = useState<ReviewQuestionRecord | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getReviewQuestion(reviewQuestionId)
      .then(async record => {
        if (!cancelled && record) {
          setQuestion(record);
          setSelected(record.chosenIndex);
          await markReviewQuestionViewed(record.id);
        }
      })
      .catch(error => {
        console.warn('Failed to load review question', error);
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reviewQuestionId]);

  const checkAnswer = async () => {
    if (!question || selected == null || checking || question.chosenIndex != null) {
      return;
    }
    setChecking(true);
    try {
      const correct = selected === question.answerIndex;
      await recordReviewAnswer(question.id, selected);
      await markReviewQuestionViewed(question.id);
      await recordReviewOutcome(question.mistakeId, correct);
      setQuestion({
        ...question,
        chosenIndex: selected,
        answeredAt: Date.now(),
      });
    } catch (error) {
      console.warn('Failed to record review answer', error);
    } finally {
      setChecking(false);
    }
  };

  if (loading) {
    return <Screen title="Review" />;
  }

  if (!question) {
    return (
      <Screen title="Review" subtitle="Question not found">
        <AppText variant="bodySmall" tone="muted">
          This review question is no longer available.
        </AppText>
      </Screen>
    );
  }

  const answered = question.chosenIndex != null;
  const correct = question.chosenIndex === question.answerIndex;

  return (
    <Screen title="Daily review" subtitle="A weak spot from your past writing">
      <Card gap={spacing.md} style={styles.card}>
        <SectionLabel>Question</SectionLabel>
        <AppText variant="heading">{question.question}</AppText>
        <AnswerChoices
          options={question.options}
          answerIndex={question.answerIndex}
          selected={answered ? question.chosenIndex : selected}
          checked={answered}
          onSelect={answered ? undefined : setSelected}
        />
        {answered ? (
          <AppText
            variant="body"
            tone={correct ? 'success' : 'danger'}
            style={styles.resultText}>
            {correct ? 'Correct! Review scheduled further out. 🎉' : 'Not quite — we’ll bring this back sooner.'}
          </AppText>
        ) : null}
      </Card>
      {answered ? (
        <Card gap={spacing.md} style={styles.card}>
          <SectionLabel>Why</SectionLabel>
          <AppText variant="body">{question.explanation}</AppText>
        </Card>
      ) : (
        <Button
          title="Check answer"
          onPress={checkAnswer}
          disabled={selected == null}
          loading={checking}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.md,
  },
  resultText: {
    fontWeight: '600',
  },
});
