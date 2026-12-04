import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { ListGroup, ListRow } from '@/components/list';
import { StatusBanner } from '@/components/status-banner';
import { useContent } from '@/data/content-context';
import { canReceiveNotifications } from '@/domain/notifications/device-registration';
import { formatInstant } from '@/domain/time/zoned';
import { useAzaanPlayback } from '@/features/azaan/azaan-player';
import { usePreferences } from '@/features/settings/preferences-context';
import {
  ALERT_MODES,
  ALERT_MODE_DESCRIPTIONS,
  ALERT_MODE_LABELS,
  type AlertMode,
} from '@/features/settings/preferences';
import { confirmAction } from '@/lib/confirm';
import { customSoundsAvailable, notificationsSupported } from '@/lib/notifications/local-notifications';
import { Spacing } from '@/theme/tokens';

import { useNotifications } from './notifications-context';

/**
 * The single alert setting, with the notification permission state beneath
 * it. Used on the Azaan tab and in Settings; both read and write the same
 * stored value.
 */
export function AlertModeSection() {
  const { preferences, setPreference } = usePreferences();
  const { permission, coverage, schedulingFailed, requestPermission } = useNotifications();
  const { origin } = useContent();
  const playback = useAzaanPlayback();
  const [asking, setAsking] = useState(false);
  const mode = preferences.alertMode;

  const choose = async (next: AlertMode) => {
    if (next === mode) {
      return;
    }
    if (next === 'auto_play') {
      const accepted = await confirmAction({
        title: 'Azaan Audio on iPhone',
        message:
          'The full Azaan plays by itself only while Al-Falaah is open on screen at Azaan time. ' +
          'iOS does not let an app that is closed or in the background start audio on its own, ' +
          'so at other times the Azaan notification plays the first 30 seconds of the Azaan as its sound. ' +
          'Tap it to open the app and hear the full Azaan.',
        confirmLabel: 'Turn On',
      });
      if (!accepted) {
        return;
      }
    }
    setPreference('alertMode', next);
  };

  const allow = async () => {
    setAsking(true);
    try {
      await requestPermission();
    } finally {
      setAsking(false);
    }
  };

  return (
    <View style={styles.section}>
      <ListGroup title="Alerts">
        {ALERT_MODES.map((option) => (
          <ListRow
            key={option}
            title={ALERT_MODE_LABELS[option]}
            subtitle={ALERT_MODE_DESCRIPTIONS[option]}
            accessory={option === mode ? 'selected' : 'none'}
            onPress={() => void choose(option)}
          />
        ))}
      </ListGroup>

      {mode === 'auto_play' && playback.status === 'unavailable' ? (
        <StatusBanner
          tone="warning"
          icon="warning"
          title="No Azaan recording yet"
          message="The masjid has not added an Azaan recording to the app, so for now this mode works like Notify Only."
        />
      ) : null}

      {mode === 'auto_play' && playback.status !== 'unavailable' && notificationsSupported && !customSoundsAvailable ? (
        <StatusBanner
          tone="info"
          icon="info"
          title="Azaan sound needs the installed app"
          message="You are using Expo Go, where a notification can only play the iPhone's default sound. The 30-second Azaan sound works once Al-Falaah is installed as its own app."
        />
      ) : null}

      {mode === 'mute' ? (
        <AppText variant="footnote" color="textSecondary" style={styles.note}>
          Mute is on. No reminders are scheduled on this iPhone and the masjid will not send it announcements.
        </AppText>
      ) : permission === 'unsupported' ? (
        <StatusBanner
          tone="info"
          icon="info"
          title="Notifications need the iPhone app"
          message="This preview cannot schedule reminders."
        />
      ) : permission === 'undetermined' ? (
        <Card style={styles.card}>
          <AppText variant="headline">Allow notifications</AppText>
          <AppText variant="subhead" color="textSecondary">
            Al-Falaah can remind you 5 minutes before each Azaan and Jama&apos;at, at Azaan time, before Tulu,
            Zawaal and Gurub, and when the masjid posts an announcement. iOS will ask for your permission next.
          </AppText>
          <AppButton label="Continue" onPress={() => void allow()} loading={asking} />
        </Card>
      ) : permission === 'denied' ? (
        <Card style={styles.card}>
          <AppText variant="headline">Notifications are off</AppText>
          <AppText variant="subhead" color="textSecondary">
            Notifications for Al-Falaah are turned off in iPhone Settings, so no reminders or announcements can
            arrive. Timings are still shown in the app.
          </AppText>
          <AppButton
            label="Open iPhone Settings"
            variant="secondary"
            onPress={() => void Linking.openSettings().catch(() => undefined)}
          />
        </Card>
      ) : permission !== null && canReceiveNotifications(permission) ? (
        <View style={styles.section}>
          {schedulingFailed ? (
            <StatusBanner
              tone="warning"
              icon="warning"
              title="Reminders could not be set"
              message="iOS did not accept the reminders. Close and reopen the app to try again."
            />
          ) : null}
          <AppText variant="footnote" color="textSecondary" style={styles.note}>
            {describeReminders(origin === 'sample', coverage?.count ?? null, coverage?.until ?? null)}
          </AppText>
          <AppText variant="footnote" color="textSecondary" style={styles.note}>
            iOS may delay, group or silence notifications, for example in a Focus or Low Power Mode.
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

function describeReminders(isSample: boolean, count: number | null, until: Date | null): string {
  if (isSample) {
    return 'Sample data never creates reminders. Reminders start once the masjid publishes its timings.';
  }
  if (count === null) {
    return 'Checking the reminders on this iPhone.';
  }
  const untilText = until ? formatInstant(until) : null;
  if (count === 0 || !untilText) {
    return 'No reminders are scheduled because the masjid has not published upcoming timings.';
  }
  return `Reminders are set on this iPhone up to ${untilText}. iPhone holds only a few days of reminders, so open the app every few days to set the next ones.`;
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.md,
  },
  card: {
    gap: Spacing.md,
  },
  note: {
    paddingHorizontal: Spacing.lg,
  },
});
