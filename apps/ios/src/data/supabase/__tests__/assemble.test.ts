import { buildCalendarMonth, buildDaySchedules, buildEvents, buildSnapshot, listDates } from '../assemble';
import type { PublicDaysDoc, PublicSnapshotDoc } from '../public-rows';

// Made-up test values, not masjid timings.
const MONDAY = '2026-11-30';
const THURSDAY = '2026-12-03';
const FRIDAY = '2026-12-04';
const NEXT_FRIDAY = '2026-12-11';

function prayer(date: string, name: string, jamaat: string | null = '06:00:00') {
  return { prayer_date: date, prayer_name: name, azaan_time: null, jamaat_time: jamaat, qaza_time: null };
}

function juma(effectiveDate: string, slot: number, jamaat: string, azaan: string | null = null) {
  return { effective_date: effectiveDate, slot_number: slot, azaan_time: azaan, jamaat_time: jamaat };
}

function event(title: string, fields: Partial<NonNullable<PublicDaysDoc['events']>[number]>) {
  return {
    id: `id-${title}`,
    title,
    category: 'islamic',
    description: null,
    recommended_acts: null,
    gregorian_date: null,
    hijri_month: null,
    hijri_day: null,
    ...fields,
  };
}

describe('listDates', () => {
  it('lists both ends and everything between', () => {
    expect(listDates(MONDAY, THURSDAY)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']);
    expect(listDates(MONDAY, MONDAY)).toEqual([MONDAY]);
  });

  it('is empty for a backwards or unreadable range', () => {
    expect(listDates(FRIDAY, MONDAY)).toEqual([]);
    expect(listDates('soon', MONDAY)).toEqual([]);
  });
});

describe('buildDaySchedules', () => {
  it('returns every date in the range, including dates with nothing published', () => {
    const days = buildDaySchedules({ prayers: [prayer(MONDAY, 'fajr')] }, MONDAY, FRIDAY);
    expect(days.map((day) => day.date)).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ]);
    expect(days[0]?.prayers).toHaveLength(1);
    expect(days[1]?.prayers).toEqual([]);
    expect(days[1]?.juma).toEqual([]);
    expect(days[1]?.periods).toEqual([]);
  });

  it('puts each timing on its own date, in prayer order, with whole-minute times', () => {
    const days = buildDaySchedules(
      {
        prayers: [
          prayer(MONDAY, 'isha', '20:00:00'),
          prayer(MONDAY, 'asr', '16:45:00'),
          { prayer_date: MONDAY, prayer_name: 'fajr', azaan_time: '05:40:00', jamaat_time: '06:00:00', qaza_time: '06:50:00' },
          prayer('2026-12-01', 'fajr', '06:01:00'),
        ],
      },
      MONDAY,
      '2026-12-01',
    );
    expect(days[0]?.prayers).toEqual([
      { prayer: 'fajr', azaanTime: '05:40', jamaatTime: '06:00', qazaTime: '06:50' },
      { prayer: 'asr', azaanTime: null, jamaatTime: '16:45', qazaTime: null },
      { prayer: 'isha', azaanTime: null, jamaatTime: '20:00', qazaTime: null },
    ]);
    expect(days[1]?.prayers).toEqual([{ prayer: 'fajr', azaanTime: null, jamaatTime: '06:01', qazaTime: null }]);
  });

  it('drops a timing with an unknown prayer name', () => {
    const days = buildDaySchedules({ prayers: [prayer(MONDAY, 'juma'), prayer(MONDAY, 'fajr')] }, MONDAY, MONDAY);
    expect(days[0]?.prayers.map((item) => item.prayer)).toEqual(['fajr']);
  });

  it('puts each prayer period on its own date, in the order of the day', () => {
    const days = buildDaySchedules(
      {
        periods: [
          { period_date: MONDAY, period_name: 'gurub', start_time: '17:55:00', end_time: null, description: null },
          { period_date: MONDAY, period_name: 'zawaal', start_time: '12:20:00', end_time: '12:30:00', description: '' },
          { period_date: MONDAY, period_name: 'tahajjud', start_time: '03:30:00', end_time: null, description: null },
          { period_date: '2026-12-01', period_name: 'tulu', start_time: '06:55:00', end_time: null, description: 'Note' },
        ],
      },
      MONDAY,
      '2026-12-01',
    );
    expect(days[0]?.periods).toEqual([
      { period: 'tahajjud', startTime: '03:30', endTime: null, description: null },
      { period: 'zawaal', startTime: '12:20', endTime: '12:30', description: null },
      { period: 'gurub', startTime: '17:55', endTime: null, description: null },
    ]);
    expect(days[1]?.periods).toEqual([{ period: 'tulu', startTime: '06:55', endTime: null, description: 'Note' }]);
  });

  describe('Friday rule', () => {
    it('gives a Friday no Juma rows when no Juma timing is published', () => {
      const [day] = buildDaySchedules({ prayers: [prayer(FRIDAY, 'dhuhr', '13:30:00')] }, FRIDAY, FRIDAY);
      expect(day?.juma).toEqual([]);
      expect(day?.jumaEffectiveDate).toBeNull();
    });

    it('applies a Juma entry from its effective date to later Fridays', () => {
      const doc = { juma: [juma(THURSDAY, 1, '13:15:00', '12:45:00'), juma(THURSDAY, 2, '14:00:00')] };
      const days = buildDaySchedules(doc, MONDAY, NEXT_FRIDAY);
      for (const friday of [FRIDAY, NEXT_FRIDAY]) {
        const day = days.find((item) => item.date === friday);
        expect(day?.jumaEffectiveDate).toBe(THURSDAY);
        expect(day?.juma).toEqual([
          { slot: 1, azaanTime: '12:45', jamaatTime: '13:15' },
          { slot: 2, azaanTime: null, jamaatTime: '14:00' },
        ]);
      }
    });

    it('gives no Juma rows on other weekdays or before the effective date', () => {
      const days = buildDaySchedules({ juma: [juma(NEXT_FRIDAY, 1, '13:15:00')] }, MONDAY, NEXT_FRIDAY);
      expect(days.find((day) => day.date === '2026-12-10')?.juma).toEqual([]);
      expect(days.find((day) => day.date === FRIDAY)?.juma).toEqual([]);
      expect(days.find((day) => day.date === NEXT_FRIDAY)?.juma).toHaveLength(1);
    });

    it('lets a newer entry take over and drop the second slot', () => {
      const doc = {
        juma: [juma(THURSDAY, 1, '13:15:00'), juma(THURSDAY, 2, '14:00:00'), juma(NEXT_FRIDAY, 1, '13:30:00')],
      };
      const days = buildDaySchedules(doc, MONDAY, NEXT_FRIDAY);
      expect(days.find((day) => day.date === FRIDAY)?.juma).toHaveLength(2);
      const second = days.find((day) => day.date === NEXT_FRIDAY);
      expect(second?.jumaEffectiveDate).toBe(NEXT_FRIDAY);
      expect(second?.juma).toEqual([{ slot: 1, azaanTime: null, jamaatTime: '13:30' }]);
    });

    it('uses the entry already in force when the range starts', () => {
      const [day] = buildDaySchedules({ juma: [juma('2026-11-20', 1, '13:15:00')] }, FRIDAY, FRIDAY);
      expect(day?.jumaEffectiveDate).toBe('2026-11-20');
      expect(day?.juma).toHaveLength(1);
    });
  });

  describe('Hijri date', () => {
    it('follows the calendar, then the adjustment, then an override', () => {
      const [base] = buildDaySchedules({}, MONDAY, MONDAY);
      expect(base?.hijri).toEqual({
        year: 1448,
        month: 6,
        day: 20,
        monthName: 'Jumada al-Thani',
        label: '20 Jumada al-Thani 1448 AH',
        isOverride: false,
      });

      const [adjusted] = buildDaySchedules({ hijri: { adjustment_days: -1 } }, MONDAY, MONDAY);
      expect(adjusted?.hijri?.day).toBe(19);

      const [overridden] = buildDaySchedules(
        {
          hijri: {
            adjustment_days: -1,
            overrides: [{ gregorian_date: MONDAY, hijri_year: 1448, hijri_month: 6, hijri_day: 21 }],
          },
        },
        MONDAY,
        MONDAY,
      );
      expect(overridden?.hijri?.day).toBe(21);
      expect(overridden?.hijri?.isOverride).toBe(true);
    });

    it('applies an override to its own date only', () => {
      const days = buildDaySchedules(
        { hijri: { overrides: [{ gregorian_date: MONDAY, hijri_year: 1448, hijri_month: 6, hijri_day: 25 }] } },
        MONDAY,
        '2026-12-01',
      );
      expect(days[0]?.hijri?.day).toBe(25);
      expect(days[1]?.hijri?.day).toBe(21);
      expect(days[1]?.hijri?.isOverride).toBe(false);
    });
  });

  it('copes with a missing or malformed answer', () => {
    expect(buildDaySchedules(null, MONDAY, MONDAY)).toHaveLength(1);
    expect(buildDaySchedules(undefined, MONDAY, MONDAY)[0]?.prayers).toEqual([]);
    const odd = { prayers: [null, 'x', prayer(MONDAY, 'fajr')], juma: 'none', periods: null } as unknown as PublicDaysDoc;
    expect(buildDaySchedules(odd, MONDAY, MONDAY)[0]?.prayers).toHaveLength(1);
    expect(buildDaySchedules({}, FRIDAY, MONDAY)).toEqual([]);
  });
});

describe('buildEvents', () => {
  it('returns Gregorian-dated events on their date', () => {
    const events = buildEvents(
      { events: [event('Published', { gregorian_date: '2026-12-02', category: 'masjid', recommended_acts: 'Test' })] },
      MONDAY,
      FRIDAY,
    );
    expect(events).toEqual([
      {
        id: 'id-Published',
        title: 'Published',
        category: 'masjid',
        description: null,
        recommendedActs: 'Test',
        date: '2026-12-02',
      },
    ]);
  });

  it('leaves out an event dated outside the range', () => {
    const doc = { events: [event('Published', { gregorian_date: '2026-12-02' })] };
    expect(buildEvents(doc, '2026-12-05', '2026-12-20')).toEqual([]);
  });

  it('puts a Hijri-dated event on the matching Gregorian date', () => {
    // 20 Jumada al-Thani falls on 30 November 2026 with no adjustment.
    const doc = { events: [event('Hijri event', { hijri_month: 6, hijri_day: 20 })] };
    expect(buildEvents(doc, '2026-11-25', FRIDAY).map((item) => [item.title, item.date])).toEqual([
      ['Hijri event', MONDAY],
    ]);
  });

  it('moves a Hijri-dated event with the adjustment and with an override', () => {
    const events = [event('Hijri event', { hijri_month: 6, hijri_day: 20 })];
    expect(buildEvents({ events, hijri: { adjustment_days: 1 } }, '2026-11-25', FRIDAY)[0]?.date).toBe('2026-11-29');
    expect(
      buildEvents(
        {
          events,
          hijri: { overrides: [{ gregorian_date: MONDAY, hijri_year: 1448, hijri_month: 6, hijri_day: 19 }] },
        },
        '2026-11-25',
        FRIDAY,
      ),
    ).toEqual([]);
  });

  it('treats an unknown category as an Islamic event', () => {
    const doc = { events: [event('Odd', { gregorian_date: '2026-12-02', category: 'party' })] };
    expect(buildEvents(doc, MONDAY, FRIDAY)[0]?.category).toBe('islamic');
  });
});

describe('buildCalendarMonth', () => {
  it('lists every day of the month with its Hijri date and events', () => {
    const month = buildCalendarMonth(
      {
        events: [
          event('Test event', { gregorian_date: '2026-12-15' }),
          event('Hijri event', { hijri_month: 7, hijri_day: 1 }),
        ],
      },
      '2026-12',
    );
    expect(month.month).toBe('2026-12');
    expect(month.days).toHaveLength(31);
    expect(month.days[0]?.date).toBe('2026-12-01');
    expect(month.days[0]?.hijri?.label).toBe('21 Jumada al-Thani 1448 AH');
    expect(month.days[14]?.events.map((item) => item.title)).toEqual(['Test event']);
    expect(month.days[13]?.events).toEqual([]);
    // 1 Rajab 1448 is 10 December 2026.
    expect(month.days[9]?.hijri?.label).toBe('1 Rajab 1448 AH');
    expect(month.days[9]?.events.map((item) => item.title)).toEqual(['Hijri event']);
  });

  it('handles February in a leap year and a month it cannot read', () => {
    expect(buildCalendarMonth({}, '2028-02').days).toHaveLength(29);
    expect(buildCalendarMonth({}, '2026-13').days).toEqual([]);
  });
});

describe('buildSnapshot', () => {
  const NOW = new Date('2026-11-30T06:30:00Z');

  function doc(overrides: Partial<PublicSnapshotDoc> = {}): PublicSnapshotDoc {
    return {
      masjid: {
        id: 'm1',
        name: 'Test Masjid',
        timezone: 'Asia/Kolkata',
        address: 'Test Road',
        latitude: 18.96,
        longitude: 72.83,
        history_text: null,
        phone: null,
        email: null,
        website_url: null,
        youtube_url: null,
        instagram_url: null,
        updated_at: '2026-11-30T06:00:00+00:00',
      },
      app_settings: {
        minimum_supported_app_version: null,
        latest_app_version: '1.0.0',
        update_banner: { enabled: true, title: 'Update available', body: null, url: null },
        developer_contact: null,
      },
      ramadan: {
        is_enabled: true,
        ramadan_year: 1448,
        days: [{ ramadan_day: 1, gregorian_date: '2027-02-08', sehri_end_time: '05:45:00', iftar_time: '18:35:00' }],
      },
      announcements: [
        {
          id: 'a1',
          title: 'Notice',
          body: 'Body',
          category: null,
          published_at: '2026-11-29T10:00:00+00:00',
          expires_at: null,
        },
      ],
      prayers: [prayer(MONDAY, 'fajr')],
      periods: [],
      juma: [juma('2026-11-20', 1, '13:15:00')],
      hijri: { adjustment_days: 0, overrides: [] },
      events: [event('In range', { gregorian_date: '2026-12-02' })],
      content_version: '7-abcdef12',
      server_time: '2026-11-30T06:30:00+00:00',
      ...overrides,
    };
  }

  it('builds everything the screens need from one answer', () => {
    const snapshot = buildSnapshot(doc(), MONDAY, '2026-12-13', NOW);
    expect(snapshot.fetchedAt).toBe(NOW.toISOString());
    expect(snapshot.config.masjid.name).toBe('Test Masjid');
    expect(snapshot.config.masjid.latitude).toBe(18.96);
    expect(snapshot.config.contentVersion).toBe('7-abcdef12');
    expect(snapshot.config.ramadanEnabled).toBe(true);
    expect(snapshot.config.appSettings.updateBanner.title).toBe('Update available');
    expect(snapshot.days).toHaveLength(14);
    expect(snapshot.days[0]?.prayers[0]?.jamaatTime).toBe('06:00');
    expect(snapshot.days[0]?.hijri?.label).toBe('20 Jumada al-Thani 1448 AH');
    expect(snapshot.days.find((day) => day.date === FRIDAY)?.juma).toHaveLength(1);
    expect(snapshot.announcements.map((item) => item.title)).toEqual(['Notice']);
    expect(snapshot.events.map((item) => [item.title, item.date])).toEqual([['In range', '2026-12-02']]);
    expect(snapshot.ramadan).toEqual({
      isEnabled: true,
      ramadanYear: 1448,
      days: [{ ramadanDay: 1, date: '2027-02-08', sehriEndTime: '05:45', iftarTime: '18:35' }],
    });
  });

  it('uses safe defaults when settings and Ramadan rows do not exist yet', () => {
    const snapshot = buildSnapshot(
      doc({ app_settings: null, ramadan: null, announcements: null, content_version: null }),
      MONDAY,
      '2026-12-13',
      NOW,
    );
    expect(snapshot.config.appSettings.updateBanner.enabled).toBe(false);
    expect(snapshot.config.appSettings.latestAppVersion).toBeNull();
    expect(snapshot.config.ramadanEnabled).toBe(false);
    expect(snapshot.config.contentVersion).toBeNull();
    expect(snapshot.ramadan).toEqual({ isEnabled: false, ramadanYear: null, days: [] });
    expect(snapshot.announcements).toEqual([]);
  });

  it('refuses an answer with no masjid', () => {
    for (const bad of [doc({ masjid: null }), null, undefined, 'x' as unknown as PublicSnapshotDoc]) {
      let thrown: unknown = null;
      try {
        buildSnapshot(bad, MONDAY, '2026-12-13', NOW);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toMatchObject({ name: 'ContentError', kind: 'server' });
    }
  });
});
