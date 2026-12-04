import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { describeCountdown, formatCountdown, getCountdownParts } from '@/domain/prayer/countdown';
import type { JamaatCandidate } from '@/domain/prayer/next-jamaat';
import { addDays, formatShortDate, formatTime12h, getWeekdayName, type LocalDate } from '@/domain/time/zoned';
import { useTheme } from '@/theme/theme-context';
import { Radius, Spacing } from '@/theme/tokens';

export interface NextJamaatCardProps {
  next: JamaatCandidate | null;
  now: Date;
  today: LocalDate;
  /** True on a Friday with no published Juma timing. */
  jumaMissingToday: boolean;
}

function describeDay(date: LocalDate, today: LocalDate): string {
  if (date === today) {
    return 'Today';
  }
  if (date === addDays(today, 1)) {
    return 'Tomorrow';
  }
  return `${getWeekdayName(date)}, ${formatShortDate(date)}`;
}

function Detail({ label, value }: { label: string; value: string | null }) {
  const { glass } = useTheme();
  return (
    <View style={[styles.detail, { backgroundColor: glass.heroChip }]}>
      <AppText variant="caption" color="heroTextSecondary">
        {label.toUpperCase()}
      </AppText>
      <AppText variant="time" color="heroText" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value ?? '—'}
      </AppText>
    </View>
  );
}

/** The next Jama'at with a live countdown. All timing comes from the domain layer. */
export function NextJamaatCard({ next, now, today, jumaMissingToday }: NextJamaatCardProps) {
  if (!next) {
    return (
      <Card tone="hero" accessible accessibilityLabel="Next Jama'at. No upcoming Jama'at has been published.">
        <AppText variant="caption" color="heroAccent">
          NEXT JAMA&apos;AT
        </AppText>
        <AppText variant="title" color="heroText" style={styles.emptyTitle}>
          Not published yet
        </AppText>
        <AppText variant="subhead" color="heroTextSecondary">
          The committee has not published an upcoming Jama&apos;at time.
        </AppText>
      </Card>
    );
  }

  const countdown = getCountdownParts(next.at, now);
  const jamaat = formatTime12h(next.jamaatTime);
  const day = describeDay(next.date, today);

  return (
    <Card tone="hero">
      <View
        accessible
        accessibilityRole="timer"
        accessibilityLabel={`Next Jama'at: ${next.label}, ${day} at ${jamaat}, in ${describeCountdown(countdown)}.`}>
        <AppText variant="caption" color="heroAccent">
          NEXT JAMA&apos;AT
        </AppText>
        <View style={styles.titleRow}>
          <AppText variant="largeTitle" color="heroText">
            {next.label}
          </AppText>
          <AppText variant="subhead" color="heroTextSecondary">
            {day}
          </AppText>
        </View>
        <AppText variant="countdown" color="heroAccent" numberOfLines={1} adjustsFontSizeToFit>
          {formatCountdown(countdown)}
        </AppText>
      </View>

      <View style={styles.details}>
        <Detail label="Azaan" value={formatTime12h(next.azaanTime)} />
        <Detail label="Jama'at" value={jamaat} />
        {next.kind === 'prayer' ? <Detail label="Qaza" value={formatTime12h(next.qazaTime)} /> : null}
      </View>

      {jumaMissingToday ? (
        <AppText variant="footnote" color="heroTextSecondary" style={styles.note}>
          Today is Friday. The Juma timing has not been published.
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  details: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
  detail: {
    flex: 1,
    gap: 2,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm + 2,
    borderRadius: Radius.sm,
    borderCurve: 'continuous',
  },
  emptyTitle: {
    marginTop: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  note: {
    marginTop: Spacing.md,
  },
});
