import {
  addMonths,
  buildMonthGrid,
  formatMonthTitle,
  getDaysInMonth,
  getMonthOf,
  isValidMonth,
  listMonthDates,
} from '../month';

describe('isValidMonth', () => {
  it('accepts YYYY-MM and rejects everything else', () => {
    expect(isValidMonth('2026-12')).toBe(true);
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('2026-00')).toBe(false);
    expect(isValidMonth('2026-1')).toBe(false);
    expect(isValidMonth('2026-12-01')).toBe(false);
  });
});

describe('getMonthOf', () => {
  it('returns the month of a date', () => {
    expect(getMonthOf('2026-12-04')).toBe('2026-12');
  });

  it('throws for an invalid date', () => {
    expect(() => getMonthOf('2026-02-30')).toThrow();
  });
});

describe('addMonths', () => {
  it('moves forward and backward across year boundaries', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-06', 0)).toBe('2026-06');
    expect(addMonths('2026-06', 18)).toBe('2027-12');
    expect(addMonths('2026-06', -18)).toBe('2024-12');
  });
});

describe('getDaysInMonth', () => {
  it('handles month lengths and leap years', () => {
    expect(getDaysInMonth('2026-12')).toBe(31);
    expect(getDaysInMonth('2026-11')).toBe(30);
    expect(getDaysInMonth('2026-02')).toBe(28);
    expect(getDaysInMonth('2028-02')).toBe(29);
    expect(getDaysInMonth('2100-02')).toBe(28);
  });
});

describe('listMonthDates', () => {
  it('lists every date in order', () => {
    const dates = listMonthDates('2026-02');
    expect(dates).toHaveLength(28);
    expect(dates[0]).toBe('2026-02-01');
    expect(dates[27]).toBe('2026-02-28');
  });
});

describe('buildMonthGrid', () => {
  it('starts weeks on Sunday and pads the first and last week', () => {
    // 1 December 2026 is a Tuesday; 31 December 2026 is a Thursday.
    const grid = buildMonthGrid('2026-12');
    expect(grid).toHaveLength(5);
    expect(grid[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(grid[4]).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null]);
  });

  it('puts Fridays in the sixth column', () => {
    const grid = buildMonthGrid('2026-12');
    expect(grid.map((week) => week[5])).toEqual([
      '2026-12-04',
      '2026-12-11',
      '2026-12-18',
      '2026-12-25',
      null,
    ]);
  });

  it('needs no padding when the month starts on Sunday and ends on Saturday', () => {
    // February 2026 starts on a Sunday and has exactly four weeks.
    const grid = buildMonthGrid('2026-02');
    expect(grid).toHaveLength(4);
    expect(grid.flat().every((cell) => cell !== null)).toBe(true);
  });

  it('uses six weeks when a long month starts late in the week', () => {
    // August 2026 starts on a Saturday.
    const grid = buildMonthGrid('2026-08');
    expect(grid).toHaveLength(6);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(grid.flat().filter((cell) => cell !== null)).toHaveLength(31);
  });
});

describe('formatMonthTitle', () => {
  it('formats the month name and year', () => {
    expect(formatMonthTitle('2026-12')).toBe('December 2026');
    expect(formatMonthTitle('2027-01')).toBe('January 2027');
  });
});
