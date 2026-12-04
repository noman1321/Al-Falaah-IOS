import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { useTheme } from '@/theme/theme-context';
import { MIN_TOUCH_TARGET, Radius, Spacing } from '@/theme/tokens';

import { AppText } from './app-text';

export interface AppButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'destructive';
  disabled?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
}

/** A pill button: filled for the main action, glass for the others. */
export function AppButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  accessibilityHint,
}: AppButtonProps) {
  const { colors, glass } = useTheme();
  const inactive = disabled || loading;
  const isPrimary = variant === 'primary';
  const textColor = isPrimary ? 'onTint' : variant === 'destructive' ? 'dangerText' : 'tint';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        isPrimary
          ? { backgroundColor: colors.tint, borderColor: colors.tint, boxShadow: glass.tintShadow }
          : { backgroundColor: glass.control, borderColor: colors.border, boxShadow: glass.controlShadow },
        (pressed || inactive) && styles.dimmed,
      ]}>
      {loading ? <ActivityIndicator color={colors[textColor]} /> : null}
      <AppText variant="headline" color={textColor}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH_TARGET + 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  dimmed: {
    opacity: 0.6,
  },
});
