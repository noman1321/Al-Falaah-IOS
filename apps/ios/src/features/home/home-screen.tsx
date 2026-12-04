import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { SectionHeader } from '@/components/section-header';
import type { ContentSnapshot } from '@/data/models';
import { isNewerVersion, shouldShowUpdateNotice } from '@/domain/app/version';
import { buildDayRows, hasAnyPublishedTime, isJumaMissing } from '@/domain/prayer/day-rows';
import { getNextJamaat } from '@/domain/prayer/next-jamaat';
import { formatLongDate, getLocalDate, resolveTimeZone } from '@/domain/time/zoned';
import { useNotifications } from '@/features/notifications/notifications-context';
import { PrayerTable } from '@/features/prayer/prayer-table';
import { usePreferences } from '@/features/settings/preferences-context';
import { ContentBanners } from '@/features/shared/content-banners';
import { ContentGate } from '@/features/shared/content-gate';
import { useNow } from '@/hooks/use-now';
import { Spacing } from '@/theme/tokens';

import {
  AnnouncementPreviewCard,
  EventsCard,
  RamadanCard,
  UnsupportedVersionCard,
  UpdateNoticeCard,
} from './home-cards';
import { NextJamaatCard } from './next-jamaat-card';

export function HomeScreen() {
  return <ContentGate>{(snapshot) => <HomeContent snapshot={snapshot} />}</ContentGate>;
}

function HomeContent({ snapshot }: { snapshot: ContentSnapshot }) {
  const router = useRouter();
  // One tick per second drives the display. The target itself is recomputed
  // from the published schedule on every tick, on resume and after a refresh.
  const now = useNow(1000);
  const { permission } = useNotifications();
  const { preferences } = usePreferences();

  const { config, days, announcements, events, ramadan } = snapshot;
  const timeZone = resolveTimeZone(config.masjid.timezone);
  const today = getLocalDate(now, timeZone);
  const todaySchedule = days.find((day) => day.date === today) ?? null;
  const next = getNextJamaat(days, now, timeZone);
  const rows = buildDayRows(today, todaySchedule);
  const todayEvents = events.filter((event) => event.date === today);
  const showRamadan = config.ramadanEnabled && ramadan.isEnabled;
  const isUnsupported = isNewerVersion(
    config.appSettings.minimumSupportedAppVersion,
    Constants.expoConfig?.version ?? null,
  );
  const showUpdate = shouldShowUpdateNotice({
    enabled: config.appSettings.updateBanner.enabled,
    title: config.appSettings.updateBanner.title,
    latestAppVersion: config.appSettings.latestAppVersion,
    currentAppVersion: Constants.expoConfig?.version ?? null,
  });

  return (
    <>
      <View style={styles.identity}>
        <AppText variant="title" accessibilityRole="header">
          {config.masjid.name}
        </AppText>
        <AppText variant="subhead" color="textSecondary">
          {formatLongDate(today)}
        </AppText>
        {todaySchedule?.hijri ? (
          <AppText variant="subhead" color="accent" style={styles.hijri}>
            {todaySchedule.hijri.label}
          </AppText>
        ) : null}
      </View>

      <ContentBanners />

      {isUnsupported ? (
        <UnsupportedVersionCard updateUrl={config.appSettings.updateBanner.url} />
      ) : showUpdate ? (
        <UpdateNoticeCard banner={config.appSettings.updateBanner} />
      ) : null}

      <NextJamaatCard
        next={next}
        now={now}
        today={today}
        jumaMissingToday={isJumaMissing(today, todaySchedule)}
      />

      {permission === 'undetermined' && preferences.alertMode !== 'mute' ? (
        <Card style={styles.reminders}>
          <AppText variant="headline">Prayer reminders are not set up</AppText>
          <AppText variant="subhead" color="textSecondary">
            Al-Falaah can remind you before each Azaan and Jama&apos;at. You choose how on the Azaan tab.
          </AppText>
          <AppButton label="Set up reminders" variant="secondary" onPress={() => router.navigate('/azaan')} />
        </Card>
      ) : null}

      <View style={styles.section}>
        <SectionHeader
          title="Today's prayers"
          actionLabel="Timetable"
          actionAccessibilityLabel="Open the full timetable"
          onAction={() => router.navigate('/namaz')}
        />
        <Card padded={false} style={styles.tableCard}>
          {hasAnyPublishedTime(today, todaySchedule) ? (
            <PrayerTable rows={rows} nextKey={next && next.date === today ? next.rowKey : null} />
          ) : (
            <AppText variant="subhead" color="textSecondary" style={styles.tableEmpty}>
              No timings have been published for today.
            </AppText>
          )}
        </Card>
      </View>

      {showRamadan ? (
        <RamadanCard
          ramadan={ramadan}
          now={now}
          timeZone={timeZone}
          onOpenSchedule={() => router.navigate('/more/ramadan')}
        />
      ) : null}

      <View style={styles.section}>
        <SectionHeader title="Today's events" />
        <EventsCard events={todayEvents} />
      </View>

      <View style={styles.section}>
        <SectionHeader
          title="Announcements"
          actionLabel="See all"
          actionAccessibilityLabel="See all announcements"
          onAction={() => router.navigate('/more/announcements')}
        />
        <AnnouncementPreviewCard announcement={announcements[0] ?? null} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  identity: {
    gap: 2,
    paddingHorizontal: Spacing.xs,
  },
  hijri: {
    fontWeight: '600',
  },
  section: {
    gap: Spacing.sm,
  },
  reminders: {
    gap: Spacing.sm,
  },
  tableCard: {
    paddingVertical: Spacing.sm,
  },
  tableEmpty: {
    padding: Spacing.lg,
  },
});
