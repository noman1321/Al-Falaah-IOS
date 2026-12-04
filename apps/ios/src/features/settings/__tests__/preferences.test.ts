import { DEFAULT_PREFERENCES, parsePreferences } from '../preferences';

describe('parsePreferences', () => {
  it('returns defaults when nothing is stored', () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });

  it('returns defaults for corrupt storage', () => {
    expect(parsePreferences('{not json')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('"text"')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('null')).toEqual(DEFAULT_PREFERENCES);
  });

  it('reads valid stored values', () => {
    const stored = JSON.stringify({ appearance: 'dark', fontScale: 1.3, alertMode: 'mute' });
    expect(parsePreferences(stored)).toEqual({
      appearance: 'dark',
      fontScale: 1.3,
      alertMode: 'mute',
    });
  });

  it('replaces only the invalid fields', () => {
    const stored = JSON.stringify({ appearance: 'sepia', fontScale: 5, alertMode: 'auto_play' });
    expect(parsePreferences(stored)).toEqual({
      appearance: 'system',
      fontScale: 1,
      alertMode: 'auto_play',
    });
  });

  it('defaults to Notify Only, with one alert mode and no per-reminder switches', () => {
    expect(DEFAULT_PREFERENCES.alertMode).toBe('notify_only');
    expect(Object.keys(DEFAULT_PREFERENCES).sort()).toEqual(['alertMode', 'appearance', 'fontScale']);
  });
});
