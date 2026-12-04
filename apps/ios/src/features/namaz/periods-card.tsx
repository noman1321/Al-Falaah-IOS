import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { PERIOD_MEANINGS } from '@/domain/prayer/glossary';
import { PERIOD_LABELS, PERIOD_NAMES, type PrayerPeriod } from '@/domain/prayer/types';
import { formatTime12h } from '@/domain/time/zoned';
import { useTheme } from '@/theme/theme-context';
import { Spacing } from '@/theme/tokens';

function formatRange(period: PrayerPeriod): string {
  const start = formatTime12h(period.startTime) ?? '—';
  const end = formatTime12h(period.endTime);
  return end ? `${start} – ${end}` : start;
}

/**
 * Tulu, Zawaal, Gurub, Ishraq and Tahajjud with the times the committee
 * published. Each shows the committee's own description when there is one,
 * and otherwise the short meaning of the term.
 */
export function PeriodsCard({ periods }: { periods: PrayerPeriod[] }) {
  const { colors } = useTheme();
  const ordered = PERIOD_NAMES.flatMap((name) => {
    const period = periods.find((entry) => entry.period === name);
    return period ? [{ ...period, note: period.description?.trim() || PERIOD_MEANINGS[name] }] : [];
  });

  if (ordered.length === 0) {
    return (
      <Card>
        <AppText variant="subhead" color="textSecondary">
          No prayer periods have been published for this date.
        </AppText>
      </Card>
    );
  }

  return (
    <Card padded={false}>
      {ordered.map((period, index) => (
        <View
          key={period.period}
          accessible
          accessibilityLabel={[
            PERIOD_LABELS[period.period],
            formatTime12h(period.endTime)
              ? `from ${formatTime12h(period.startTime)} to ${formatTime12h(period.endTime)}`
              : `at ${formatTime12h(period.startTime)}`,
            period.note,
          ].join(', ')}
          style={[
            styles.row,
            index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
          ]}>
          <View style={styles.line}>
            <AppText variant="headline" style={styles.name}>
              {PERIOD_LABELS[period.period]}
            </AppText>
            <AppText variant="subhead" style={styles.time}>
              {formatRange(period)}
            </AppText>
          </View>
          <AppText variant="footnote" color="textSecondary">
            {period.note}
          </AppText>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: 2,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  name: {
    flexShrink: 1,
  },
  time: {
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
});
