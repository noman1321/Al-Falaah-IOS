import { getNextJamaat, getTodaySchedule, listJamaatCandidates } from '../next-jamaat';

import { FRIDAY, SATURDAY, TEST_JUMA, THURSDAY, ist, makeDay } from './test-schedules';

const week = [
  makeDay(THURSDAY),
  makeDay(FRIDAY, { juma: TEST_JUMA }),
  makeDay(SATURDAY),
];

describe('getNextJamaat on a normal day', () => {
  it('returns Fajr before the first Jama’at of the day', () => {
    const next = getNextJamaat(week, ist(THURSDAY, '04:00'));
    expect(next).toMatchObject({ id: `${THURSDAY}:fajr`, label: 'Fajr', jamaatTime: '05:45' });
    expect(next?.at.toISOString()).toBe('2026-12-03T00:15:00.000Z');
  });

  it('returns the following prayer between two Jama’at times', () => {
    expect(getNextJamaat(week, ist(THURSDAY, '10:00'))?.id).toBe(`${THURSDAY}:dhuhr`);
    expect(getNextJamaat(week, ist(THURSDAY, '17:00'))?.id).toBe(`${THURSDAY}:maghrib`);
  });

  it('moves on at the exact Jama’at time', () => {
    expect(getNextJamaat(week, ist(THURSDAY, '13:29'))?.id).toBe(`${THURSDAY}:dhuhr`);
    expect(getNextJamaat(week, ist(THURSDAY, '13:30'))?.id).toBe(`${THURSDAY}:asr`);
  });

  it('rolls over to the next day after the final Jama’at', () => {
    const next = getNextJamaat(week, ist(THURSDAY, '21:00'));
    expect(next).toMatchObject({ id: `${FRIDAY}:fajr`, date: FRIDAY });
  });

  it('still targets tomorrow’s Fajr just after masjid midnight', () => {
    expect(getNextJamaat(week, ist(FRIDAY, '00:05'))?.id).toBe(`${FRIDAY}:fajr`);
  });
});

describe('getNextJamaat on a Friday', () => {
  it('targets Juma slot 1 in place of Dhuhr', () => {
    const next = getNextJamaat(week, ist(FRIDAY, '10:00'));
    expect(next).toMatchObject({
      id: `${FRIDAY}:juma-1`,
      kind: 'juma',
      jumaSlot: 1,
      prayer: null,
      jamaatTime: '13:15',
    });
  });

  it('targets Juma slot 2 after slot 1, then Asr', () => {
    expect(getNextJamaat(week, ist(FRIDAY, '13:20'))?.id).toBe(`${FRIDAY}:juma-2`);
    expect(getNextJamaat(week, ist(FRIDAY, '14:20'))?.id).toBe(`${FRIDAY}:asr`);
  });

  it('never targets the Dhuhr Jama’at on a Friday', () => {
    const ids = listJamaatCandidates(week).map((candidate) => candidate.id);
    expect(ids).not.toContain(`${FRIDAY}:dhuhr`);
    expect(ids).toContain(`${THURSDAY}:dhuhr`);
    expect(ids).toContain(`${SATURDAY}:dhuhr`);
  });

  it('goes straight to Asr with only one Juma slot once it has passed', () => {
    const days = [makeDay(FRIDAY, { juma: [TEST_JUMA[0]!] })];
    expect(getNextJamaat(days, ist(FRIDAY, '13:20'))?.id).toBe(`${FRIDAY}:asr`);
  });

  it('skips to Asr and does not use Dhuhr when no Juma is published', () => {
    const days = [makeDay(FRIDAY)];
    expect(getNextJamaat(days, ist(FRIDAY, '10:00'))?.id).toBe(`${FRIDAY}:asr`);
  });
});

describe('getNextJamaat with missing or changing data', () => {
  it('returns null when there is no schedule', () => {
    expect(getNextJamaat([], ist(THURSDAY, '10:00'))).toBeNull();
  });

  it('returns null when every published Jama’at is in the past', () => {
    expect(getNextJamaat([makeDay(THURSDAY)], ist(FRIDAY, '10:00'))).toBeNull();
  });

  it('skips prayers with no Jama’at time', () => {
    const day = makeDay(THURSDAY, {
      prayers: [
        { prayer: 'fajr', azaanTime: '05:30', jamaatTime: '05:45', qazaTime: null },
        { prayer: 'dhuhr', azaanTime: '13:00', jamaatTime: null, qazaTime: null },
        { prayer: 'asr', azaanTime: '16:30', jamaatTime: '16:45', qazaTime: null },
      ],
    });
    expect(getNextJamaat([day], ist(THURSDAY, '10:00'))?.id).toBe(`${THURSDAY}:asr`);
  });

  it('skips prayers with an invalid Jama’at time', () => {
    const day = makeDay(THURSDAY, {
      prayers: [{ prayer: 'dhuhr', azaanTime: null, jamaatTime: '25:99', qazaTime: null }],
    });
    expect(getNextJamaat([day], ist(THURSDAY, '10:00'))).toBeNull();
  });

  it('returns null when no prayer has a valid Jama’at value', () => {
    const day = makeDay(THURSDAY, {
      prayers: [{ prayer: 'fajr', azaanTime: '05:30', jamaatTime: null, qazaTime: null }],
    });
    expect(getNextJamaat([day], ist(THURSDAY, '04:00'))).toBeNull();
  });

  it('reflects an updated schedule on the next call', () => {
    const now = ist(THURSDAY, '10:00');
    expect(getNextJamaat([makeDay(THURSDAY)], now)?.jamaatTime).toBe('13:30');

    const updated = makeDay(THURSDAY, {
      prayers: [{ prayer: 'dhuhr', azaanTime: '13:10', jamaatTime: '13:40', qazaTime: '16:00' }],
    });
    const next = getNextJamaat([updated], now);
    expect(next?.jamaatTime).toBe('13:40');
    expect(next?.at.toISOString()).toBe('2026-12-03T08:10:00.000Z');
  });

  it('gives the correct answer after the app was in the background for hours', () => {
    const before = getNextJamaat(week, ist(THURSDAY, '05:00'));
    const after = getNextJamaat(week, ist(THURSDAY, '18:30'));
    expect(before?.id).toBe(`${THURSDAY}:fajr`);
    expect(after?.id).toBe(`${THURSDAY}:isha`);
  });

  it('ignores duplicate dates and unordered input', () => {
    const days = [makeDay(SATURDAY), makeDay(THURSDAY), makeDay(THURSDAY)];
    const candidates = listJamaatCandidates(days);
    expect(candidates).toHaveLength(10);
    expect(candidates[0]?.id).toBe(`${THURSDAY}:fajr`);
  });

  it('uses the masjid date, not the device date, to decide the day', () => {
    // 23:00 UTC on Thursday is 04:30 on Friday in India.
    const next = getNextJamaat(week, new Date('2026-12-03T23:00:00Z'));
    expect(next?.id).toBe(`${FRIDAY}:fajr`);
  });
});

describe('getTodaySchedule', () => {
  it('finds the schedule for the masjid’s current date', () => {
    expect(getTodaySchedule(week, ist(FRIDAY, '00:01'))?.date).toBe(FRIDAY);
    expect(getTodaySchedule(week, ist(THURSDAY, '23:59'))?.date).toBe(THURSDAY);
  });

  it('returns null when today has no published schedule', () => {
    expect(getTodaySchedule(week, ist('2026-12-10', '10:00'))).toBeNull();
  });
});
