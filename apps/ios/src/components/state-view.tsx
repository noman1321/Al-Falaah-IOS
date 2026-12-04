import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/theme-context';
import { Spacing } from '@/theme/tokens';

import { AppButton } from './app-button';
import { AppText } from './app-text';
import { Icon, type IconName } from './icon';

export interface StateViewProps {
  kind: 'loading' | 'empty' | 'error';
  title: string;
  message?: string;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
}

/** Centered loading, empty or error state for a screen or a card. */
export function StateView({ kind, title, message, icon, actionLabel, onAction }: StateViewProps) {
  const { colors } = useTheme();
  const resolvedIcon: IconName | null = icon ?? (kind === 'error' ? 'warning' : null);

  return (
    <View
      style={styles.container}
      accessibilityLiveRegion={kind === 'error' ? 'polite' : 'none'}>
      {kind === 'loading' ? (
        <ActivityIndicator color={colors.tint} />
      ) : resolvedIcon ? (
        <Icon name={resolvedIcon} size={28} color={colors.textSecondary} />
      ) : null}
      <AppText variant="headline" style={styles.centered}>
        {title}
      </AppText>
      {message ? (
        <AppText variant="subhead" color="textSecondary" style={styles.centered}>
          {message}
        </AppText>
      ) : null}
      {actionLabel && onAction ? <AppButton label={actionLabel} onPress={onAction} variant="secondary" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
  },
  centered: {
    textAlign: 'center',
  },
});
