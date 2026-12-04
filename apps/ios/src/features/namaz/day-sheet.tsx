import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { StateView } from '@/components/state-view';
import { useContent } from '@/data/content-context';
import type { ContentSnapshot } from '@/data/models';
import { useCalendarMonth } from '@/data/use-calendar-month';
import { groupEventsByCategory } from '@/domain/calendar/day-marks';
import { getMonthOf } from '@/domain/time/month';
import { formatLongDate, isFriday, isValidLocalDate, type LocalDate } from '@/domain/time/zoned';
import { EventItem } from '@/features/home/home-cards';
import { useTheme } from '@/theme/theme-context';
import { Radius, Spacing } from '@/theme/tokens';

/**
 * The card that slides up when a calendar day is tapped: the day's Islamic
 * date and its events. Presented by the Namaz stack as an iOS sheet, which the
 * user can drag taller or swipe away.
 */
export function DaySheetScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();
  const { snapshot } = useContent();
  const date = typeof params.date === 'string' && isValidLocalDate(params.date) ? params.date : null;

  return (
    // No background here: the sheet's gradient is set by the Namaz stack.
    <ScrollView
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic">
      {date && snapshot ? (
        <DayDetails date={date} snapshot={snapshot} />
      ) : (
        <Card>
          <StateView kind="error" title="This day could not be shown" message="Close this card and tap the date again." />
        </Card>
      )}
      <AppButton label="Done" variant="secondary" onPress={() => router.back()} />
    </ScrollView>
  );
}

function DayDetails({ date, snapshot }: { date: LocalDate; snapshot: ContentSnapshot }) {
  const { colors } = useTheme();
  const calendar = useCalendarMonth(getMonthOf(date), snapshot);
  const day = calendar.days.get(date);
  const events = day?.events ?? [];
  const hijriLabel = day?.hijri?.label ?? snapshot.days.find((item) => item.date === date)?.hijri?.label ?? null;
  const groups = groupEventsByCategory(events);

  return (
    <>
      <View style={styles.heading}>
        <AppText variant="title" color={hijriLabel ? 'accent' : 'textSecondary'} accessibilityRole="header" style={styles.centered}>
          {hijriLabel ?? 'Islamic date not available'}
        </AppText>
        <AppText variant="subhead" color="textSecondary" style={styles.centered}>
          {formatLongDate(date)}
        </AppText>
        {isFriday(date) ? (
          <View style={[styles.pill, { backgroundColor: colors.calendarJumaFill, borderColor: colors.calendarJumaMark }]}>
            <AppText variant="caption">Juma</AppText>
          </View>
        ) : null}
      </View>

      {groups.map((group) => (
        <View key={group.category} style={styles.group}>
          <AppText variant="headline" accessibilityRole="header" style={styles.groupHeading}>
            {group.heading}
          </AppText>
          <Card style={styles.events}>
            {group.events.map((event) => (
              <EventItem key={event.id} event={event} />
            ))}
          </Card>
        </View>
      ))}

      {groups.length === 0 ? (
        <Card>
          {calendar.status === 'loading' ? (
            <StateView kind="loading" title="Loading events" />
          ) : calendar.status === 'error' ? (
            <StateView
              kind="error"
              icon={calendar.errorKind === 'offline' ? 'offline' : 'warning'}
              title="Events could not be loaded"
              message="Check your connection and try again."
              actionLabel="Try again"
              onAction={calendar.retry}
            />
          ) : (
            <AppText variant="subhead" color="textSecondary" style={styles.centered}>
              No events on this day.
            </AppText>
          )}
        </Card>
      ) : null}

      <AppText variant="footnote" color="textSecondary" style={styles.centered}>
        Islamic dates may be adjusted by the committee after moon sighting.
      </AppText>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.lg,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.xxl,
    gap: Spacing.lg,
  },
  heading: {
    alignItems: 'center',
    gap: Spacing.xs,
  },
  centered: {
    textAlign: 'center',
  },
  pill: {
    marginTop: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  group: {
    gap: Spacing.sm,
  },
  groupHeading: {
    paddingHorizontal: Spacing.xs,
  },
  events: {
    gap: Spacing.md,
  },
});
