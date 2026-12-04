import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Screen } from '../../components/Screen';
import { RoundHeader } from '../../components/RoundHeader';
import { AppText, Button, Card } from '../../components/ui';
import { spacing } from '../../theme';
import { getRoundProgress, getSession } from '../../data';
import { useProfile } from '../../context/ProfileContext';
import { useWeakSpots } from '../../hooks/useSessionData';
import { prepareNextRoundQuestion } from '../../services/rounds';
import { FeedbackContent } from './FeedbackContent';
import type {
  RootStackParamList,
  RoundProgress,
  SessionSummary,
} from '../../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'Feedback'>;

export function FeedbackScreen({ route, navigation }: Props) {
  const { sessionId } = route.params;
  const { profile } = useProfile();
  const { summary: weakSpotsSummary } = useWeakSpots();
  const [session, setSession] = useState<SessionSummary | null>(null);
  const [roundProgress, setRoundProgress] = useState<RoundProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [advancing, setAdvancing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getSession(sessionId)
      .then(next => {
        if (!cancelled) {
          setSession(next);
          if (next?.roundId) {
            getRoundProgress(next.roundId)
              .then(progress => {
                if (!cancelled) {
                  setRoundProgress(progress);
                }
              })
              .catch(() => {});
          }
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const continueRound = async () => {
    if (!session?.roundId || !profile || advancing) {
      return;
    }
    setAdvancing(true);
    try {
      const progress =
        roundProgress ?? (await getRoundProgress(session.roundId));
      if (!progress || progress.answered >= progress.size) {
        navigation.replace('RoundResult', { roundId: session.roundId });
        return;
      }
      const nextId = await prepareNextRoundQuestion(
        session.roundId,
        profile,
        weakSpotsSummary,
      );
      navigation.replace('Exercise', { sessionId: nextId });
    } catch (error) {
      console.warn('Failed to continue round', error);
    } finally {
      setAdvancing(false);
    }
  };

  if (loading) {
    return <Screen title="Feedback" />;
  }

  if (!session) {
    return (
      <Screen title="Feedback" subtitle="Session not found">
        <Button title="Back home" onPress={() => navigation.popToTop()} />
      </Screen>
    );
  }

  const isRound = session.roundId != null;
  const roundComplete =
    roundProgress != null && roundProgress.answered >= roundProgress.size;

  return (
    <Screen
      title={isRound ? 'Quick round' : 'Feedback'}
      subtitle={
        isRound
          ? undefined
          : session.type === 'multiple_choice'
            ? 'Review your answer'
            : 'Review your corrections'
      }>
      {isRound ? (
        <RoundHeader
          index={session.roundIndex ?? 0}
          size={session.roundSize ?? 3}
          targetErrorType={roundProgress?.targetErrorType}
        />
      ) : null}
      <FeedbackContent session={session} />
      {(session.evaluation?.corrections.length ?? 0) > 0 ? (
        <Card tone="sun" gap={2} style={styles.reviewNote}>
          <AppText variant="body" style={styles.reviewTitle}>
            We’ll bring these back tomorrow 🌱
          </AppText>
          <AppText variant="bodySmall" tone="muted">
            Your weak spots return after 1, 3, 7, 14, 30 and 60 days as you get
            them right.
          </AppText>
        </Card>
      ) : null}
      <Button
        title={
          isRound
            ? advancing
              ? 'Preparing…'
              : roundComplete
                ? 'See round results'
                : 'Next question'
            : 'Done'
        }
        onPress={
          isRound ? continueRound : () => navigation.popToTop()
        }
        disabled={isRound && advancing}
        loading={isRound && advancing}
        style={styles.action}
      />
    </Screen>
  );
}


const styles = StyleSheet.create({
  reviewNote: {
    marginTop: spacing.md,
  },
  reviewTitle: {
    fontWeight: '700',
  },
  action: {
    marginTop: spacing.lg,
  },
});
