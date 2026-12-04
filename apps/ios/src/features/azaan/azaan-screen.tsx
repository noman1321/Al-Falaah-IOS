import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { StateView } from '@/components/state-view';
import { useContent } from '@/data/content-context';
import { getNextAzaan } from '@/domain/notifications/reminder-plan';
import {
  addDays,
  formatShortDate,
  formatTime12h,
  getLocalDate,
  resolveTimeZone,
} from '@/domain/time/zoned';
import { AlertModeSection } from '@/features/notifications/alert-mode-section';
import { ContentBanners } from '@/features/shared/content-banners';
import { useNow } from '@/hooks/use-now';
import { useTheme } from '@/theme/theme-context';
import { Spacing } from '@/theme/tokens';

import { azaanRecordingKind, playAzaan, stopAzaan, useAzaanPlayback } from './azaan-player';

export function AzaanScreen() {
  const { snapshot, status, isRefreshing, refresh } = useContent();

  return (
    <Screen onRefresh={() => void refresh()} refreshing={isRefreshing}>
      <ContentBanners />
      <NextAzaanCard />
      <AlertModeSection />
      <RecordingCard />
      <LimitsCard />
      {!snapshot && status === 'error' ? (
        <AppText variant="footnote" color="textSecondary" style={styles.note}>
          The masjid schedule could not be loaded. Pull down to try again.
        </AppText>
      ) : null}
    </Screen>
  );
}

function NextAzaanCard() {
  const { snapshot, status } = useContent();
  const now = useNow(15_000);

  if (!snapshot) {
    return (
      <Card>
        {status === 'loading' ? (
          <StateView kind="loading" title="Loading the masjid schedule" />
        ) : (
          <StateView kind="empty" icon="offline" title="No schedule on this iPhone yet" />
        )}
      </Card>
    );
  }

  const timeZone = resolveTimeZone(snapshot.config.masjid.timezone);
  const next = getNextAzaan(snapshot.days, now, timeZone);
  if (!next) {
    return (
      <Card style={styles.stack}>
        <AppText variant="caption" color="textSecondary">
          NEXT AZAAN
        </AppText>
        <AppText variant="subhead" color="textSecondary">
          No upcoming Azaan time has been published.
        </AppText>
      </Card>
    );
  }

  const today = getLocalDate(now, timeZone);
  const dayLabel =
    next.date === today ? 'Today' : next.date === addDays(today, 1) ? 'Tomorrow' : formatShortDate(next.date);
  const timeLabel = formatTime12h(next.time) ?? '';

  return (
    <Card
      tone="hero"
      style={styles.stack}
      accessible
      accessibilityLabel={`Next Azaan: ${next.label}, ${dayLabel} at ${timeLabel}`}>
      <AppText variant="caption" color="heroTextSecondary">
        NEXT AZAAN
      </AppText>
      <AppText variant="title" color="heroText">
        {next.label}
      </AppText>
      <AppText variant="headline" color="heroAccent">
        {dayLabel} · {timeLabel}
      </AppText>
    </Card>
  );
}

function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function RecordingCard() {
  const { colors } = useTheme();
  const playback = useAzaanPlayback();

  if (playback.status === 'unavailable') {
    return (
      <Card>
        <StateView
          kind="empty"
          icon="speaker"
          title="Azaan recording not added yet"
          message="The masjid committee has not supplied an Azaan recording for the app. When it is added, you will be able to play it here."
        />
      </Card>
    );
  }

  const isActive = playback.status === 'starting' || playback.status === 'playing';
  const progress =
    playback.status === 'playing'
      ? playback.durationSeconds
        ? `${formatSeconds(playback.positionSeconds)} of ${formatSeconds(playback.durationSeconds)}`
        : formatSeconds(playback.positionSeconds)
      : null;

  return (
    <Card style={styles.stack}>
      <View style={styles.row}>
        <Icon name="speaker" size={20} color={colors.accent} />
        <AppText variant="headline">Azaan recording</AppText>
      </View>
      <AppText variant="subhead" color="textSecondary" accessibilityLiveRegion="polite">
        {playback.status === 'playing'
          ? playback.startedBy === 'auto'
            ? 'Playing because it is Azaan time.'
            : 'Playing.'
          : playback.status === 'starting'
            ? 'Starting…'
            : playback.status === 'error'
              ? azaanRecordingKind === 'hosted'
                ? 'The recording could not be played. Check your connection and try again.'
                : 'The recording could not be played. Please try again.'
              : 'Play the recording to check how it sounds and how loud it is.'}
      </AppText>
      {progress ? (
        <AppText variant="time" color="accent">
          {progress}
        </AppText>
      ) : null}
      {isActive ? (
        <AppButton label="Stop" variant="secondary" onPress={stopAzaan} />
      ) : (
        <AppButton label="Play Azaan" onPress={() => void playAzaan('user')} />
      )}
      <AppText variant="footnote" color="textSecondary">
        It plays once and stops at the end. A call, Siri or another app&apos;s audio stops it.
        {azaanRecordingKind === 'hosted' ? ' Playing it needs an internet connection.' : ''}
      </AppText>
    </Card>
  );
}

const LIMITS = [
  'With Azaan Audio selected, the full Azaan starts by itself only while Al-Falaah is open on screen at Azaan time.',
  'When the app is closed, in the background or the iPhone is locked, iOS does not allow it to start audio. Instead the Azaan notification plays the first 30 seconds of the Azaan as its sound, which is the longest iOS allows. It is not the full Azaan. Tap the notification within 10 minutes and the full Azaan plays.',
  'The notification sound and an automatic start both follow the iPhone silent switch and Focus. An automatic start also stops if you lock the iPhone or leave the app. Pressing Play always makes sound.',
  'Notifications can be delayed or silenced by iOS, so they are a reminder and not a guarantee.',
];

function LimitsCard() {
  return (
    <Card style={styles.stack}>
      <AppText variant="headline">How this works on iPhone</AppText>
      {LIMITS.map((line) => (
        <View key={line} style={styles.bullet}>
          <AppText variant="subhead" color="textSecondary">
            •
          </AppText>
          <AppText variant="subhead" color="textSecondary" style={styles.bulletText}>
            {line}
          </AppText>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  bullet: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  bulletText: {
    flex: 1,
  },
  note: {
    paddingHorizontal: Spacing.lg,
  },
});
