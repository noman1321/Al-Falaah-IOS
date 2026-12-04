import {
  addDays,
  daysBetween,
  formatLongDate,
  formatShortDate,
  formatTime12h,
  getLocalDate,
  getWeekday,
  getZonedParts,
  isFriday,
  isValidLocalDate,
  parseLocalTime,
  resolveTimeZone,
  zonedDateTimeToInstant,
} from '../zoned';

describe('getZonedParts', () => {
  it('returns the Asia/Kolkata wall clock for an instant', () => {
    const parts = getZonedParts(new Date('2026-12-03T00:15:00Z'));
    expect(parts).toEqual({ date: '2026-12-03', hour: 5, minute: 45, second: 0, weekday: 4 });
  });

  it('rolls the date forward at masjid midnight, not UTC midnight', () => {
    // 18:30 UTC is exactly 00:00 the next day in India.
    expect(getLocalDate(new Date('2026-12-03T18:29:59Z'))).toBe('2026-12-03');
    expect(getLocalDate(new Date('2026-12-03T18:30:00Z'))).toBe('2026-12-04');
  });

  it('reports midnight as hour 0', () => {
    expect(getZonedParts(new Date('2026-12-03T18:30:00Z')).hour).toBe(0);
  });

  it('supports other IANA zones, including DST', () => {
    // New York is UTC-4 in July and UTC-5 in January.
    expect(getZonedParts(new Date('2026-07-01T12:00:00Z'), 'America/New_York').hour).toBe(8);
    expect(getZonedParts(new Date('2026-01-01T12:00:00Z'), 'America/New_York').hour).toBe(7);
  });
});

describe('zonedDateTimeToInstant', () => {
  it('converts a masjid wall-clock time to the correct instant', () => {
    expect(zonedDateTimeToInstant('2026-12-03', '05:45')?.toISOString()).toBe(
      '2026-12-03T00:15:00.000Z',
    );
    expect(zonedDateTimeToInstant('2026-12-03', '19:30:00')?.toISOString()).toBe(
      '2026-12-03T14:00:00.000Z',
    );
  });

  it('does not treat the wall-clock time as UTC', () => {
    const instant = zonedDateTimeToInstant('2026-12-03', '05:15');
    expect(instant?.toISOString()).not.toBe('2026-12-03T05:15:00.000Z');
  });

  it('handles times early in the day that fall on the previous UTC date', () => {
    expect(zonedDateTimeToInstant('2026-12-04', '00:10')?.toISOString()).toBe(
      '2026-12-03T18:40:00.000Z',
    );
  });

  it('round-trips with getZonedParts', () => {
    const instant = zonedDateTimeToInstant('2026-03-15', '13:20:30');
    expect(instant).not.toBeNull();
    expect(getZonedParts(instant as Date)).toMatchObject({
      date: '2026-03-15',
      hour: 13,
      minute: 20,
      second: 30,
    });
  });

  it('stays correct across a DST change in a zone that has one', () => {
    expect(zonedDateTimeToInstant('2026-07-01', '08:00', 'America/New_York')?.toISOString()).toBe(
      '2026-07-01T12:00:00.000Z',
    );
    expect(zonedDateTimeToInstant('2026-01-01', '07:00', 'America/New_York')?.toISOString()).toBe(
      '2026-01-01T12:00:00.000Z',
    );
  });

  it('returns null for invalid input', () => {
    expect(zonedDateTimeToInstant('2026-12-03', '25:00')).toBeNull();
    expect(zonedDateTimeToInstant('2026-12-03', 'soon')).toBeNull();
    expect(zonedDateTimeToInstant('2026-02-30', '05:00')).toBeNull();
  });

  it('gives the same answer when the device is in a different timezone', () => {
    const original = process.env.TZ;
    try {
      process.env.TZ = 'America/Los_Angeles';
      expect(zonedDateTimeToInstant('2026-12-03', '05:45')?.toISOString()).toBe(
        '2026-12-03T00:15:00.000Z',
      );
      expect(getLocalDate(new Date('2026-12-03T18:30:00Z'))).toBe('2026-12-04');
    } finally {
      if (original === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = original;
      }
    }
  });
});

describe('resolveTimeZone', () => {
  it('keeps a valid zone and falls back to the masjid zone otherwise', () => {
    expect(resolveTimeZone('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(resolveTimeZone('America/New_York')).toBe('America/New_York');
    expect(resolveTimeZone('Not/AZone')).toBe('Asia/Kolkata');
    expect(resolveTimeZone('')).toBe('Asia/Kolkata');
    expect(resolveTimeZone(null)).toBe('Asia/Kolkata');
  });
});

describe('calendar helpers', () => {
  it('validates local dates', () => {
    expect(isValidLocalDate('2026-12-04')).toBe(true);
    expect(isValidLocalDate('2028-02-29')).toBe(true);
    expect(isValidLocalDate('2026-02-29')).toBe(false);
    expect(isValidLocalDate('2026-13-01')).toBe(false);
    expect(isValidLocalDate('04-12-2026')).toBe(false);
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-04', 7)).toBe('2026-12-11');
  });

  it('knows the weekday of a calendar date', () => {
    expect(getWeekday('2026-11-30')).toBe(1);
    expect(isFriday('2026-12-04')).toBe(true);
    expect(isFriday('2026-12-03')).toBe(false);
    expect(isFriday('2026-12-05')).toBe(false);
  });

  it('counts days between dates', () => {
    expect(daysBetween('2026-12-01', '2026-12-04')).toBe(3);
    expect(daysBetween('2026-12-04', '2026-12-01')).toBe(-3);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('time formatting', () => {
  it('parses HH:mm and HH:mm:ss', () => {
    expect(parseLocalTime('05:15')).toEqual({ hour: 5, minute: 15, second: 0 });
    expect(parseLocalTime('23:59:59')).toEqual({ hour: 23, minute: 59, second: 59 });
  });

  it('rejects malformed times', () => {
    expect(parseLocalTime('24:00')).toBeNull();
    expect(parseLocalTime('5:15')).toBeNull();
    expect(parseLocalTime('')).toBeNull();
    expect(parseLocalTime(null)).toBeNull();
  });

  it('formats 12-hour times', () => {
    expect(formatTime12h('05:15:00')).toBe('5:15 AM');
    expect(formatTime12h('00:05')).toBe('12:05 AM');
    expect(formatTime12h('12:00')).toBe('12:00 PM');
    expect(formatTime12h('19:30')).toBe('7:30 PM');
    expect(formatTime12h(null)).toBeNull();
  });

  it('formats dates', () => {
    expect(formatLongDate('2026-12-04')).toBe('Friday, 4 December 2026');
    expect(formatShortDate('2026-12-04')).toBe('4 Dec');
  });
});
