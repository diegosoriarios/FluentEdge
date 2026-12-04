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
    shadowColor: '#B08968',
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  cardPrimary: {
    backgroundColor: colors.primarySoft,
    borderColor: '#F7C4C0',
  },
  cardDanger: {
    backgroundColor: colors.dangerSoft,
    borderColor: '#F7C4C0',
  },
  cardTeal: {
    backgroundColor: colors.tealSoft,
    borderColor: '#B7EBE3',
  },
  cardSun: {
    backgroundColor: colors.sunSoft,
    borderColor: '#FBE3A2',
  },
});
