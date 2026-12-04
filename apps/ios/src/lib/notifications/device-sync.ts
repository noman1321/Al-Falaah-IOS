import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';

import { getSupabaseAuthConfig } from '@/data/auth/auth-config';
import { registerDevice } from '@/data/supabase/device-api';
import {
  buildDeviceRegistration,
  canReceiveNotifications,
  registrationSignature,
  shouldSendRegistration,
  type NotificationPermission,
} from '@/domain/notifications/device-registration';

import { getPushToken } from './local-notifications';

const INSTALLATION_ID_KEY = 'alfalaah.installation-id.v1';
const LAST_SENT_KEY = 'alfalaah.device-registration.v1';
const LAST_SENT_AT_KEY = 'alfalaah.device-registration-sent-at.v1';

/** A random id for this installation. It is not derived from the device or the person. */
async function getInstallationId(): Promise<string> {
  const stored = await AsyncStorage.getItem(INSTALLATION_ID_KEY);
  if (stored && /^[0-9a-f-]{36}$/i.test(stored)) {
    return stored;
  }
  const created = Crypto.randomUUID();
  await AsyncStorage.setItem(INSTALLATION_ID_KEY, created);
  return created;
}

let inFlight: Promise<void> = Promise.resolve();

async function sync(mode: 'notify_only' | 'auto_play' | 'mute', permission: NotificationPermission): Promise<void> {
  // A build with no Supabase project registers nothing, so it receives no
  // pushes from the masjid; the reminders scheduled on the phone itself are
  // not affected.
  const project = getSupabaseAuthConfig();
  if (!project) {
    return;
  }
  const wantsPush = mode !== 'mute' && canReceiveNotifications(permission);
  const registration = buildDeviceRegistration({
    mode,
    permission,
    pushToken: wantsPush ? await getPushToken() : null,
    appVersion: Constants.expoConfig?.version ?? null,
  });

  const lastSent = await AsyncStorage.getItem(LAST_SENT_KEY);
  const lastSentAt = Number(await AsyncStorage.getItem(LAST_SENT_AT_KEY));
  const nowMs = Date.now();
  if (!shouldSendRegistration(lastSent, registration, lastSentAt > 0 ? lastSentAt : null, nowMs)) {
    return;
  }
  await registerDevice(project, await getInstallationId(), registration);
  await AsyncStorage.setItem(LAST_SENT_KEY, registrationSignature(registration));
  await AsyncStorage.setItem(LAST_SENT_AT_KEY, String(nowMs));
}

/**
 * Tells the masjid's database whether this iPhone should receive its pushes.
 * Failures are ignored: the next launch, resume or change tries again.
 */
export function syncDeviceRegistration(
  mode: 'notify_only' | 'auto_play' | 'mute',
  permission: NotificationPermission,
): Promise<void> {
  inFlight = inFlight.then(() => sync(mode, permission)).catch(() => undefined);
  return inFlight;
}
