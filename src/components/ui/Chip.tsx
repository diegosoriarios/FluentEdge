import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, fonts, radius, spacing } from '../../theme';

type ChipProps = {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  tone?: 'default' | 'success' | 'danger';
};

export function Chip({
  label,
  selected = false,
  onPress,
  tone = 'default',
}: ChipProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [
        styles.chip,
        tone === 'success' && styles.chipSuccess,
        tone === 'danger' && styles.chipDanger,
        selected && styles.chipSelected,
        onPress && pressed && styles.chipPressed,
      ]}>
      <Text
        style={[
          styles.chipText,
          tone === 'success' && styles.chipTextSuccess,
          tone === 'danger' && styles.chipTextDanger,
          selected && styles.chipTextSelected,
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingVertical: spacing.xs + 3,
    paddingHorizontal: spacing.md,
    minHeight: 36,
    justifyContent: 'center',
  },
  chipSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary + '88',
  },
  chipSuccess: {
    backgroundColor: colors.successSoft,
    borderColor: colors.borderSuccess,
  },
  chipDanger: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.borderDanger,
  },
  chipPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.97 }],
  },
  chipText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
    fontFamily: fonts.medium,
  },
  chipTextSelected: {
    color: colors.primaryDark,
    fontWeight: '700',
    fontFamily: fonts.semibold,
  },
  chipTextSuccess: {
    color: colors.success,
  },
  chipTextDanger: {
    color: colors.danger,
  },
});
