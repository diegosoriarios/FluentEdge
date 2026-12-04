import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Screen } from '../../components/Screen';
import { AppText, Button, Card, Chip, Row, SectionLabel } from '../../components/ui';
import { colors, spacing } from '../../theme';
import { getRoundProgress, listSessionsForRound } from '../../data';
import { useProfile } from '../../context/ProfileContext';
import { useModel } from '../../context/ModelContext';
import { useWeakSpots } from '../../hooks/useSessionData';
import { startRound } from '../../services/rounds';
import type {
  RootStackParamList,
  RoundProgress,
  SessionSummary,
} from '../../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'RoundResult'>;

export function RoundResultScreen({ route, navigation }: Props) {
  const { roundId } = route.params;
  const { profile } = useProfile();
  const { modelState } = useModel();
  const { summary: weakSpotsSummary } = useWeakSpots();
  const [progress, setProgress] = useState<RoundProgress | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getRoundProgress(roundId)
      .then(next => {
        if (!cancelled) {
          setProgress(next);
        }
      })
      .catch(() => {});
    listSessionsForRound(roundId)
      .then(next => {
        if (!cancelled) {
          setSessions(next);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [roundId]);

  const startAnother = async () => {
    if (!profile || starting) {
      return;
    }
    setStarting(true);
    try {
      const next = await startRound(profile, weakSpotsSummary);
      navigation.replace('Exercise', { sessionId: next.sessionId });
    } catch (error) {
      console.warn('Failed to start another round', error);
    } finally {
      setStarting(false);
    }
  };

  if (!progress) {
    return <Screen title="Round results" />;
  }

  const correct = progress.totalCorrect;
  const total = progress.size;
  const percent = Math.round((correct / total) * 100);
  const corrections = sessions.flatMap(
    session => session.evaluation?.corrections ?? [],
  );
  const missedMcq = sessions.filter(
    session =>
      session.type === 'multiple_choice' &&
      session.exercise != null &&
      session.chosenIndex != null &&
      session.chosenIndex !== session.exercise.answerIndex,
  );

  return (
    <Screen title="Round complete" subtitle="Nice work — you showed up today.">
      <Card gap={spacing.sm} style={styles.hero}>
        <AppText variant="label" tone="primary">
          Round score
        </AppText>
        <AppText variant="display">
          {correct}/{total} correct
        </AppText>
        <AppText variant="bodySmall" tone="muted">
          {percent === 100
            ? 'Perfect round! Your streak is looking bright.'
            : percent >= 50
              ? 'Solid effort — the misses are now in your review plan.'
              : 'Tricky one. We will bring these back tomorrow.'}
        </AppText>
        {progress.targetErrorType ? (
          <Row wrap>
            <Chip label={`Focus: ${progress.targetErrorType}`} selected />
            <Chip label={`${percent}% accuracy`} tone="success" />
          </Row>
        ) : null}
      </Card>

      {corrections.length > 0 ? (
        <Card gap={spacing.sm} style={styles.card}>
          <SectionLabel>What to remember</SectionLabel>
          {corrections.slice(0, 4).map((correction, index) => (
            <View key={`${correction.original_phrase}-${index}`} style={styles.row}>
              <AppText variant="bodySmall" tone="danger">
                {correction.original_phrase}
              </AppText>
              <AppText variant="bodySmall" tone="success">
                {correction.corrected_phrase}
              </AppText>
              <AppText variant="caption">{correction.explanation}</AppText>
            </View>
          ))}
        </Card>
      ) : null}

      {missedMcq.length > 0 ? (
        <Card gap={spacing.sm} style={styles.card}>
          <SectionLabel>Review tomorrow</SectionLabel>
          <AppText variant="bodySmall" tone="muted">
            {missedMcq.length} question{missedMcq.length === 1 ? '' : 's'} will
            come back in your spaced review.
          </AppText>
        </Card>
      ) : null}

      {correct < total ? (
        <Card tone="primary" gap={spacing.xs} style={styles.card}>
          <AppText variant="body" style={styles.accent}>
            Spaced review is on it
          </AppText>
          <AppText variant="bodySmall" tone="muted">
            These weak spots return tomorrow, then after 3, 7, 14, 30 and 60
            days as you get them right.
          </AppText>
        </Card>
      ) : (
        <Card tone="teal" gap={spacing.xs} style={styles.card}>
          <AppText variant="body" tone="success" style={styles.accent}>
            Perfect round
          </AppText>
          <AppText variant="bodySmall" tone="muted">
            Nothing to review from this one. Keep the streak going!
          </AppText>
        </Card>
      )}

      <Button
        title={starting ? 'Starting…' : 'Another round'}
        onPress={startAnother}
        disabled={!profile || modelState !== 'ready' || starting}
        loading={starting}
      />
      <Button
        title="Back home"
        variant="secondary"
        onPress={() => navigation.popToTop()}
        style={styles.secondary}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    marginBottom: spacing.md,
  },
  card: {
    marginBottom: spacing.md,
  },
  row: {
    gap: 2,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  accent: {
    fontWeight: '700',
  },
  secondary: {
    marginTop: spacing.sm,
  },
});
