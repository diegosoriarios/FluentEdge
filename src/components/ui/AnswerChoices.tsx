import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { TextStyle } from 'react-native';
import { colors, fonts, radius, spacing } from '../../theme';

type Props = {
  options: string[];
  answerIndex: number;
  selected: number | null;
  checked: boolean;
  onSelect?: (index: number) => void;
};

const LETTERS = ['A', 'B', 'C', 'D'];

type ChoiceState = 'idle' | 'selected' | 'correct' | 'wrong' | 'muted';

const STATE_STYLES: Record<
  ChoiceState,
  {
    card: TextStyle;
    pill: TextStyle;
    pillText: TextStyle;
    label: TextStyle;
  }
> = {
  idle: {
    card: { backgroundColor: colors.card, borderColor: colors.border },
    pill: { backgroundColor: colors.surface2 },
    pillText: { color: colors.textMuted },
    label: {},
  },
  selected: {
    card: { backgroundColor: colors.lavenderSoft, borderColor: colors.violet },
    pill: { backgroundColor: colors.violet },
    pillText: { color: colors.onAccent },
    label: { color: colors.text, fontWeight: '600' },
  },
  correct: {
    card: { backgroundColor: colors.successSoft, borderColor: colors.success },
    pill: { backgroundColor: colors.success },
    pillText: { color: colors.onAccent },
    label: { color: colors.success, fontWeight: '700' },
  },
  wrong: {
    card: { backgroundColor: colors.dangerSoft, borderColor: colors.danger },
    pill: { backgroundColor: colors.danger },
    pillText: { color: colors.onAccent },
    label: { color: colors.danger, fontWeight: '700' },
  },
  muted: {
    card: { backgroundColor: colors.card, borderColor: colors.border },
    pill: { backgroundColor: colors.surface2 },
    pillText: { color: colors.subdued },
    label: { color: colors.subdued },
  },
};

function getState(
  index: number,
  selected: number | null,
  checked: boolean,
  answerIndex: number,
): ChoiceState {
  if (!checked) {
    return index === selected ? 'selected' : 'idle';
  }
  if (index === answerIndex) {
    return 'correct';
  }
  if (index === selected) {
    return 'wrong';
  }
  return 'muted';
}

export function AnswerChoices({
  options,
  answerIndex,
  selected,
  checked,
  onSelect,
}: Props) {
  return (
    <View style={styles.list}>
      {options.map((option, index) => {
        const state = getState(index, selected, checked, answerIndex);
        const stateStyle = STATE_STYLES[state];
        return (
          <Pressable
            key={`${option}-${index}`}
            disabled={checked || !onSelect}
            onPress={() => onSelect?.(index)}
            style={({ pressed }) => [
              styles.choice,
              stateStyle.card,
              pressed && !checked && styles.choicePressed,
            ]}>
            <View style={[styles.pill, stateStyle.pill]}>
              <Text style={[styles.pillText, stateStyle.pillText]}>
                {LETTERS[index] ?? index + 1}
              </Text>
            </View>
            <Text style={[styles.choiceText, stateStyle.label]}>{option}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: spacing.sm,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    minHeight: 60,
    borderRadius: radius.md,
    borderWidth: 2,
    shadowColor: colors.shadow,
    shadowOpacity: 0.07,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  choicePressed: {
    opacity: 0.8,
    transform: [{ scale: 0.99 }],
  },
  pill: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: {
    fontSize: 13,
    fontWeight: '800',
    fontFamily: fonts.bold,
  },
  choiceText: {
    flex: 1,
    fontSize: 15,
    color: colors.text,
    lineHeight: 22,
    fontFamily: fonts.medium,
  },
});
