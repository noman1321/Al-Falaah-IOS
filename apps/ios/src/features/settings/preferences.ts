/**
 * Worshipper preferences. These stay on the device and are never sent to the
 * backend, except that Mute tells the backend to stop push for this device.
 */

export const APPEARANCE_OPTIONS = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof APPEARANCE_OPTIONS)[number];

export const FONT_SCALE_OPTIONS = [0.9, 1, 1.15, 1.3] as const;
export type FontScale = (typeof FONT_SCALE_OPTIONS)[number];

/** The single alert setting. There are no per-reminder switches. */
export const ALERT_MODES = ['notify_only', 'auto_play', 'mute'] as const;
export type AlertMode = (typeof ALERT_MODES)[number];

export interface Preferences {
  appearance: Appearance;
  fontScale: FontScale;
  alertMode: AlertMode;
}

export const DEFAULT_PREFERENCES: Preferences = {
  appearance: 'system',
  fontScale: 1,
  alertMode: 'notify_only',
};

export const APPEARANCE_LABELS: Record<Appearance, string> = {
  system: 'Match iPhone',
  light: 'Light',
  dark: 'Dark',
};

export const FONT_SCALE_LABELS: Record<FontScale, string> = {
  0.9: 'Small',
  1: 'Standard',
  1.15: 'Large',
  1.3: 'Extra large',
};

export const ALERT_MODE_LABELS: Record<AlertMode, string> = {
  notify_only: 'Notify Only',
  auto_play: 'Azaan Audio',
  mute: 'Mute',
};

export const ALERT_MODE_DESCRIPTIONS: Record<AlertMode, string> = {
  notify_only: 'Reminders and announcements arrive as notifications. No Azaan audio.',
  auto_play:
    'Everything in Notify Only, plus the Azaan: the full recording while the app is open, and its first 30 seconds as the notification sound when the app is closed or the iPhone is locked.',
  mute: 'No audio, no reminders and no announcement alerts. Timings stay visible in the app.',
};

function isOneOf<T>(options: readonly T[], value: unknown): value is T {
  return options.includes(value as T);
}

/** Reads stored preferences, replacing anything missing or invalid with the default. */
export function parsePreferences(raw: string | null): Preferences {
  if (!raw) {
    return DEFAULT_PREFERENCES;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return DEFAULT_PREFERENCES;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return DEFAULT_PREFERENCES;
  }
  const record = parsed as Record<string, unknown>;
  return {
    appearance: isOneOf(APPEARANCE_OPTIONS, record.appearance)
      ? record.appearance
      : DEFAULT_PREFERENCES.appearance,
    fontScale: isOneOf(FONT_SCALE_OPTIONS, record.fontScale)
      ? record.fontScale
      : DEFAULT_PREFERENCES.fontScale,
    alertMode: isOneOf(ALERT_MODES, record.alertMode)
      ? record.alertMode
      : DEFAULT_PREFERENCES.alertMode,
  };
}
