import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { colors, radius, spacing } from '../../theme';

type CardProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'default' | 'primary' | 'danger' | 'teal' | 'sun';
  gap?: number;
};

export function Card({ children, style, tone = 'default', gap }: CardProps) {
  return (
    <View
      style={[
        styles.card,
        gap != null && { gap },
        tone === 'primary' && styles.cardPrimary,
        tone === 'danger' && styles.cardDanger,
        tone === 'teal' && styles.cardTeal,
        tone === 'sun' && styles.cardSun,
        style,
      ]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    shadowColor: colors.shadow,
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  cardPrimary: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.borderDanger,
  },
  cardDanger: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.borderDanger,
  },
  cardTeal: {
    backgroundColor: colors.tealSoft,
    borderColor: colors.borderTeal,
  },
  cardSun: {
    backgroundColor: colors.sunSoft,
    borderColor: colors.borderSun,
  },
});
