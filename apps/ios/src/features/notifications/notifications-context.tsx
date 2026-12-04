import { useRouter } from 'expo-router';
import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useContent } from '@/data/content-context';
import {
  canReceiveNotifications,
  type NotificationPermission,
} from '@/domain/notifications/device-registration';
import {
  describeCoverage,
  getNextAzaan,
  planReminders,
  type ReminderCoverage,
} from '@/domain/notifications/reminder-plan';
import { resolveTimeZone } from '@/domain/time/zoned';
import { azaanRecordingKind, playAzaan } from '@/features/azaan/azaan-player';
import { usePreferences } from '@/features/settings/preferences-context';
import { syncDeviceRegistration } from '@/lib/notifications/device-sync';
import {
  getNotificationPermission,
  notificationsSupported,
  onNotificationOpened,
  onNotificationReceived,
  requestNotificationPermission,
  showNotificationsWhileAppIsOpen,
  syncReminders,
  type NotificationPayload,
} from '@/lib/notifications/local-notifications';

/** An Azaan is started automatically only this close to its published time. */
const AUTO_PLAY_WINDOW_MS = 90_000;
/** Tapping an Azaan notification starts the audio only this soon after the Azaan time. */
const TAP_PLAY_WINDOW_MS = 10 * 60_000;

interface NotificationsContextValue {
  /** Null until iOS has been asked for the current setting. */
  permission: NotificationPermission | null;
  /** What is currently scheduled on this iPhone, or null when not known yet. */
  coverage: ReminderCoverage | null;
  /** True when iOS refused to schedule the reminders. */
  schedulingFailed: boolean;
  /** Shows the iOS prompt. Call only from a button the user pressed. */
  requestPermission: () => Promise<NotificationPermission>;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

/** The Azaan instant most recently started automatically, so it never starts twice. */
let lastAutoPlayedAzaanAt: number | null = null;

function autoPlayOnce(azaanAt: number): void {
  if (lastAutoPlayedAzaanAt === azaanAt) {
    return;
  }
  lastAutoPlayedAzaanAt = azaanAt;
  void playAzaan('auto');
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { snapshot, origin, refresh } = useContent();
  const { preferences, isLoaded } = usePreferences();
  const mode = preferences.alertMode;

  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  const [coverage, setCoverage] = useState<ReminderCoverage | null>(null);
  const [schedulingFailed, setSchedulingFailed] = useState(false);
  /** Bumped on resume and after an Azaan time passes, to re-run the effects below. */
  const [tick, setTick] = useState(0);

  // Sample data is for development only and must never produce a reminder or audio.
  const days = snapshot && origin !== 'sample' ? snapshot.days : null;
  const timeZone = resolveTimeZone(snapshot?.config.masjid.timezone);
  // With no recording in the app there is nothing to play, so Azaan Audio behaves as Notify Only.
  const reminderMode = mode === 'auto_play' && azaanRecordingKind === null ? 'notify_only' : mode;

  // Latest values for the notification listeners, which are registered once.
  const latest = useRef({ mode, reminderMode, refresh, router });
  useEffect(() => {
    latest.current = { mode, reminderMode, refresh, router };
  });

  // The permission can change in iOS Settings while the app is in the background.
  useEffect(() => {
    let cancelled = false;
    const read = () => {
      void getNotificationPermission().then((next) => {
        if (!cancelled) {
          setPermission(next);
        }
      });
    };
    // With the app open in Azaan Audio, the full recording starts at Azaan
    // time, so the Azaan reminder is shown without its sound playing over it.
    showNotificationsWhileAppIsOpen(
      (payload) => !(payload.kind === 'azaan' && latest.current.reminderMode === 'auto_play'),
    );
    read();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        read();
        setTick((value) => value + 1);
      }
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  // Reconcile reminders on launch, resume, new content, mode change and permission change.
  useEffect(() => {
    if (!isLoaded || permission === null) {
      return;
    }
    let cancelled = false;
    const wanted = mode !== 'mute' && canReceiveNotifications(permission);

    void syncDeviceRegistration(mode, permission);

    if (!notificationsSupported) {
      return;
    }
    if (wanted && days === null) {
      // Nothing loaded yet: leave whatever is already scheduled in place.
      return;
    }
    const plan = wanted && days ? planReminders({ days, now: new Date(), mode: reminderMode, timeZone }) : [];
    syncReminders(plan)
      .then(() => {
        if (!cancelled) {
          setCoverage(describeCoverage(plan));
          setSchedulingFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSchedulingFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isLoaded, permission, mode, reminderMode, days, timeZone, tick]);

  // Azaan Audio while the app is open: start the recording when the published
  // Azaan time arrives. iOS suspends this timer in the background, so it is
  // re-armed on resume and only fires close to the real time.
  useEffect(() => {
    if (!isLoaded || mode !== 'auto_play' || !days) {
      return;
    }
    const next = getNextAzaan(days, new Date(), timeZone);
    if (!next) {
      return;
    }
    const azaanAt = next.at.getTime();
    const timer = setTimeout(() => {
      const late = Date.now() - azaanAt;
      if (AppState.currentState === 'active' && late >= 0 && late <= AUTO_PLAY_WINDOW_MS) {
        autoPlayOnce(azaanAt);
      }
      setTick((value) => value + 1);
    }, Math.max(0, azaanAt - Date.now()));
    return () => clearTimeout(timer);
  }, [isLoaded, mode, days, timeZone, tick]);

  useEffect(() => {
    const open = (payload: NotificationPayload) => {
      const current = latest.current;
      if (payload.screen === 'azaan') {
        current.router.navigate('/azaan');
        const late = payload.azaanAt === null ? null : Date.now() - payload.azaanAt;
        if (
          current.mode === 'auto_play' &&
          payload.azaanAt !== null &&
          late !== null &&
          late >= 0 &&
          late <= TAP_PLAY_WINDOW_MS
        ) {
          autoPlayOnce(payload.azaanAt);
        }
      } else if (payload.screen === 'announcements') {
        void current.refresh();
        current.router.navigate('/more/announcements');
      } else if (payload.screen === 'namaz') {
        if (payload.kind === null) {
          void current.refresh();
        }
        current.router.navigate('/namaz');
      }
    };
    const received = (payload: NotificationPayload) => {
      // A push from the masjid means something was published: fetch it now.
      if (payload.kind === null) {
        void latest.current.refresh();
      }
    };
    const stopOpened = onNotificationOpened(open);
    const stopReceived = onNotificationReceived(received);
    return () => {
      stopOpened();
      stopReceived();
    };
  }, []);

  const requestPermission = async (): Promise<NotificationPermission> => {
    const next = await requestNotificationPermission();
    setPermission(next);
    return next;
  };

  return (
    <NotificationsContext value={{ permission, coverage, schedulingFailed, requestPermission }}>
      {children}
    </NotificationsContext>
  );
}

export function useNotifications(): NotificationsContextValue {
  const value = use(NotificationsContext);
  if (!value) {
    throw new Error('useNotifications must be used inside NotificationsProvider');
  }
  return value;
}
