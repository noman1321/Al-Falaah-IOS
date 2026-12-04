import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { StateView } from '@/components/state-view';
import type { ContentSnapshot } from '@/data/models';
import type { RamadanDay } from '@/domain/ramadan/next-moment';
import {
  formatShortDate,
  formatTime12h,
  getLocalDate,
  getWeekdayName,
  resolveTimeZone,
} from '@/domain/time/zoned';
import { ContentBanners } from '@/features/shared/content-banners';
import { ContentGate } from '@/features/shared/content-gate';
import { useNow } from '@/hooks/use-now';
import { useTheme } from '@/theme/theme-context';
import { Spacing } from '@/theme/tokens';

/** The committee's Sehri and Iftar table for the whole month. */
export function RamadanScreen() {
  return <ContentGate>{(snapshot) => <RamadanContent snapshot={snapshot} />}</ContentGate>;
}

function RamadanContent({ snapshot }: { snapshot: ContentSnapshot }) {
  const { colors, glass } = useTheme();
  const now = useNow(60_000);
  const { config, ramadan } = snapshot;
  const today = getLocalDate(now, resolveTimeZone(config.masjid.timezone));

  if (!config.ramadanEnabled || !ramadan.isEnabled) {
    return (
      <>
        <ContentBanners />
        <Card>
          <StateView
            kind="empty"
            icon="moon"
            title="Ramadan schedule is not available"
            message="The masjid committee switches this on and publishes the Sehri and Iftar times for Ramadan."
          />
        </Card>
      </>
    );
  }

  const days = [...ramadan.days].sort((a, b) => a.ramadanDay - b.ramadanDay);

  return (
    <>
      <ContentBanners />
      {ramadan.ramadanYear ? (
        <AppText variant="title" accessibilityRole="header" style={styles.heading}>
          Ramadan {ramadan.ramadanYear}
        </AppText>
      ) : null}

      {days.length === 0 ? (
        <Card>
          <StateView
            kind="empty"
            icon="moon"
            title="Times not published yet"
            message="The committee has not published the Sehri and Iftar times."
          />
        </Card>
      ) : (
        <Card padded={false} style={styles.table}>
          <View style={[styles.row, styles.headerRow]} accessible={false}>
            <AppText variant="caption" color="textSecondary" style={styles.dayColumn}>
              DAY
            </AppText>
            <AppText variant="caption" color="textSecondary" style={styles.dateColumn}>
              DATE
            </AppText>
            <AppText variant="caption" color="textSecondary" style={styles.timeColumn}>
              SEHRI ENDS
            </AppText>
            <AppText variant="caption" color="textSecondary" style={styles.timeColumn}>
              IFTAR
            </AppText>
          </View>
          {days.map((day) => (
            <RamadanRow
              key={day.ramadanDay}
              day={day}
              isToday={day.date === today}
              borderColor={colors.border}
              highlightColor={glass.highlight}
            />
          ))}
        </Card>
      )}

      <AppText variant="footnote" color="textSecondary" style={styles.heading}>
        Times are entered and published by the masjid committee.
      </AppText>
    </>
  );
}

interface RamadanRowProps {
  day: RamadanDay;
  isToday: boolean;
  borderColor: string;
  highlightColor: string;
}

function RamadanRow({ day, isToday, borderColor, highlightColor }: RamadanRowProps) {
  const sehri = formatTime12h(day.sehriEndTime) ?? 'not published';
  const iftar = formatTime12h(day.iftarTime) ?? 'not published';

  return (
    <View
      accessible
      accessibilityLabel={`${isToday ? 'Today, ' : ''}Ramadan day ${day.ramadanDay}, ${getWeekdayName(day.date)} ${formatShortDate(day.date)}. Sehri ends ${sehri}. Iftar ${iftar}.`}
      style={[
        styles.row,
        { borderTopColor: borderColor, borderTopWidth: StyleSheet.hairlineWidth },
        isToday && { backgroundColor: highlightColor },
      ]}>
      <AppText variant="time" style={styles.dayColumn}>
        {day.ramadanDay}
      </AppText>
      <View style={styles.dateColumn}>
        <AppText variant="subhead">{formatShortDate(day.date)}</AppText>
        <AppText variant="caption" color={isToday ? 'accent' : 'textSecondary'}>
          {isToday ? 'TODAY' : getWeekdayName(day.date).slice(0, 3)}
        </AppText>
      </View>
      <AppText variant="time" style={styles.timeColumn}>
        {formatTime12h(day.sehriEndTime) ?? '—'}
      </AppText>
      <AppText variant="time" style={styles.timeColumn}>
        {formatTime12h(day.iftarTime) ?? '—'}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: {
    paddingHorizontal: Spacing.xs,
  },
  table: {
    paddingVertical: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  headerRow: {
    paddingVertical: Spacing.sm,
  },
  dayColumn: {
    width: 32,
  },
  dateColumn: {
    flex: 1.2,
  },
  timeColumn: {
    flex: 1,
    textAlign: 'right',
  },
});
