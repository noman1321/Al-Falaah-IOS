/**
 * The only file that talks to iOS notifications. Everything that decides what
 * to schedule lives in `domain/notifications` and is tested there.
 */

import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { NotificationPermission } from '@/domain/notifications/device-registration';
import { diffReminders, type PendingReminder, type PlannedReminder } from '@/domain/notifications/reminder-plan';

/** Notifications are an iPhone feature; the browser preview has none. */
export const notificationsSupported = Platform.OS === 'ios';

function toPermission(status: Notifications.NotificationPermissionsStatus): NotificationPermission {
  const ios = status.ios?.status;
  if (
    ios === Notifications.IosAuthorizationStatus.PROVISIONAL ||
    ios === Notifications.IosAuthorizationStatus.EPHEMERAL
  ) {
    return 'provisional';
  }
  if (status.granted || ios === Notifications.IosAuthorizationStatus.AUTHORIZED) {
    return 'granted';
  }
  if (ios === Notifications.IosAuthorizationStatus.DENIED || !status.canAskAgain) {
    return 'denied';
  }
  return 'undetermined';
}

export async function getNotificationPermission(): Promise<NotificationPermission> {
  if (!notificationsSupported) {
    return 'unsupported';
  }
  try {
    return toPermission(await Notifications.getPermissionsAsync());
  } catch {
    return 'undetermined';
  }
}

/** Shows the iOS permission prompt. Call only after explaining why, and only from a user action. */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!notificationsSupported) {
    return 'unsupported';
  }
  try {
    return toPermission(
      await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowSound: true, allowBadge: false },
      }),
    );
  } catch {
    return getNotificationPermission();
  }
}

/**
 * The notification sound that is the opening of the Azaan. The file is copied
 * into the installed app by the `sounds` entry of the expo-notifications
 * plugin in app.json, and iOS is given only its file name.
 */
const AZAAN_CLIP_FILE = 'azaan-clip.wav';

/** Expo Go cannot carry this app's sound files, so reminders there use the default sound. */
export const customSoundsAvailable =
  notificationsSupported && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

/**
 * A reminder that arrives while the app is open is still shown as a banner.
 * `playsSound` may return false to show it silently, which is used when the
 * app is about to play the Azaan recording itself.
 */
export function showNotificationsWhileAppIsOpen(
  playsSound: (payload: NotificationPayload) => boolean = () => true,
): void {
  if (!notificationsSupported) {
    return;
  }
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: playsSound(toPayload(notification.request.content.data)),
      shouldSetBadge: false,
    }),
  });
}

function readSignature(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }
  const signature = (data as Record<string, unknown>).signature;
  return typeof signature === 'string' ? signature : null;
}

async function applyReminders(planned: readonly PlannedReminder[]): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const pending: PendingReminder[] = scheduled.map((request) => ({
    id: request.identifier,
    signature: readSignature(request.content.data),
  }));
  const { cancel, schedule } = diffReminders(pending, planned);

  for (const id of cancel) {
    await Notifications.cancelScheduledNotificationAsync(id);
  }
  const now = Date.now();
  for (const reminder of schedule) {
    if (reminder.fireAt.getTime() <= now) {
      continue;
    }
    await Notifications.scheduleNotificationAsync({
      identifier: reminder.id,
      content: {
        title: reminder.title,
        body: reminder.body,
        // Asking Expo Go for a sound file it does not carry logs an error on every reminder.
        sound: reminder.sound === 'azaan-clip' && customSoundsAvailable ? AZAAN_CLIP_FILE : 'default',
        data: { ...reminder.data, signature: reminder.signature },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.fireAt },
    });
  }
}

let queue: Promise<void> = Promise.resolve();

/**
 * Makes the reminders pending on the iPhone match `planned`: cancels what is
 * no longer wanted and schedules what is missing. Calls run one after another
 * so two triggers close together cannot interleave.
 */
export function syncReminders(planned: readonly PlannedReminder[]): Promise<void> {
  if (!notificationsSupported) {
    return Promise.resolve();
  }
  const run = queue.then(() => applyReminders(planned));
  queue = run.catch(() => undefined);
  return run;
}

function readProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  const fromConfig = extra?.eas?.projectId;
  const fromEas = Constants.easConfig?.projectId;
  const value = typeof fromConfig === 'string' && fromConfig ? fromConfig : fromEas;
  return typeof value === 'string' && value ? value : null;
}

/**
 * The Expo push token for announcements, or null when it cannot be obtained:
 * no EAS project is configured yet, the build has no push entitlement, or the
 * device is offline. Local reminders do not need it.
 */
export async function getPushToken(): Promise<string | null> {
  if (!notificationsSupported) {
    return null;
  }
  const projectId = readProjectId();
  if (!projectId) {
    return null;
  }
  try {
    const token = await Notifications.getExpoPushTokenAsync({ projectId });
    return token.data || null;
  } catch {
    return null;
  }
}

export interface NotificationPayload {
  /** `namaz`, `azaan` or `announcements`. */
  screen: string | null;
  /** Set for reminders scheduled by this app; null for pushes from the masjid. */
  kind: string | null;
  /** The Azaan instant in epoch milliseconds, for Azaan reminders. */
  azaanAt: number | null;
}

function toPayload(data: unknown): NotificationPayload {
  const record = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  return {
    screen: typeof record.screen === 'string' ? record.screen : null,
    kind: typeof record.kind === 'string' ? record.kind : null,
    azaanAt: typeof record.azaanAt === 'number' && Number.isFinite(record.azaanAt) ? record.azaanAt : null,
  };
}

/** Called when a notification arrives while the app is open. */
export function onNotificationReceived(listener: (payload: NotificationPayload) => void): () => void {
  if (!notificationsSupported) {
    return () => undefined;
  }
  const subscription = Notifications.addNotificationReceivedListener((notification) => {
    listener(toPayload(notification.request.content.data));
  });
  return () => subscription.remove();
}

/** Called when the user taps a notification, including the tap that launched the app. */
export function onNotificationOpened(listener: (payload: NotificationPayload) => void): () => void {
  if (!notificationsSupported) {
    return () => undefined;
  }
  try {
    const launch = Notifications.getLastNotificationResponse();
    if (launch) {
      Notifications.clearLastNotificationResponse();
      listener(toPayload(launch.notification.request.content.data));
    }
  } catch {
    // No launch notification to handle.
  }
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    listener(toPayload(response.notification.request.content.data));
  });
  return () => subscription.remove();
}
