import { resolveHijriDate } from '@/domain/hijri/umm-al-qura';

import { expandEventOccurrences, type EventDating } from '../event-occurrences';

interface TestEvent extends EventDating {
  title: string;
}

function dated(title: string, gregorianDate: string): TestEvent {
  return { title, gregorianDate, hijriMonth: null, hijriDay: null };
}

function hijri(title: string, hijriMonth: number, hijriDay: number): TestEvent {
  return { title, gregorianDate: null, hijriMonth, hijriDay };
}

function range(from: string, count: number): string[] {
  const start = new Date(`${from}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + index);
    return day.toISOString().slice(0, 10);
  });
}

const umalqura = (date: string) => resolveHijriDate(date);

function titles(occurrences: { event: TestEvent; date: string }[]): [string, string][] {
  return occurrences.map((item) => [item.event.title, item.date]);
}

describe('expandEventOccurrences', () => {
  // 25 November to 4 December 2026.
  const dates = range('2026-11-25', 10);

  it('puts a Gregorian-dated event on its date when the date is listed', () => {
    const result = expandEventOccurrences([dated('In range', '2026-12-02')], dates, umalqura);
    expect(titles(result)).toEqual([['In range', '2026-12-02']]);
  });

  it('leaves out a Gregorian-dated event outside the listed dates', () => {
    const result = expandEventOccurrences(
      [dated('Before', '2026-11-24'), dated('After', '2026-12-05')],
      dates,
      umalqura,
    );
    expect(result).toEqual([]);
  });

  it('puts a Hijri-dated event on the matching Gregorian date', () => {
    // 20 Jumada al-Thani 1448 falls on 30 November 2026 with no adjustment.
    const result = expandEventOccurrences([hijri('Hijri event', 6, 20)], dates, umalqura);
    expect(titles(result)).toEqual([['Hijri event', '2026-11-30']]);
  });

  it('moves a Hijri-dated event with the committee adjustment', () => {
    const result = expandEventOccurrences([hijri('Hijri event', 6, 20)], dates, (date) =>
      resolveHijriDate(date, -1),
    );
    expect(titles(result)).toEqual([['Hijri event', '2026-12-01']]);
  });

  it('follows a committee override for a single date', () => {
    const result = expandEventOccurrences([hijri('Hijri event', 6, 25)], dates, (date) =>
      resolveHijriDate(date, 0, date === '2026-11-26' ? { year: 1448, month: 6, day: 25 } : null),
    );
    // 26 November by override, and 5 December would be the calculated date but is not listed.
    expect(titles(result)).toEqual([['Hijri event', '2026-11-26']]);
  });

  it('repeats a Hijri-dated event every Hijri year', () => {
    // 1 Ramadan: 18 February 2026 and 8 February 2027.
    const twoYears = range('2026-02-01', 400);
    const result = expandEventOccurrences([hijri('First fast', 9, 1)], twoYears, umalqura);
    expect(titles(result)).toEqual([
      ['First fast', '2026-02-18'],
      ['First fast', '2027-02-08'],
    ]);
  });

  it('leaves out a Hijri-dated event that does not fall in the listed dates', () => {
    expect(expandEventOccurrences([hijri('Eid', 10, 1)], dates, umalqura)).toEqual([]);
  });

  it('orders by date, then keeps the order the events were given in', () => {
    const result = expandEventOccurrences(
      [dated('B later', '2026-12-02'), hijri('A hijri', 6, 20), dated('C same day', '2026-12-02')],
      dates,
      umalqura,
    );
    expect(titles(result)).toEqual([
      ['A hijri', '2026-11-30'],
      ['B later', '2026-12-02'],
      ['C same day', '2026-12-02'],
    ]);
  });

  it('skips an event with no usable date and dates with no Hijri date', () => {
    const broken: TestEvent = { title: 'Broken', gregorianDate: null, hijriMonth: 6, hijriDay: null };
    expect(expandEventOccurrences([broken], dates, umalqura)).toEqual([]);
    expect(expandEventOccurrences([hijri('Hijri event', 6, 20)], dates, () => null)).toEqual([]);
  });

  it('does not ask for Hijri dates when no event needs them', () => {
    let asked = 0;
    expandEventOccurrences([dated('In range', '2026-12-02')], dates, (date) => {
      asked += 1;
      return umalqura(date);
    });
    expect(asked).toBe(0);
  });
});
