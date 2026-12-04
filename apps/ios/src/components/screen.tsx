import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';

import { useTheme } from '@/theme/theme-context';
import { Spacing } from '@/theme/tokens';

export interface ScreenProps {
  children: ReactNode;
  /** Enables pull-to-refresh when provided. */
  onRefresh?: () => void;
  refreshing?: boolean;
}

/**
 * Scrolling screen container. The ScrollView must stay the first child of the
 * route so the native tab bar and large-title header can adjust its insets.
 * It has no background of its own: the gradient behind it is drawn by the
 * navigation stack (see `TabStack`) and stays still while the content scrolls.
 */
export function Screen({ children, onRefresh, refreshing = false }: ScreenProps) {
  const { colors } = useTheme();

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.tint} />
        ) : undefined
      }>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.lg,
  },
});
