import { Pressable, StyleSheet, View } from 'react-native';

import { MIN_TOUCH_TARGET, Spacing } from '@/theme/tokens';

import { AppText } from './app-text';

export interface SectionHeaderProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Read by VoiceOver in place of the short visible action label. */
  actionAccessibilityLabel?: string;
}

export function SectionHeader({ title, actionLabel, onAction, actionAccessibilityLabel }: SectionHeaderProps) {
  return (
    <View style={styles.header}>
      <AppText variant="title" accessibilityRole="header" style={styles.title}>
        {title}
      </AppText>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
          onPress={onAction}
          hitSlop={8}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
          <AppText variant="subhead" color="tint" style={styles.actionText}>
            {actionLabel}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingHorizontal: Spacing.xs,
  },
  title: {
    flex: 1,
  },
  action: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  actionText: {
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.6,
  },
});
