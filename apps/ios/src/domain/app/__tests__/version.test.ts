import { isNewerVersion, shouldShowUpdateNotice } from '../version';

describe('isNewerVersion', () => {
  it('compares dotted versions numerically', () => {
    expect(isNewerVersion('1.0.1', '1.0.0')).toBe(true);
    expect(isNewerVersion('1.10.0', '1.9.3')).toBe(true);
    expect(isNewerVersion('2.0', '1.9.9')).toBe(true);
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0.0', '1.0.1')).toBe(false);
  });

  it('never treats missing or malformed versions as newer', () => {
    expect(isNewerVersion(null, '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0.1', null)).toBe(false);
    expect(isNewerVersion('latest', '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0.1-beta', '1.0.0')).toBe(false);
  });
});

describe('shouldShowUpdateNotice', () => {
  const base = { enabled: true, title: 'Update available', latestAppVersion: '1.1.0', currentAppVersion: '1.0.0' };

  it('shows when enabled and a newer version exists', () => {
    expect(shouldShowUpdateNotice(base)).toBe(true);
  });

  it('hides when disabled or without a title', () => {
    expect(shouldShowUpdateNotice({ ...base, enabled: false })).toBe(false);
    expect(shouldShowUpdateNotice({ ...base, title: '  ' })).toBe(false);
    expect(shouldShowUpdateNotice({ ...base, title: null })).toBe(false);
  });

  it('hides once the installed app is up to date', () => {
    expect(shouldShowUpdateNotice({ ...base, currentAppVersion: '1.1.0' })).toBe(false);
    expect(shouldShowUpdateNotice({ ...base, currentAppVersion: '1.2.0' })).toBe(false);
  });

  it('shows an enabled notice when no latest version is set', () => {
    expect(shouldShowUpdateNotice({ ...base, latestAppVersion: null })).toBe(true);
  });
});
