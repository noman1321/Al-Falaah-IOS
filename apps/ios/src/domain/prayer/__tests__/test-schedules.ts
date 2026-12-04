import type { DaySchedule, JumaSlot, PrayerTiming } from '../types';

/**
 * Test-only values. These are not masjid timings and must never be shown in
 * the app.
 */
export const TEST_PRAYERS: PrayerTiming[] = [
  { prayer: 'fajr', azaanTime: '05:30', jamaatTime: '05:45', qazaTime: '06:50' },
  { prayer: 'dhuhr', azaanTime: '13:00', jamaatTime: '13:30', qazaTime: '16:00' },
  { prayer: 'asr', azaanTime: '16:30', jamaatTime: '16:45', qazaTime: '17:55' },
  { prayer: 'maghrib', azaanTime: '18:02', jamaatTime: '18:05', qazaTime: '19:10' },
  { prayer: 'isha', azaanTime: '19:45', jamaatTime: '20:00', qazaTime: '05:00' },
];

export const TEST_JUMA: JumaSlot[] = [
  { slot: 1, azaanTime: '12:45', jamaatTime: '13:15' },
  { slot: 2, azaanTime: '13:45', jamaatTime: '14:15' },
];

export const THURSDAY = '2026-12-03';
export const FRIDAY = '2026-12-04';
export const SATURDAY = '2026-12-05';

export function makeDay(date: string, overrides: Partial<DaySchedule> = {}): DaySchedule {
  return {
    date,
    prayers: TEST_PRAYERS,
    juma: [],
    periods: [],
    hijri: null,
    ...overrides,
  };
}

/** A masjid wall-clock moment as a real instant. India is UTC+05:30 all year. */
export function ist(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+05:30`);
}
