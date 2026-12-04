/**
 * What this iPhone tells the backend so the committee's announcement and
 * timetable-update pushes can reach it. Nothing here identifies a person: the
 * installation id is random, and no reminder or location data is included.
 */

export type NotificationPermission = 'granted' | 'provisional' | 'denied' | 'undetermined' | 'unsupported';

export interface DeviceRegistration {
  push_token: string | null;
  app_version: string | null;
  notification_permission_status: 'granted' | 'provisional' | 'denied' | 'undetermined';
  push_enabled: boolean;
}

export interface DeviceRegistrationInput {
  mode: 'notify_only' | 'auto_play' | 'mute';
  permission: NotificationPermission;
  pushToken: string | null;
  appVersion: string | null;
}

export function canReceiveNotifications(permission: NotificationPermission): boolean {
  return permission === 'granted' || permission === 'provisional';
}

/**
 * Push is on only when the user has not chosen Mute, iOS allows notifications
 * and a push token exists. A token is never sent while push is off.
 */
export function buildDeviceRegistration(input: DeviceRegistrationInput): DeviceRegistration {
  const token = input.pushToken?.trim() || null;
  const enabled = input.mode !== 'mute' && canReceiveNotifications(input.permission) && token !== null;
  return {
    push_token: enabled ? token : null,
    app_version: input.appVersion?.trim() || null,
    notification_permission_status: input.permission === 'unsupported' ? 'undetermined' : input.permission,
    push_enabled: enabled,
  };
}

export function registrationSignature(registration: DeviceRegistration): string {
  return [
    registration.push_enabled ? '1' : '0',
    registration.push_token ?? '',
    registration.app_version ?? '',
    registration.notification_permission_status,
  ].join('|');
}

/**
 * The backend deletes a device it has not heard from for a long time, so an
 * installation with push on checks in again this often.
 */
export const REGISTRATION_REFRESH_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Whether the backend needs to hear about this state. A device that has never
 * registered and has push off is not sent at all, so people who never allow
 * notifications are never recorded.
 *
 * `lastSentAtMs` is when the last registration was sent, or null if unknown.
 */
export function shouldSendRegistration(
  lastSentSignature: string | null,
  next: DeviceRegistration,
  lastSentAtMs: number | null,
  nowMs: number,
): boolean {
  if (lastSentSignature === null) {
    return next.push_enabled;
  }
  if (lastSentSignature !== registrationSignature(next)) {
    return true;
  }
  if (!next.push_enabled) {
    return false;
  }
  // A time in the future means the iPhone's clock was changed; check in again.
  return lastSentAtMs === null || lastSentAtMs > nowMs || nowMs - lastSentAtMs >= REGISTRATION_REFRESH_MS;
}
