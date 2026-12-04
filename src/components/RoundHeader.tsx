import { StyleSheet, View } from 'react-native';
import { AppText, Chip, Row } from './ui';
import { colors, radius, spacing } from '../theme';

type Props = {
  index: number;
  size: number;
  targetErrorType?: string | null;
};

export function RoundHeader({ index, size, targetErrorType }: Props) {
  return (
    <View style={styles.wrap}>
      <Row justify="space-between" align="center">
        <AppText variant="bodySmall" style={styles.label}>
          Question {index + 1} of {size}
        </AppText>
        {targetErrorType ? <Chip label={targetErrorType} /> : null}
      </Row>
      <View style={styles.track}>
        {Array.from({ length: size }).map((_, dot) => (
          <View
            key={dot}
            style={[
              styles.segment,
              dot < index && styles.segmentDone,
              dot === index && styles.segmentCurrent,
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  label: {
    color: colors.textMuted,
    fontWeight: '700',
  },
  track: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  segment: {
    flex: 1,
    height: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
  },
  segmentDone: {
    backgroundColor: colors.success,
  },
  segmentCurrent: {
    backgroundColor: colors.primary,
  },
});
