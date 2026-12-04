import { useCallback, useState } from 'react';
import { FlatList, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { AppText, Card, Chip, Row } from '../../components/ui';
import { spacing } from '../../theme';
import { listRounds } from '../../data';
import { formatDateTime } from '../../utils/format';
import type { RoundProgress } from '../../navigation/types';

export function RoundHistoryList() {
  const [rounds, setRounds] = useState<RoundProgress[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setRounds(await listRounds(30));
    } catch (error) {
      console.warn('Failed to load rounds', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  return (
    <FlatList
      data={rounds}
      keyExtractor={item => item.id}
      renderItem={({ item }) => {
        const percent = Math.round(
          (item.totalCorrect / Math.max(item.size, 1)) * 100,
        );
        return (
          <Card gap={spacing.xs}>
            <AppText variant="micro">{formatDateTime(item.createdAt)}</AppText>
            <AppText variant="body">
              {item.targetErrorType ?? 'Mixed round'}
            </AppText>
            <Row wrap gap={spacing.xs}>
              <Chip
                label={`${item.totalCorrect}/${item.size} correct`}
                tone={item.totalCorrect === item.size ? 'success' : 'default'}
              />
              <Chip label={`${percent}% accuracy`} />
              {item.isComplete ? (
                <Chip label="Completed" tone="success" />
              ) : (
                <Chip label={`In progress (${item.answered}/${item.size})`} />
              )}
            </Row>
          </Card>
        );
      }}
      ListEmptyComponent={
        <AppText variant="body" tone="muted" style={styles.empty}>
          {loading
            ? 'Loading…'
            : 'No rounds yet. Start a quick round from Home to see it here.'}
        </AppText>
      }
      contentContainerStyle={styles.listContent}
    />
  );
}

const styles = StyleSheet.create({
  listContent: {
    gap: spacing.sm,
    paddingBottom: spacing.lg,
  },
  empty: {
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});
