import { STALE_AFTER_MS, describeAge, getFreshness } from '../freshness';

const now = new Date('2026-12-03T08:00:00Z');

function ago(ms: number): Date {
  return new Date(now.getTime() - ms);
}

describe('getFreshness', () => {
  it('reports never-synced when nothing was ever fetched', () => {
    expect(getFreshness(null, now)).toBe('never-synced');
  });

  it('reports fresh up to the threshold and stale after it', () => {
    expect(getFreshness(ago(60_000), now)).toBe('fresh');
    expect(getFreshness(ago(STALE_AFTER_MS), now)).toBe('fresh');
    expect(getFreshness(ago(STALE_AFTER_MS + 1), now)).toBe('stale');
  });

  it('accepts a custom threshold', () => {
    expect(getFreshness(ago(2000), now, 1000)).toBe('stale');
  });
});

describe('describeAge', () => {
  it('describes how long ago the last sync was', () => {
    expect(describeAge(ago(5_000), now)).toBe('just now');
    expect(describeAge(ago(5 * 60_000), now)).toBe('5 min ago');
    expect(describeAge(ago(3 * 3_600_000), now)).toBe('3 hr ago');
    expect(describeAge(ago(24 * 3_600_000), now)).toBe('1 day ago');
    expect(describeAge(ago(49 * 3_600_000), now)).toBe('2 days ago');
  });

  it('does not go negative if the device clock moved backwards', () => {
    expect(describeAge(new Date(now.getTime() + 60_000), now)).toBe('just now');
  });
});
