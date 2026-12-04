import type { DayScheduleDto, PublicConfigDto, RamadanDto } from '../dto';
import {
  toAnnouncements,
  toCalendarMonth,
  toDaySchedule,
  toDaySchedules,
  toEvents,
  toLocalTime,
  toPublicConfig,
  toRamadanInfo,
} from '../mappers';

// Made-up test values, not masjid timings.
function dayDto(overrides: Partial<DayScheduleDto> = {}): DayScheduleDto {
  return {
    date: '2026-12-04',
    is_friday: true,
    juma_replaces_dhuhr: true,
    prayers: [
      { prayer_name: 'fajr', azaan_time: '05:40:00', jamaat_time: '06:00:00', qaza_time: '06:50:00' },
      { prayer_name: 'asr', azaan_time: null, jamaat_time: '16:45:00', qaza_time: null },
    ],
    juma: [
      { slot_number: 2, azaan_time: null, jamaat_time: '14:00:00' },
      { slot_number: 1, azaan_time: '12:45:00', jamaat_time: '13:15:00' },
    ],
    juma_effective_date: '2026-12-03',
    periods: [{ period_name: 'zawaal', start_time: '12:20:00', end_time: '12:30:00', description: '' }],
    hijri: {
      year: 1448,
      month: 6,
      day: 24,
      month_name: 'Jumada al-Thani',
      label: '24 Jumada al-Thani 1448 AH',
      is_override: false,
    },
    updated_at: '2026-11-30T06:30:00Z',
    ...overrides,
  };
}

describe('toLocalTime', () => {
  it('drops seconds and keeps whole minutes', () => {
    expect(toLocalTime('13:15:00')).toBe('13:15');
    expect(toLocalTime('05:05')).toBe('05:05');
  });

  it('returns null for missing or unreadable values', () => {
    expect(toLocalTime(null)).toBeNull();
    expect(toLocalTime('')).toBeNull();
    expect(toLocalTime('25:00')).toBeNull();
    expect(toLocalTime('soon')).toBeNull();
  });
});

describe('toDaySchedule', () => {
  it('maps prayers, Juma slots in slot order, periods and Hijri', () => {
    const day = toDaySchedule(dayDto());
    expect(day).toEqual({
      date: '2026-12-04',
      prayers: [
        { prayer: 'fajr', azaanTime: '05:40', jamaatTime: '06:00', qazaTime: '06:50' },
        { prayer: 'asr', azaanTime: null, jamaatTime: '16:45', qazaTime: null },
      ],
      juma: [
        { slot: 1, azaanTime: '12:45', jamaatTime: '13:15' },
        { slot: 2, azaanTime: null, jamaatTime: '14:00' },
      ],
      jumaEffectiveDate: '2026-12-03',
      periods: [{ period: 'zawaal', startTime: '12:20', endTime: '12:30', description: null }],
      hijri: {
        year: 1448,
        month: 6,
        day: 24,
        monthName: 'Jumada al-Thani',
        label: '24 Jumada al-Thani 1448 AH',
        isOverride: false,
      },
    });
  });

  it('drops rows it cannot trust instead of showing a wrong time', () => {
    const day = toDaySchedule(
      dayDto({
        prayers: [
          { prayer_name: 'juma', azaan_time: null, jamaat_time: '13:00:00', qaza_time: null },
          { prayer_name: 'fajr', azaan_time: 'bad', jamaat_time: '06:00:00', qaza_time: null },
          { prayer_name: 'fajr', azaan_time: null, jamaat_time: '07:00:00', qaza_time: null },
        ],
        juma: [
          { slot_number: 3, azaan_time: null, jamaat_time: '13:00:00' },
          { slot_number: 1, azaan_time: null, jamaat_time: 'bad' },
        ],
        periods: [
          { period_name: 'unknown', start_time: '12:00:00', end_time: null, description: null },
          { period_name: 'tulu', start_time: 'bad', end_time: null, description: null },
        ],
        hijri: null,
      }),
    );
    expect(day?.prayers).toEqual([
      { prayer: 'fajr', azaanTime: null, jamaatTime: '06:00', qazaTime: null },
    ]);
    expect(day?.juma).toEqual([]);
    expect(day?.periods).toEqual([]);
    expect(day?.hijri).toBeNull();
  });

  it('rejects a day with an invalid date', () => {
    expect(toDaySchedule(dayDto({ date: '2026-02-30' }))).toBeNull();
  });
});

describe('toDaySchedules', () => {
  it('sorts by date and skips invalid days', () => {
    const days = toDaySchedules([
      dayDto({ date: '2026-12-05' }),
      dayDto({ date: 'nope' }),
      dayDto({ date: '2026-12-04' }),
    ]);
    expect(days.map((day) => day.date)).toEqual(['2026-12-04', '2026-12-05']);
    expect(toDaySchedules(null)).toEqual([]);
  });
});

describe('toPublicConfig', () => {
  const dto: PublicConfigDto = {
    masjid: {
      id: 'm1',
      name: 'Test Masjid',
      timezone: 'Asia/Kolkata',
      address: '',
      latitude: 19.07,
      longitude: 72.87,
      history_text: null,
      phone: '+91 22 5550 0100',
      email: null,
      website_url: null,
      youtube_url: 'https://www.youtube.com/@example',
      instagram_url: null,
      updated_at: '2026-11-30T06:30:00Z',
    },
    app_settings: {
      minimum_supported_app_version: null,
      latest_app_version: '1.1.0',
      update_banner: { enabled: true, title: 'Update', body: null, url: null },
      developer_contact: 'dev@example.test',
    },
    ramadan_enabled: false,
    content_version: '2026-11-30T06:30:00+00:00',
    server_time: '2026-11-30T06:30:00Z',
  };

  it('maps the masjid profile and app settings, turning empty text into null', () => {
    const config = toPublicConfig(dto);
    expect(config.masjid.name).toBe('Test Masjid');
    expect(config.masjid.address).toBeNull();
    expect(config.masjid.youtubeUrl).toBe('https://www.youtube.com/@example');
    expect(config.masjid.latitude).toBe(19.07);
    expect(config.appSettings.latestAppVersion).toBe('1.1.0');
    expect(config.appSettings.updateBanner).toEqual({
      enabled: true,
      title: 'Update',
      body: null,
      url: null,
    });
    expect(config.ramadanEnabled).toBe(false);
    expect(config.contentVersion).toBe('2026-11-30T06:30:00+00:00');
  });
});

describe('toAnnouncements and toEvents', () => {
  it('maps announcements and skips ones without a readable publish time', () => {
    const result = toAnnouncements([
      { id: 'a1', title: 'One', body: 'Body', category: null, published_at: '2026-11-30T06:30:00Z', expires_at: null },
      { id: 'a2', title: 'Two', body: 'Body', category: 'general', published_at: 'whenever', expires_at: null },
    ]);
    expect(result).toEqual([
      { id: 'a1', title: 'One', body: 'Body', category: null, publishAt: '2026-11-30T06:30:00Z', expiresAt: null },
    ]);
  });

  it('maps events and skips ones without a valid date', () => {
    const result = toEvents([
      { id: 'e1', title: 'Event', description: '', recommended_acts: 'Acts', date: '2026-12-15', hijri_month: null, hijri_day: null },
      { id: 'e2', title: 'Bad', description: null, recommended_acts: null, date: '15/12/2026', hijri_month: null, hijri_day: null },
    ]);
    expect(result).toEqual([
      { id: 'e1', title: 'Event', category: 'islamic', description: null, recommendedActs: 'Acts', date: '2026-12-15' },
    ]);
  });

  it('reads the event category and treats anything unknown as an Islamic event', () => {
    const base = { description: null, recommended_acts: null, date: '2026-12-15', hijri_month: null, hijri_day: null };
    const result = toEvents([
      { ...base, id: 'e1', title: 'Masjid', category: 'masjid' },
      { ...base, id: 'e2', title: 'Islamic', category: 'islamic' },
      { ...base, id: 'e3', title: 'Unknown', category: 'party' },
      { ...base, id: 'e4', title: 'Missing', category: null },
    ]);
    expect(result.map((event) => event.category)).toEqual(['masjid', 'islamic', 'islamic', 'islamic']);
  });
});

describe('toRamadanInfo', () => {
  it('maps and sorts days, dropping unreadable rows', () => {
    const dto: RamadanDto = {
      is_enabled: true,
      ramadan_year: 1448,
      days: [
        { ramadan_day: 2, gregorian_date: '2027-02-09', sehri_end_time: '05:44:00', iftar_time: '18:36:00' },
        { ramadan_day: 1, gregorian_date: '2027-02-08', sehri_end_time: '05:45:00', iftar_time: '18:35:00' },
        { ramadan_day: 3, gregorian_date: '2027-02-10', sehri_end_time: 'bad', iftar_time: '18:37:00' },
      ],
    };
    expect(toRamadanInfo(dto)).toEqual({
      isEnabled: true,
      ramadanYear: 1448,
      days: [
        { ramadanDay: 1, date: '2027-02-08', sehriEndTime: '05:45', iftarTime: '18:35' },
        { ramadanDay: 2, date: '2027-02-09', sehriEndTime: '05:44', iftarTime: '18:36' },
      ],
    });
  });
});

describe('toCalendarMonth', () => {
  it('maps days with Hijri labels and events', () => {
    const month = toCalendarMonth({
      month: '2026-12',
      days: [
        {
          date: '2026-12-01',
          hijri: { year: 1448, month: 6, day: 21, month_name: 'Jumada al-Thani', label: '21 Jumada al-Thani 1448 AH', is_override: true },
          events: [
            { id: 'e1', title: 'Event', description: null, recommended_acts: null, date: '2026-12-01', hijri_month: 6, hijri_day: 21 },
          ],
        },
        { date: '2026-12-02', hijri: null, events: [] },
      ],
    });
    expect(month.month).toBe('2026-12');
    expect(month.days[0]?.hijri?.isOverride).toBe(true);
    expect(month.days[0]?.events.map((event) => event.title)).toEqual(['Event']);
    expect(month.days[1]).toEqual({ date: '2026-12-02', hijri: null, events: [] });
  });
});
