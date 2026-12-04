import type { DaySchedule } from '@/domain/prayer/types';
import { addDays } from '@/domain/time/zoned';

import type { ContentSnapshot } from '../models';
import { canReuseSnapshot, carrySnapshotForward, MIN_DAYS_AHEAD, SNAPSHOT_DAYS } from '../snapshot-reuse';

const START = '2026-11-30';

function day(date: string): DaySchedule {
  return { date, prayers: [], juma: [], periods: [], hijri: null };
}

/** A snapshot as a full download on `from` would produce it. */
function snapshot(from: string = START, contentVersion: string | null = '7-abcdef12'): ContentSnapshot {
  return {
    config: {
      masjid: {
        id: 'm1',
        name: 'Test Masjid',
        timezone: 'Asia/Kolkata',
        address: null,
        latitude: null,
        longitude: null,
        historyText: null,
        phone: null,
        email: null,
        websiteUrl: null,
        youtubeUrl: null,
        instagramUrl: null,
        logoUrl: null,
      },
      appSettings: {
        minimumSupportedAppVersion: null,
        latestAppVersion: null,
        updateBanner: { enabled: false, title: null, body: null, url: null },
        developerContact: null,
      },
      ramadanEnabled: false,
      contentVersion,
    },
    days: Array.from({ length: SNAPSHOT_DAYS }, (_, index) => day(addDays(from, index))),
    announcements: [],
    events: [
      { id: 'e1', title: 'Earlier', category: 'masjid', description: null, recommendedActs: null, date: from },
      {
        id: 'e2',
        title: 'Later',
        category: 'islamic',
        description: null,
        recommendedActs: null,
        date: addDays(from, 5),
      },
    ],
    ramadan: { isEnabled: false, ramadanYear: null, days: [] },
    fetchedAt: '2026-11-30T01:00:00.000Z',
  };
}

describe('canReuseSnapshot', () => {
  it('keeps the saved content on the day it was downloaded', () => {
    expect(canReuseSnapshot(snapshot(), START)).toBe(true);
  });

  it('keeps it while it still reaches a week ahead', () => {
    const lastGoodDay = addDays(START, SNAPSHOT_DAYS - MIN_DAYS_AHEAD);
    expect(canReuseSnapshot(snapshot(), lastGoodDay)).toBe(true);
  });

  it('asks for a download once less than a week ahead is left', () => {
    const firstBadDay = addDays(START, SNAPSHOT_DAYS - MIN_DAYS_AHEAD + 1);
    expect(canReuseSnapshot(snapshot(), firstBadDay)).toBe(false);
    expect(canReuseSnapshot(snapshot(), addDays(START, 30))).toBe(false);
  });

  it('asks for a download when today is before the saved days', () => {
    expect(canReuseSnapshot(snapshot(), addDays(START, -1))).toBe(false);
  });

  it('asks for a download when there is nothing saved or it has no version', () => {
    expect(canReuseSnapshot(null, START)).toBe(false);
    expect(canReuseSnapshot(undefined, START)).toBe(false);
    expect(canReuseSnapshot(snapshot(START, null), START)).toBe(false);
    expect(canReuseSnapshot(snapshot(START, ''), START)).toBe(false);
  });

  it('asks for a download when a needed day is missing from the saved days', () => {
    const gappy = snapshot();
    gappy.days = gappy.days.filter((item) => item.date !== addDays(START, MIN_DAYS_AHEAD - 1));
    expect(canReuseSnapshot(gappy, START)).toBe(false);
  });
});

describe('carrySnapshotForward', () => {
  const now = new Date('2026-12-02T06:30:00.000Z');
  const today = '2026-12-02';

  it('records the time of the check', () => {
    expect(carrySnapshotForward(snapshot(), today, now).fetchedAt).toBe(now.toISOString());
  });

  it('drops days and events before today and keeps the rest unchanged', () => {
    const original = snapshot();
    const carried = carrySnapshotForward(original, today, now);
    expect(carried.days[0]?.date).toBe(today);
    expect(carried.days).toHaveLength(SNAPSHOT_DAYS - 2);
    expect(carried.events.map((event) => event.title)).toEqual(['Later']);
    expect(carried.config).toBe(original.config);
    expect(carried.announcements).toBe(original.announcements);
    expect(carried.ramadan).toBe(original.ramadan);
  });

  it('does not change the snapshot it was given', () => {
    const original = snapshot();
    carrySnapshotForward(original, today, now);
    expect(original.days).toHaveLength(SNAPSHOT_DAYS);
    expect(original.events).toHaveLength(2);
    expect(original.fetchedAt).toBe('2026-11-30T01:00:00.000Z');
  });
});
