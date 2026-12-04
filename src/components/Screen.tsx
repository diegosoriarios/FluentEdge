import type { ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from './ui';
import { colors, fonts, spacing } from '../theme';

type Props = {
  title?: string;
  subtitle?: string;
  children?: ReactNode;
  scroll?: boolean;
  avoidKeyboard?: boolean;
  style?: StyleProp<ViewStyle>;
  onTitleLongPress?: () => void;
  decorated?: boolean;
};

export function Screen({
  title,
  subtitle,
  children,
  scroll = true,
  avoidKeyboard = false,
  style,
  onTitleLongPress,
  decorated = true,
}: Props) {
  const header =
    title || subtitle ? (
      <View style={styles.header}>
        {title ? (
          onTitleLongPress ? (
            <Pressable onLongPress={onTitleLongPress}>
              <AppText variant="display">{title}</AppText>
            </Pressable>
          ) : (
            <AppText variant="display">{title}</AppText>
          )
        ) : null}
        {subtitle ? (
          <AppText variant="body" tone="muted" style={styles.subtitle}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
    ) : null;

  let content: ReactNode =
    scroll ? (
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled">
        {header}
        <View style={[styles.content, style]}>{children}</View>
      </ScrollView>
    ) : (
      <View style={styles.fill}>
        {header}
        <View style={[styles.content, styles.contentFill, style]}>
          {children}
        </View>
      </View>
    );

  if (avoidKeyboard) {
    content = (
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        {content}
      </KeyboardAvoidingView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      {decorated ? (
        <View pointerEvents="none" style={styles.blobs}>
          <View style={[styles.blob, styles.blobSun]} />
          <View style={[styles.blob, styles.blobTeal]} />
          <View style={[styles.blob, styles.blobLavender]} />
        </View>
      ) : null}
      {content}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
    overflow: 'hidden',
  },
  fill: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: spacing.xl,
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  subtitle: {
    marginTop: spacing.xs,
    fontFamily: fonts.regular,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.lg,
  },
  contentFill: {
    flex: 1,
  },
  blobs: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  blob: {
    position: 'absolute',
    borderRadius: 999,
    opacity: 0.42,
  },
  blobSun: {
    width: 200,
    height: 200,
    backgroundColor: colors.sunSoft,
    top: -80,
    right: -65,
  },
  blobTeal: {
    width: 180,
    height: 180,
    backgroundColor: colors.tealSoft,
    top: 220,
    left: -100,
  },
  blobLavender: {
    width: 160,
    height: 160,
    backgroundColor: colors.lavenderSoft,
    bottom: 40,
    right: -80,
  },
});
