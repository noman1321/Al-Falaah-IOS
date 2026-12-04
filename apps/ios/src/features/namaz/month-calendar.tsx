import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import type { CalendarDay } from '@/data/models';
import { describeDayMarks, getDayMark, getEventCategories, type DayMark } from '@/domain/calendar/day-marks';
import {
  buildMonthGrid,
  formatMonthTitle,
  WEEKDAY_SHORT_NAMES,
  type LocalMonth,
} from '@/domain/time/month';
import { formatLongDate, type LocalDate } from '@/domain/time/zoned';
import type { ThemeColors } from '@/theme/colors';
import { useTheme } from '@/theme/theme-context';
import { MIN_TOUCH_TARGET, Radius, Spacing } from '@/theme/tokens';

export interface MonthCalendarProps {
  month: LocalMonth;
  days: Map<LocalDate, CalendarDay>;
  today: LocalDate;
  selectedDate: LocalDate;
  canGoBack: boolean;
  canGoForward: boolean;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  onSelectDate: (date: LocalDate) => void;
}

function describeDay(date: LocalDate, day: CalendarDay | undefined, isToday: boolean): string {
  return [
    isToday ? 'Today' : null,
    formatLongDate(date),
    day?.hijri?.label ?? null,
    describeDayMarks(date, day?.events ?? []),
  ]
    .filter(Boolean)
    .join(', ');
}

function markColors(colors: ThemeColors, mark: DayMark): { fill: string; mark: string } {
  if (mark === 'islamic') {
    return { fill: colors.calendarIslamicFill, mark: colors.calendarIslamicMark };
  }
  if (mark === 'masjid') {
    return { fill: colors.calendarMasjidFill, mark: colors.calendarMasjidMark };
  }
  return { fill: colors.calendarJumaFill, mark: colors.calendarJumaMark };
}

const KEY_ITEMS: { mark: DayMark; label: string }[] = [
  { mark: 'juma', label: 'Juma' },
  { mark: 'islamic', label: 'Islamic event' },
  { mark: 'masjid', label: 'Masjid event' },
];

/** Explains the day colours. Colour is never the only cue: event days also carry a dot. */
function ColourKey() {
  const { colors } = useTheme();

  return (
    <View style={styles.key}>
      <View style={styles.keyRow} accessible accessibilityLabel="Colour key: a gold outline is today, green is Juma, purple is an Islamic event, blue is a masjid event.">
        <View style={styles.keyItem}>
          <View style={[styles.swatch, { borderColor: colors.accent }]} />
          <AppText variant="caption" color="textSecondary">
            Today
          </AppText>
        </View>
        {KEY_ITEMS.map((item) => {
          const tone = markColors(colors, item.mark);
          return (
            <View key={item.mark} style={styles.keyItem}>
              <View style={[styles.swatch, { backgroundColor: tone.fill, borderColor: tone.mark }]} />
              <AppText variant="caption" color="textSecondary">
                {item.label}
              </AppText>
            </View>
          );
        })}
      </View>
      <AppText variant="caption" color="textSecondary" style={styles.centered}>
        Large number: English date. Small number: Islamic date.{'\n'}Tap a date to see its events.
      </AppText>
    </View>
  );
}

/**
 * Gregorian month grid with the Hijri day under each date. Fridays and days
 * with an event are tinted, and a dot marks each kind of event on a day.
 */
export function MonthCalendar({
  month,
  days,
  today,
  selectedDate,
  canGoBack,
  canGoForward,
  onPreviousMonth,
  onNextMonth,
  onSelectDate,
}: MonthCalendarProps) {
  const { colors, glass } = useTheme();
  const weeks = buildMonthGrid(month);

  // The Hijri months this Gregorian month spans, for the subtitle.
  const hijriMonths: string[] = [];
  for (const day of days.values()) {
    const label = day.hijri ? `${day.hijri.monthName} ${day.hijri.year}` : null;
    if (label && !hijriMonths.includes(label)) {
      hijriMonths.push(label);
    }
  }

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          accessibilityState={{ disabled: !canGoBack }}
          disabled={!canGoBack}
          hitSlop={8}
          onPress={onPreviousMonth}
          style={({ pressed }) => [
            styles.arrow,
            { backgroundColor: glass.track },
            (pressed || !canGoBack) && styles.dimmed,
          ]}>
          <Icon name="chevronLeft" size={18} color={colors.tint} />
        </Pressable>
        <View style={styles.titleBlock} accessible accessibilityRole="header">
          <AppText variant="headline" style={styles.centered}>
            {formatMonthTitle(month)}
          </AppText>
          {hijriMonths.length > 0 ? (
            <AppText variant="footnote" color="accent" style={styles.centered}>
              {hijriMonths.join(' – ')} AH
            </AppText>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next month"
          accessibilityState={{ disabled: !canGoForward }}
          disabled={!canGoForward}
          hitSlop={8}
          onPress={onNextMonth}
          style={({ pressed }) => [
            styles.arrow,
            { backgroundColor: glass.track },
            (pressed || !canGoForward) && styles.dimmed,
          ]}>
          <Icon name="chevronRight" size={18} color={colors.tint} />
        </Pressable>
      </View>

      <View style={styles.week} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WEEKDAY_SHORT_NAMES.map((name) => (
          <AppText key={name} variant="caption" color="textSecondary" style={styles.weekday}>
            {name.toUpperCase()}
          </AppText>
        ))}
      </View>

      {weeks.map((week, weekIndex) => (
        <View key={weekIndex} style={styles.week}>
          {week.map((date, dayIndex) => {
            if (!date) {
              return <View key={`blank-${dayIndex}`} style={styles.cell} />;
            }
            const day = days.get(date);
            const isToday = date === today;
            const isSelected = date === selectedDate;
            const events = day?.events ?? [];
            const mark = getDayMark(date, events);
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityLabel={describeDay(date, day, isToday)}
                accessibilityHint="Shows this day's Islamic date and events"
                accessibilityState={{ selected: isSelected }}
                onPress={() => onSelectDate(date)}
                style={[
                  styles.cell,
                  styles.dayCell,
                  mark && { backgroundColor: markColors(colors, mark).fill },
                  isToday && { borderColor: colors.accent },
                  isSelected && { backgroundColor: colors.tint, borderColor: colors.tint },
                ]}>
                <AppText
                  variant="callout"
                  color={isSelected ? 'onTint' : 'text'}
                  style={[styles.dayNumber, (isToday || isSelected) && styles.strong]}
                  maxFontSizeMultiplier={1.3}>
                  {Number(date.slice(8, 10))}
                </AppText>
                <AppText
                  variant="caption"
                  color={isSelected ? 'onTint' : 'accent'}
                  style={styles.dayNumber}
                  maxFontSizeMultiplier={1.2}>
                  {day?.hijri ? day.hijri.day : ' '}
                </AppText>
                <View style={styles.dots}>
                  {getEventCategories(events).map((category) => (
                    <View
                      key={category}
                      style={[
                        styles.dot,
                        { backgroundColor: isSelected ? colors.onTint : markColors(colors, category).mark },
                      ]}
                    />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}

      <ColourKey />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.xs,
    paddingHorizontal: Spacing.xs,
  },
  arrow: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: MIN_TOUCH_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  centered: {
    textAlign: 'center',
  },
  week: {
    flexDirection: 'row',
    gap: 2,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    paddingVertical: Spacing.xs,
  },
  cell: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET + 8,
  },
  dayCell: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    borderRadius: Radius.sm,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: 'transparent',
    paddingVertical: 2,
  },
  dayNumber: {
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  strong: {
    fontWeight: '700',
  },
  dots: {
    flexDirection: 'row',
    gap: 3,
    height: 5,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  key: {
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  keyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: Spacing.md,
    rowGap: Spacing.xs,
  },
  keyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
  },
  swatch: {
    width: 14,
    height: 14,
    borderRadius: 4,
    borderCurve: 'continuous',
    borderWidth: 1.5,
  },
  dimmed: {
    opacity: 0.4,
  },
});
