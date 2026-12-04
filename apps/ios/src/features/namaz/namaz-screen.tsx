import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { SectionHeader } from '@/components/section-header';
import { SegmentedControl } from '@/components/segmented-control';
import { StateView } from '@/components/state-view';
import { StatusBanner } from '@/components/status-banner';
import type { ContentSnapshot } from '@/data/models';
import { useCalendarMonth } from '@/data/use-calendar-month';
import { useDaySchedule } from '@/data/use-day-schedule';
import { buildDayRows, hasAnyPublishedTime } from '@/domain/prayer/day-rows';
import { QAZA_MEANING } from '@/domain/prayer/glossary';
import { getNextJamaat } from '@/domain/prayer/next-jamaat';
import { addMonths, getMonthOf } from '@/domain/time/month';
import {
  addDays,
  daysBetween,
  formatLongDate,
  getLocalDate,
  isFriday,
  resolveTimeZone,
  type LocalDate,
} from '@/domain/time/zoned';
import { EventsCard } from '@/features/home/home-cards';
import { PrayerTable } from '@/features/prayer/prayer-table';
import { ContentBanners } from '@/features/shared/content-banners';
import { ContentGate } from '@/features/shared/content-gate';
import { useNow } from '@/hooks/use-now';
import { Spacing } from '@/theme/tokens';

import { DateNavigator } from './date-navigator';
import { MonthCalendar } from './month-calendar';
import { PeriodsCard } from './periods-card';

/** How far from today the timetable can be browsed, in days and in months. */
const MAX_DAYS_FROM_TODAY = 366;
const MAX_MONTHS_FROM_TODAY = 12;

type ViewMode = 'day' | 'month';

const VIEW_OPTIONS = [
  { value: 'day', label: 'Day' },
  { value: 'month', label: 'Month' },
] as const;

export function NamazScreen() {
  return <ContentGate>{(snapshot) => <NamazContent snapshot={snapshot} />}</ContentGate>;
}

function NamazContent({ snapshot }: { snapshot: ContentSnapshot }) {
  const router = useRouter();
  const now = useNow(15_000);
  const timeZone = resolveTimeZone(snapshot.config.masjid.timezone);
  const today = getLocalDate(now, timeZone);

  const [view, setView] = useState<ViewMode>('day');
  // Null means "follow today", so the screen rolls over at midnight on its own.
  const [pickedDate, setPickedDate] = useState<LocalDate | null>(null);
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);

  const date = pickedDate ?? today;
  const month = pickedMonth ?? getMonthOf(date);
  const isToday = date === today;
  const offset = daysBetween(today, date);

  const schedule = useDaySchedule(date, snapshot);
  const calendar = useCalendarMonth(month, snapshot);

  const selectDate = (next: LocalDate) => {
    setPickedDate(next === today ? null : next);
    setPickedMonth(null);
  };

  const currentMonth = getMonthOf(today);
  const firstMonth = addMonths(currentMonth, -MAX_MONTHS_FROM_TODAY);
  const lastMonth = addMonths(currentMonth, MAX_MONTHS_FROM_TODAY);

  const rows = buildDayRows(date, schedule.day);
  const next = isToday ? getNextJamaat(snapshot.days, now, timeZone) : null;
  const nextKey = next && next.date === date ? next.rowKey : null;

  const calendarDay = getMonthOf(date) === month ? calendar.days.get(date) : undefined;
  const hijriLabel = schedule.day?.hijri?.label ?? calendarDay?.hijri?.label ?? null;
  const events = calendarDay?.events ?? snapshot.events.filter((event) => event.date === date);

  const jumaEffective = isFriday(date) ? (schedule.day?.jumaEffectiveDate ?? null) : null;

  return (
    <>
      <ContentBanners />

      <SegmentedControl
        options={VIEW_OPTIONS}
        value={view}
        onChange={setView}
        accessibilityLabel="Timetable view"
      />

      {view === 'day' ? (
        <DateNavigator
          date={date}
          hijriLabel={hijriLabel}
          isToday={isToday}
          canGoBack={offset > -MAX_DAYS_FROM_TODAY}
          canGoForward={offset < MAX_DAYS_FROM_TODAY}
          onPrevious={() => selectDate(addDays(date, -1))}
          onNext={() => selectDate(addDays(date, 1))}
          onToday={() => selectDate(today)}
        />
      ) : (
        <>
          <MonthCalendar
            month={month}
            days={calendar.days}
            today={today}
            selectedDate={date}
            canGoBack={month > firstMonth}
            canGoForward={month < lastMonth}
            onPreviousMonth={() => setPickedMonth(addMonths(month, -1))}
            onNextMonth={() => setPickedMonth(addMonths(month, 1))}
            onSelectDate={(next) => {
              selectDate(next);
              // The day's Islamic date and events slide up in a sheet.
              router.push({ pathname: '/namaz/day', params: { date: next } });
            }}
          />
          {calendar.status === 'error' ? (
            <>
              <StatusBanner
                tone="warning"
                icon={calendar.errorKind === 'offline' ? 'offline' : 'warning'}
                title="Islamic dates for this month could not be loaded"
                message="Only the days saved on this iPhone show an Islamic date and events."
              />
              <AppButton label="Try again" variant="secondary" onPress={calendar.retry} />
            </>
          ) : null}
          {calendar.status === 'ready' && !calendar.isComplete ? (
            <StatusBanner
              tone="info"
              icon="info"
              title="Limited month view"
              message="Islamic dates are shown only for the days included in the sample data."
            />
          ) : null}
          <Card style={styles.selectedDay}>
            <AppText variant="headline" accessibilityRole="header">
              {formatLongDate(date)}
            </AppText>
            <AppText variant="subhead" color={hijriLabel ? 'accent' : 'textSecondary'} style={styles.bold}>
              {hijriLabel ?? 'Islamic date not available'}
            </AppText>
            <AppButton label="View timings for this day" variant="secondary" onPress={() => setView('day')} />
          </Card>
        </>
      )}

      {view === 'day' ? (
        <>
          <View style={styles.section}>
            <SectionHeader title="Prayer timings" />
            <Card padded={false} style={styles.tableCard}>
              {schedule.status === 'loading' ? (
                <StateView kind="loading" title="Loading timings" />
              ) : schedule.status === 'error' ? (
                <StateView
                  kind="error"
                  icon={schedule.errorKind === 'offline' ? 'offline' : 'warning'}
                  title={
                    schedule.errorKind === 'offline'
                      ? "Can't load this date while offline"
                      : 'Timings could not be loaded'
                  }
                  message="Only the next two weeks are saved on this iPhone."
                  actionLabel="Try again"
                  onAction={schedule.retry}
                />
              ) : hasAnyPublishedTime(date, schedule.day) ? (
                <PrayerTable rows={rows} nextKey={nextKey} />
              ) : (
                <StateView
                  kind="empty"
                  icon="calendar"
                  title="No timings published"
                  message="The masjid committee has not published timings for this date."
                />
              )}
            </Card>
            {schedule.status === 'ready' && hasAnyPublishedTime(date, schedule.day) ? (
              <AppText variant="footnote" color="textSecondary" style={styles.note}>
                {QAZA_MEANING}
              </AppText>
            ) : null}
            {jumaEffective ? (
              <AppText variant="footnote" color="textSecondary" style={styles.note}>
                Juma timing in effect since {formatLongDate(jumaEffective)}.
              </AppText>
            ) : null}
            {isFriday(date) && schedule.status === 'ready' ? (
              <AppText variant="footnote" color="textSecondary" style={styles.note}>
                On Fridays, Juma is held in place of Dhuhr.
              </AppText>
            ) : null}
          </View>

          {schedule.status === 'ready' ? (
            <View style={styles.section}>
              <SectionHeader title="Prayer periods" />
              <PeriodsCard periods={schedule.day?.periods ?? []} />
            </View>
          ) : null}
        </>
      ) : null}

      <View style={styles.section}>
        <SectionHeader title={isToday ? "Today's events" : 'Events on this day'} />
        <EventsCard events={events} emptyMessage={isToday ? 'No events today.' : 'No events on this day.'} />
      </View>

      <AppText variant="footnote" color="textSecondary" style={styles.note}>
        All timings are entered and published by the masjid committee. Islamic dates may be adjusted
        by the committee after moon sighting.
      </AppText>
    </>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.sm,
  },
  tableCard: {
    paddingVertical: Spacing.sm,
  },
  selectedDay: {
    gap: Spacing.sm,
  },
  note: {
    paddingHorizontal: Spacing.lg,
  },
  bold: {
    fontWeight: '600',
  },
});
