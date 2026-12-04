import { buildDayRows, hasAnyPublishedTime, isJumaMissing } from '../day-rows';

import { FRIDAY, TEST_JUMA, THURSDAY, makeDay } from './test-schedules';

describe('buildDayRows', () => {
  it('shows the five daily prayers in order on a normal day', () => {
    const rows = buildDayRows(THURSDAY, makeDay(THURSDAY));
    expect(rows.map((row) => row.key)).toEqual(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
    expect(rows[1]).toMatchObject({ kind: 'prayer', label: 'Dhuhr', jamaatTime: '13:30' });
  });

  it('ignores a Juma entry on a day that is not Friday', () => {
    const rows = buildDayRows(THURSDAY, makeDay(THURSDAY, { juma: TEST_JUMA }));
    expect(rows.map((row) => row.key)).toEqual(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
  });

  it('replaces Dhuhr with both Juma slots on a Friday', () => {
    const rows = buildDayRows(FRIDAY, makeDay(FRIDAY, { juma: TEST_JUMA }));
    expect(rows.map((row) => row.key)).toEqual([
      'fajr',
      'juma-1',
      'juma-2',
      'asr',
      'maghrib',
      'isha',
    ]);
    expect(rows[1]).toMatchObject({ kind: 'juma', label: 'Juma 1', jamaatTime: '13:15' });
    expect(rows[2]).toMatchObject({ kind: 'juma', label: 'Juma 2', jamaatTime: '14:15' });
  });

  it('never shows the Dhuhr row on a Friday even when Dhuhr was published', () => {
    const rows = buildDayRows(FRIDAY, makeDay(FRIDAY, { juma: TEST_JUMA }));
    expect(rows.some((row) => row.key === 'dhuhr')).toBe(false);
    expect(rows.some((row) => row.kind !== 'juma-missing' && row.jamaatTime === '13:30')).toBe(
      false,
    );
  });

  it('labels a single Juma slot without a number', () => {
    const rows = buildDayRows(FRIDAY, makeDay(FRIDAY, { juma: [TEST_JUMA[0]!] }));
    expect(rows[1]).toMatchObject({ kind: 'juma', key: 'juma-1', label: 'Juma' });
    expect(rows).toHaveLength(5);
  });

  it('orders Juma slots by slot number', () => {
    const rows = buildDayRows(FRIDAY, makeDay(FRIDAY, { juma: [TEST_JUMA[1]!, TEST_JUMA[0]!] }));
    expect(rows.map((row) => row.key).slice(1, 3)).toEqual(['juma-1', 'juma-2']);
  });

  it('shows Juma as not published on a Friday with no Juma, and does not fall back to Dhuhr', () => {
    const rows = buildDayRows(FRIDAY, makeDay(FRIDAY));
    expect(rows.map((row) => row.key)).toEqual(['fajr', 'juma-missing', 'asr', 'maghrib', 'isha']);
    expect(isJumaMissing(FRIDAY, makeDay(FRIDAY))).toBe(true);
  });

  it('treats a Juma slot with an invalid Jama’at time as missing', () => {
    const day = makeDay(FRIDAY, { juma: [{ slot: 1, azaanTime: null, jamaatTime: 'tbc' }] });
    expect(isJumaMissing(FRIDAY, day)).toBe(true);
  });

  it('keeps all five rows with empty times when nothing is published', () => {
    const rows = buildDayRows(THURSDAY, null);
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.kind === 'prayer' && row.jamaatTime === null)).toBe(true);
    expect(hasAnyPublishedTime(THURSDAY, null)).toBe(false);
  });

  it('keeps a row for a prayer that is missing from a partial schedule', () => {
    const day = makeDay(THURSDAY, {
      prayers: [{ prayer: 'fajr', azaanTime: '05:30', jamaatTime: '05:45', qazaTime: null }],
    });
    const rows = buildDayRows(THURSDAY, day);
    expect(rows).toHaveLength(5);
    expect(rows[2]).toMatchObject({ key: 'asr', azaanTime: null, jamaatTime: null });
    expect(hasAnyPublishedTime(THURSDAY, day)).toBe(true);
  });

  it('does not report Juma missing on other days', () => {
    expect(isJumaMissing(THURSDAY, makeDay(THURSDAY))).toBe(false);
  });
});
