import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { formatLongDate, type LocalDate } from '@/domain/time/zoned';
import { useTheme } from '@/theme/theme-context';
import { MIN_TOUCH_TARGET, Spacing } from '@/theme/tokens';

export interface DateNavigatorProps {
  date: LocalDate;
  hijriLabel: string | null;
  isToday: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
}

function ArrowButton({
  direction,
  disabled,
  onPress,
}: {
  direction: 'previous' | 'next';
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors, glass } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction === 'previous' ? 'Previous day' : 'Next day'}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        styles.arrow,
        { backgroundColor: glass.track },
        (pressed || disabled) && styles.dimmed,
      ]}>
      <Icon
        name={direction === 'previous' ? 'chevronLeft' : 'chevronRight'}
        size={18}
        color={colors.tint}
      />
    </Pressable>
  );
}

/** Shows the selected date in both calendars and steps one day at a time. */
export function DateNavigator({
  date,
  hijriLabel,
  isToday,
  canGoBack,
  canGoForward,
  onPrevious,
  onNext,
  onToday,
}: DateNavigatorProps) {
  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <ArrowButton direction="previous" disabled={!canGoBack} onPress={onPrevious} />
        <View
          style={styles.center}
          accessible
          accessibilityRole="header"
          accessibilityLabel={[isToday ? 'Today' : null, formatLongDate(date), hijriLabel]
            .filter(Boolean)
            .join(', ')}>
          <AppText variant="headline" style={styles.centered}>
            {formatLongDate(date)}
          </AppText>
          {hijriLabel ? (
            <AppText variant="subhead" color="accent" style={[styles.centered, styles.hijri]}>
              {hijriLabel}
            </AppText>
          ) : null}
          {isToday ? (
            <AppText variant="caption" color="textSecondary" style={styles.centered}>
              TODAY
            </AppText>
          ) : null}
        </View>
        <ArrowButton direction="next" disabled={!canGoForward} onPress={onNext} />
      </View>
      {isToday ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go to today"
          onPress={onToday}
          style={({ pressed }) => [styles.todayButton, pressed && styles.dimmed]}>
          <AppText variant="subhead" color="tint" style={styles.todayLabel}>
            Go to today
          </AppText>
        </Pressable>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  arrow: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: MIN_TOUCH_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    flex: 1,
    gap: 2,
  },
  centered: {
    textAlign: 'center',
  },
  hijri: {
    fontWeight: '600',
  },
  todayButton: {
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayLabel: {
    fontWeight: '600',
  },
  dimmed: {
    opacity: 0.4,
  },
});
