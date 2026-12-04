import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import type { Announcement, IslamicEvent, RamadanInfo, UpdateBanner } from '@/data/models';
import { EVENT_CATEGORY_LABELS } from '@/domain/calendar/day-marks';
import { describeCountdown, formatCountdown, getCountdownParts } from '@/domain/prayer/countdown';
import { getNextRamadanMoment, getRamadanDayForToday } from '@/domain/ramadan/next-moment';
import { formatTime12h } from '@/domain/time/zoned';
import { toSafeExternalUrl } from '@/lib/external-url';
import { openExternalUrl } from '@/lib/open-external-url';
import { useTheme } from '@/theme/theme-context';
import { Spacing } from '@/theme/tokens';

export function UpdateNoticeCard({ banner }: { banner: UpdateBanner }) {
  const url = toSafeExternalUrl(banner.url);

  return (
    <Card style={styles.stack}>
      <AppText variant="headline">{banner.title}</AppText>
      {banner.body ? (
        <AppText variant="subhead" color="textSecondary">
          {banner.body}
        </AppText>
      ) : null}
      {url ? (
        <AppButton
          label="Update"
          onPress={() => void openExternalUrl(url)}
          accessibilityHint="Opens the App Store page for this app"
        />
      ) : null}
    </Card>
  );
}

/** Shown when the installed app is older than the minimum version the committee has set. */
export function UnsupportedVersionCard({ updateUrl }: { updateUrl: string | null }) {
  const url = toSafeExternalUrl(updateUrl);

  return (
    <Card style={styles.stack}>
      <AppText variant="headline">Please update Al-Falaah</AppText>
      <AppText variant="subhead" color="textSecondary">
        This version of the app is no longer supported by the masjid and may not show everything correctly.
        {url ? '' : ' Update it from the App Store.'}
      </AppText>
      {url ? (
        <AppButton
          label="Update"
          onPress={() => void openExternalUrl(url)}
          accessibilityHint="Opens the App Store page for this app"
        />
      ) : null}
    </Card>
  );
}

export interface RamadanCardProps {
  ramadan: RamadanInfo;
  now: Date;
  timeZone: string;
  onOpenSchedule: () => void;
}

/** Rendered only when the committee has switched Ramadan mode on. */
export function RamadanCard({ ramadan, now, timeZone, onOpenSchedule }: RamadanCardProps) {
  const next = getNextRamadanMoment(ramadan.days, now, timeZone);
  const today = getRamadanDayForToday(ramadan.days, now, timeZone);

  return (
    <Card style={styles.stack}>
      <View style={styles.rowBetween}>
        <AppText variant="headline">Ramadan</AppText>
        {today ? (
          <AppText variant="subhead" color="accent" style={styles.bold}>
            Day {today.ramadanDay}
          </AppText>
        ) : null}
      </View>

      {next ? (
        <View
          accessible
          accessibilityRole="timer"
          accessibilityLabel={`${next.label} at ${formatTime12h(next.time)}, in ${describeCountdown(
            getCountdownParts(next.at, now),
          )}.`}>
          <AppText variant="footnote" color="textSecondary">
            {next.label.toUpperCase()} · {formatTime12h(next.time)}
          </AppText>
          <AppText variant="countdown" color="accent" numberOfLines={1} adjustsFontSizeToFit>
            {formatCountdown(getCountdownParts(next.at, now))}
          </AppText>
        </View>
      ) : (
        <AppText variant="subhead" color="textSecondary">
          No upcoming Sehri or Iftar time has been published.
        </AppText>
      )}

      {today ? (
        <View style={styles.pairRow}>
          <View style={styles.pair}>
            <AppText variant="caption" color="textSecondary">
              SEHRI ENDS
            </AppText>
            <AppText variant="time">{formatTime12h(today.sehriEndTime) ?? '—'}</AppText>
          </View>
          <View style={styles.pair}>
            <AppText variant="caption" color="textSecondary">
              IFTAR
            </AppText>
            <AppText variant="time">{formatTime12h(today.iftarTime) ?? '—'}</AppText>
          </View>
        </View>
      ) : (
        <AppText variant="footnote" color="textSecondary">
          Today&apos;s Sehri and Iftar times have not been published.
        </AppText>
      )}

      <AppButton label="Ramadan schedule" variant="secondary" onPress={onOpenSchedule} />
    </Card>
  );
}

export function EventsCard({
  events,
  emptyMessage = 'No events today.',
}: {
  events: IslamicEvent[];
  emptyMessage?: string;
}) {
  if (events.length === 0) {
    return (
      <Card>
        <AppText variant="subhead" color="textSecondary">
          {emptyMessage}
        </AppText>
      </Card>
    );
  }

  return (
    <Card style={styles.stack}>
      {events.map((event) => (
        <EventItem key={event.id} event={event} />
      ))}
    </Card>
  );
}

/** One event: its kind, title, description and the recommended acts, one per line. */
export function EventItem({ event }: { event: IslamicEvent }) {
  const { colors } = useTheme();
  const mark = event.category === 'masjid' ? colors.calendarMasjidMark : colors.calendarIslamicMark;
  const acts = (event.recommendedActs ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <View style={styles.item}>
      <View style={styles.kindRow}>
        <View style={[styles.kindDot, { backgroundColor: mark }]} />
        <AppText variant="caption" color="textSecondary">
          {EVENT_CATEGORY_LABELS[event.category].toUpperCase()}
        </AppText>
      </View>
      <AppText variant="headline">{event.title}</AppText>
      {event.description ? (
        <AppText variant="subhead" color="textSecondary">
          {event.description}
        </AppText>
      ) : null}
      {acts.length > 0 ? (
        <View style={styles.acts}>
          <AppText variant="footnote" style={styles.bold}>
            Recommended
          </AppText>
          {acts.map((act, index) => (
            <View key={index} style={styles.actRow}>
              <View style={styles.actIcon}>
                <Icon name="check" size={13} color={colors.tint} />
              </View>
              <AppText variant="subhead" color="textSecondary" style={styles.actText}>
                {act}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function AnnouncementPreviewCard({ announcement }: { announcement: Announcement | null }) {
  if (!announcement) {
    return (
      <Card>
        <AppText variant="subhead" color="textSecondary">
          No announcements.
        </AppText>
      </Card>
    );
  }

  return (
    <Card style={styles.item}>
      <AppText variant="headline">{announcement.title}</AppText>
      <AppText variant="subhead" color="textSecondary" numberOfLines={3}>
        {announcement.body}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: Spacing.md,
  },
  item: {
    gap: Spacing.xs,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  kindRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
  },
  kindDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  acts: {
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  actRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  actIcon: {
    paddingTop: 3,
  },
  actText: {
    flex: 1,
  },
  pairRow: {
    flexDirection: 'row',
    gap: Spacing.lg,
  },
  pair: {
    flex: 1,
    gap: 2,
  },
  bold: {
    fontWeight: '700',
  },
});
