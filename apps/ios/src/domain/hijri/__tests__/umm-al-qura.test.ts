import { gregorianToHijri, resolveHijriDate } from '../umm-al-qura';
import { MONTH_STARTS } from '../umm-al-qura-table';

describe('gregorianToHijri', () => {
  // Expected values come from the `hijridate` Python package, which the
  // backend used for the same conversion.
  it.each([
    ['1924-08-01', 1343, 1, 1],
    ['1970-01-01', 1389, 10, 23],
    ['2000-01-01', 1420, 9, 24],
    ['2024-03-11', 1445, 9, 1],
    ['2024-04-10', 1445, 10, 1],
    ['2025-06-06', 1446, 12, 10],
    ['2026-02-18', 1447, 9, 1],
    ['2026-06-16', 1448, 1, 1],
    ['2026-11-29', 1448, 6, 19],
    ['2026-11-30', 1448, 6, 20],
    ['2026-12-01', 1448, 6, 21],
    ['2026-12-31', 1448, 7, 22],
    ['2027-02-07', 1448, 8, 30],
    ['2027-02-08', 1448, 9, 1],
    ['2028-02-29', 1449, 10, 4],
    ['2050-06-15', 1472, 9, 25],
    ['2077-11-16', 1500, 12, 30],
  ])('%s is %s-%s-%s', (date, year, month, day) => {
    expect(gregorianToHijri(date as string)).toEqual({ year, month, day });
  });

  it('returns null outside the published tables', () => {
    expect(gregorianToHijri('1924-07-31')).toBeNull();
    expect(gregorianToHijri('2077-11-17')).toBeNull();
    expect(gregorianToHijri('1800-01-01')).toBeNull();
    expect(gregorianToHijri('2200-01-01')).toBeNull();
  });

  it('returns null for something that is not a calendar date', () => {
    expect(gregorianToHijri('2026-02-30')).toBeNull();
    expect(gregorianToHijri('30/11/2026')).toBeNull();
    expect(gregorianToHijri('')).toBeNull();
  });

  it('counts every day of every month from 1 up to the month length', () => {
    // Walk four years day by day: the day number rises by one, or returns to 1
    // with the month moving on by one.
    let previous = gregorianToHijri('2025-01-01');
    const cursor = new Date(Date.UTC(2025, 0, 1));
    for (let index = 0; index < 1461; index += 1) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      const current = gregorianToHijri(cursor.toISOString().slice(0, 10));
      expect(current).not.toBeNull();
      if (!current || !previous) {
        return;
      }
      if (current.day === 1) {
        const months = current.year * 12 + current.month - (previous.year * 12 + previous.month);
        expect(months).toBe(1);
        expect(previous.day === 29 || previous.day === 30).toBe(true);
      } else {
        expect(current.day).toBe(previous.day + 1);
        expect(current.month).toBe(previous.month);
        expect(current.year).toBe(previous.year);
      }
      previous = current;
    }
  });

  it('has one more table entry than there are months, in rising order', () => {
    expect(MONTH_STARTS).toHaveLength(158 * 12 + 1);
    for (let index = 1; index < MONTH_STARTS.length; index += 1) {
      const length = (MONTH_STARTS[index] ?? 0) - (MONTH_STARTS[index - 1] ?? 0);
      expect(length >= 28 && length <= 31).toBe(true);
    }
  });
});

describe('resolveHijriDate', () => {
  it('builds the label the app shows', () => {
    expect(resolveHijriDate('2026-11-30')).toEqual({
      year: 1448,
      month: 6,
      day: 20,
      monthName: 'Jumada al-Thani',
      label: '20 Jumada al-Thani 1448 AH',
      isOverride: false,
    });
  });

  it('shifts by the committee adjustment', () => {
    expect(resolveHijriDate('2026-11-30', -1)?.day).toBe(19);
    expect(resolveHijriDate('2026-11-30', 1)?.day).toBe(21);
    expect(resolveHijriDate('2026-11-30', 2)?.day).toBe(22);
  });

  it('carries the shift across a month boundary', () => {
    // 2027-02-08 is 1 Ramadan 1448; one day earlier is the last day of Sha'ban.
    const shifted = resolveHijriDate('2027-02-08', -1);
    expect(shifted?.label).toBe("30 Sha'ban 1448 AH");
  });

  it('uses the committee entry for the date ahead of everything else', () => {
    expect(resolveHijriDate('2026-11-30', -1, { year: 1448, month: 6, day: 21 })).toEqual({
      year: 1448,
      month: 6,
      day: 21,
      monthName: 'Jumada al-Thani',
      label: '21 Jumada al-Thani 1448 AH',
      isOverride: true,
    });
  });

  it('uses the committee entry even for a date the tables do not cover', () => {
    expect(resolveHijriDate('2090-01-01', 0, { year: 1513, month: 1, day: 5 })?.label).toBe(
      '5 Muharram 1513 AH',
    );
  });

  it('ignores a committee entry that is not a possible date', () => {
    expect(resolveHijriDate('2026-11-30', 0, { year: 1448, month: 13, day: 1 })?.isOverride).toBe(false);
    expect(resolveHijriDate('2026-11-30', 0, { year: 1448, month: 6, day: 31 })?.day).toBe(20);
  });

  it('ignores an adjustment that is not a whole number', () => {
    expect(resolveHijriDate('2026-11-30', Number.NaN)?.day).toBe(20);
    expect(resolveHijriDate('2026-11-30', 0.5)?.day).toBe(20);
  });

  it('returns null when there is nothing to show', () => {
    expect(resolveHijriDate('2090-01-01')).toBeNull();
    expect(resolveHijriDate('not-a-date')).toBeNull();
  });
});
