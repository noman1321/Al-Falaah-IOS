import {
  REGISTRATION_REFRESH_MS,
  buildDeviceRegistration,
  canReceiveNotifications,
  registrationSignature,
  shouldSendRegistration,
} from '../device-registration';

const TOKEN = 'ExponentPushToken[test-token]';

describe('buildDeviceRegistration', () => {
  it('enables push when notifications are allowed, a token exists and the mode is not Mute', () => {
    expect(
      buildDeviceRegistration({ mode: 'notify_only', permission: 'granted', pushToken: TOKEN, appVersion: '1.0.0' }),
    ).toEqual({
      push_token: TOKEN,
      app_version: '1.0.0',
      notification_permission_status: 'granted',
      push_enabled: true,
    });
  });

  it('treats Azaan Audio like Notify Only', () => {
    expect(
      buildDeviceRegistration({ mode: 'auto_play', permission: 'provisional', pushToken: TOKEN, appVersion: null })
        .push_enabled,
    ).toBe(true);
  });

  it('turns push off and withholds the token in Mute', () => {
    expect(
      buildDeviceRegistration({ mode: 'mute', permission: 'granted', pushToken: TOKEN, appVersion: '1.0.0' }),
    ).toEqual({
      push_token: null,
      app_version: '1.0.0',
      notification_permission_status: 'granted',
      push_enabled: false,
    });
  });

  it.each(['denied', 'undetermined', 'unsupported'] as const)(
    'turns push off when permission is %s',
    (permission) => {
      const registration = buildDeviceRegistration({
        mode: 'notify_only',
        permission,
        pushToken: TOKEN,
        appVersion: '1.0.0',
      });
      expect(registration.push_enabled).toBe(false);
      expect(registration.push_token).toBeNull();
    },
  );

  it('reports an unsupported platform as undetermined', () => {
    expect(
      buildDeviceRegistration({ mode: 'notify_only', permission: 'unsupported', pushToken: null, appVersion: null })
        .notification_permission_status,
    ).toBe('undetermined');
  });

  it('keeps push off when there is no token yet', () => {
    expect(
      buildDeviceRegistration({ mode: 'notify_only', permission: 'granted', pushToken: '  ', appVersion: '1.0.0' })
        .push_enabled,
    ).toBe(false);
  });
});

describe('shouldSendRegistration', () => {
  const enabled = buildDeviceRegistration({
    mode: 'notify_only',
    permission: 'granted',
    pushToken: TOKEN,
    appVersion: '1.0.0',
  });
  const muted = buildDeviceRegistration({ mode: 'mute', permission: 'granted', pushToken: TOKEN, appVersion: '1.0.0' });

  const NOW = Date.UTC(2026, 11, 2, 6, 30);
  const DAY = 24 * 60 * 60 * 1000;
  const yesterday = NOW - DAY;

  it('does not record a device that has never registered and has push off', () => {
    expect(shouldSendRegistration(null, muted, null, NOW)).toBe(false);
  });

  it('registers a device the first time push is on', () => {
    expect(shouldSendRegistration(null, enabled, null, NOW)).toBe(true);
  });

  it('does not resend an unchanged registration', () => {
    expect(shouldSendRegistration(registrationSignature(enabled), enabled, yesterday, NOW)).toBe(false);
  });

  it('tells the backend when a registered device switches to Mute', () => {
    expect(shouldSendRegistration(registrationSignature(enabled), muted, yesterday, NOW)).toBe(true);
  });

  it('resends when the app version changes', () => {
    expect(
      shouldSendRegistration(registrationSignature(enabled), { ...enabled, app_version: '1.1.0' }, yesterday, NOW),
    ).toBe(true);
  });

  it('checks in again after 30 days so the backend keeps the device', () => {
    const signature = registrationSignature(enabled);
    expect(shouldSendRegistration(signature, enabled, NOW - REGISTRATION_REFRESH_MS + 1, NOW)).toBe(false);
    expect(shouldSendRegistration(signature, enabled, NOW - REGISTRATION_REFRESH_MS, NOW)).toBe(true);
  });

  it('checks in when the time of the last registration is unknown or in the future', () => {
    const signature = registrationSignature(enabled);
    expect(shouldSendRegistration(signature, enabled, null, NOW)).toBe(true);
    expect(shouldSendRegistration(signature, enabled, NOW + DAY, NOW)).toBe(true);
  });

  it('does not keep checking in while push is off', () => {
    expect(shouldSendRegistration(registrationSignature(muted), muted, NOW - 90 * DAY, NOW)).toBe(false);
    expect(shouldSendRegistration(registrationSignature(muted), muted, null, NOW)).toBe(false);
  });
});

describe('canReceiveNotifications', () => {
  it('is true only for granted and provisional', () => {
    expect(canReceiveNotifications('granted')).toBe(true);
    expect(canReceiveNotifications('provisional')).toBe(true);
    expect(canReceiveNotifications('denied')).toBe(false);
    expect(canReceiveNotifications('undetermined')).toBe(false);
    expect(canReceiveNotifications('unsupported')).toBe(false);
  });
});
