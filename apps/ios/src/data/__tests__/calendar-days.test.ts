import { buildCalendarFromSnapshot, mergeCalendarMonth } from '../calendar-days';
import type { ContentSnapshot } from '../models';

const HIJRI = {
  year: 1448,
  month: 6,
  day: 21,
  monthName: 'Jumada al-Thani',
  label: '21 Jumada al-Thani 1448 AH',
  isOverride: false,
};

function snapshot(): ContentSnapshot {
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
      contentVersion: '0',
    },
    days: [{ date: '2026-12-01', prayers: [], juma: [], periods: [], hijri: HIJRI }],
    announcements: [],
    events: [
      { id: 'e1', title: 'In month', category: 'islamic', description: null, recommendedActs: null, date: '2026-12-01' },
      { id: 'e2', title: 'Other month', category: 'masjid', description: null, recommendedActs: null, date: '2027-01-01' },
    ],
    ramadan: { isEnabled: false, ramadanYear: null, days: [] },
    fetchedAt: '2026-11-30T06:30:00.000Z',
  };
}

describe('buildCalendarFromSnapshot', () => {
  it('has one entry for every date of the month', () => {
    const days = buildCalendarFromSnapshot('2026-12', snapshot());
    expect(days.size).toBe(31);
    expect([...days.keys()][0]).toBe('2026-12-01');
    expect([...days.keys()][30]).toBe('2026-12-31');
  });

  it('uses the Hijri date and events the snapshot already has', () => {
    const days = buildCalendarFromSnapshot('2026-12', snapshot());
    expect(days.get('2026-12-01')?.hijri?.label).toBe('21 Jumada al-Thani 1448 AH');
    expect(days.get('2026-12-01')?.events.map((event) => event.title)).toEqual(['In month']);
    expect(days.get('2026-12-02')).toEqual({ date: '2026-12-02', hijri: null, events: [] });
  });
});

describe('mergeCalendarMonth', () => {
  it('returns the fallback when nothing was fetched', () => {
    const fallback = buildCalendarFromSnapshot('2026-12', snapshot());
    expect(mergeCalendarMonth(fallback, null)).toBe(fallback);
  });

  it('prefers fetched days and ignores dates outside the month', () => {
    const fallback = buildCalendarFromSnapshot('2026-12', snapshot());
    const merged = mergeCalendarMonth(fallback, {
      month: '2026-12',
      days: [
        { date: '2026-12-02', hijri: { ...HIJRI, day: 22, label: '22 Jumada al-Thani 1448 AH' }, events: [] },
        { date: '2027-01-01', hijri: null, events: [] },
      ],
    });
    expect(merged.size).toBe(31);
    expect(merged.get('2026-12-02')?.hijri?.day).toBe(22);
    expect(merged.get('2026-12-01')?.hijri?.day).toBe(21);
    expect(merged.has('2027-01-01')).toBe(false);
    // The fallback itself is not modified.
    expect(fallback.get('2026-12-02')?.hijri).toBeNull();
  });
});
