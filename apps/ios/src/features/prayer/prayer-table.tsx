import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import type { DayRow } from '@/domain/prayer/day-rows';
import { formatTime12h, type LocalTime } from '@/domain/time/zoned';
import { useTheme } from '@/theme/theme-context';
import { Spacing } from '@/theme/tokens';

export interface PrayerTableProps {
  rows: DayRow[];
  /** Key of the row that is the next Jama'at, if it is in this table. */
  nextKey?: string | null;
}

function spoken(label: string, time: LocalTime | null): string {
  const formatted = formatTime12h(time);
  return formatted ? `${label} ${formatted}` : `${label} not published`;
}

function TimeCell({ time, emphasized }: { time: LocalTime | null; emphasized: boolean }) {
  return (
    <AppText
      variant="subhead"
      color={time ? 'text' : 'textSecondary'}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.7}
      style={[styles.cell, styles.time, emphasized && styles.emphasized]}>
      {formatTime12h(time) ?? '—'}
    </AppText>
  );
}

/** Azaan, Jama'at and Qaza times for each prayer of one day. */
export function PrayerTable({ rows, nextKey = null }: PrayerTableProps) {
  const { colors, glass } = useTheme();

  return (
    <View>
      <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.name} />
        {['Azaan', "Jama'at", 'Qaza'].map((heading) => (
          <AppText key={heading} variant="caption" color="textSecondary" style={styles.cell}>
            {heading.toUpperCase()}
          </AppText>
        ))}
      </View>

      {rows.map((row) => {
        if (row.kind === 'juma-missing') {
          return (
            <View
              key={row.key}
              style={[styles.row, styles.bodyRow, { borderTopColor: colors.border }]}
              accessible
              accessibilityLabel="Juma. Timing not published.">
              <AppText variant="headline" style={styles.name}>
                {row.label}
              </AppText>
              <AppText variant="subhead" color="textSecondary" style={styles.missing}>
                Timing not published
              </AppText>
            </View>
          );
        }

        const isNext = row.key === nextKey;
        const label = [
          isNext ? `${row.label}, next Jama'at` : row.label,
          spoken('Azaan', row.azaanTime),
          spoken("Jama'at", row.jamaatTime),
          row.kind === 'prayer' ? spoken('Qaza', row.qazaTime) : null,
        ]
          .filter(Boolean)
          .join('. ');

        return (
          <View
            key={row.key}
            accessible
            accessibilityLabel={label}
            style={[
              styles.row,
              styles.bodyRow,
              { borderTopColor: colors.border },
              isNext && { backgroundColor: glass.highlight },
            ]}>
            <View style={styles.name}>
              <AppText variant="headline" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {row.label}
              </AppText>
              {isNext ? (
                <AppText variant="caption" color="accent">
                  NEXT
                </AppText>
              ) : null}
            </View>
            <TimeCell time={row.azaanTime} emphasized={false} />
            <TimeCell time={row.jamaatTime} emphasized />
            <TimeCell time={row.qazaTime} emphasized={false} />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  bodyRow: {
    minHeight: 48,
    paddingVertical: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  name: {
    flex: 1.15,
  },
  cell: {
    flex: 1,
    textAlign: 'right',
  },
  time: {
    fontVariant: ['tabular-nums'],
  },
  emphasized: {
    fontWeight: '700',
  },
  missing: {
    flex: 3,
    textAlign: 'right',
  },
});
