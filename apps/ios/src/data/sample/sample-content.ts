/**
 * DEVELOPMENT SAMPLE DATA.
 *
 * Nothing in this file is an official masjid timing. It exists only so the
 * screens can be developed before the backend is connected. It is used only in
 * development builds with no API URL configured, and every screen that shows
 * it also shows a "Sample data" banner.
 */
import type { ContentSnapshot } from '@/data/models';
import type { DaySchedule, JumaSlot, PrayerTiming } from '@/domain/prayer/types';
import { addDays, getLocalDate, isFriday, MASJID_TIMEZONE } from '@/domain/time/zoned';

export const SAMPLE_DAYS_AHEAD = 7;

const SAMPLE_PRAYERS: PrayerTiming[] = [
  { prayer: 'fajr', azaanTime: '05:30', jamaatTime: '05:45', qazaTime: '06:50' },
  { prayer: 'dhuhr', azaanTime: '13:00', jamaatTime: '13:30', qazaTime: '16:00' },
  { prayer: 'asr', azaanTime: '16:30', jamaatTime: '16:45', qazaTime: '17:55' },
  { prayer: 'maghrib', azaanTime: '18:02', jamaatTime: '18:05', qazaTime: '19:10' },
  { prayer: 'isha', azaanTime: '19:45', jamaatTime: '20:00', qazaTime: '05:00' },
];

const SAMPLE_JUMA: JumaSlot[] = [
  { slot: 1, azaanTime: '12:45', jamaatTime: '13:15' },
  { slot: 2, azaanTime: '13:45', jamaatTime: '14:15' },
];

export function buildSampleSnapshot(now: Date): ContentSnapshot {
  const today = getLocalDate(now, MASJID_TIMEZONE);
  const days: DaySchedule[] = [];

  for (let offset = 0; offset <= SAMPLE_DAYS_AHEAD; offset += 1) {
    const date = addDays(today, offset);
    days.push({
      date,
      prayers: SAMPLE_PRAYERS,
      juma: isFriday(date) ? SAMPLE_JUMA : [],
      periods: [],
      hijri: null,
    });
  }

  return {
    config: {
      masjid: {
        id: 'sample-masjid',
        name: 'Sample Masjid',
        timezone: MASJID_TIMEZONE,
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
      contentVersion: null,
    },
    days,
    announcements: [
      {
        id: 'sample-announcement',
        title: 'Sample announcement',
        body: 'This is development sample text. Real announcements will come from the masjid committee.',
        category: null,
        publishAt: now.toISOString(),
        expiresAt: null,
      },
    ],
    events: [],
    ramadan: { isEnabled: false, ramadanYear: null, days: [] },
    fetchedAt: now.toISOString(),
  };
}
