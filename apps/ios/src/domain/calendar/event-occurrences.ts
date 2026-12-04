import type { LocalDate } from '@/domain/time/zoned';

/**
 * How the committee dated an event: either one Gregorian date, or a Hijri
 * month and day that comes round every Hijri year.
 */
export interface EventDating {
  gregorianDate: LocalDate | null;
  hijriMonth: number | null;
  hijriDay: number | null;
}

export interface EventOccurrence<T> {
  event: T;
  date: LocalDate;
}

/**
 * The dates, among `dates`, on which each event falls.
 *
 * An event with a Gregorian date falls on that date only. An event with a
 * Hijri date falls on every listed date whose Hijri date (as the masjid shows
 * it, including the committee's adjustment and overrides) has the same month
 * and day.
 *
 * The result is ordered by date, then by the order the events were given in.
 */
export function expandEventOccurrences<T extends EventDating>(
  events: readonly T[],
  dates: readonly LocalDate[],
  hijriOf: (date: LocalDate) => { month: number; day: number } | null,
): EventOccurrence<T>[] {
  const listed = new Set(dates);
  const needsHijri = events.some((event) => event.gregorianDate === null && event.hijriMonth !== null);

  const datesByHijri = new Map<string, LocalDate[]>();
  if (needsHijri) {
    for (const date of dates) {
      const hijri = hijriOf(date);
      if (hijri) {
        const key = `${hijri.month}-${hijri.day}`;
        const matching = datesByHijri.get(key);
        if (matching) {
          matching.push(date);
        } else {
          datesByHijri.set(key, [date]);
        }
      }
    }
  }

  const occurrences: (EventOccurrence<T> & { order: number })[] = [];
  events.forEach((event, order) => {
    if (event.gregorianDate !== null) {
      if (listed.has(event.gregorianDate)) {
        occurrences.push({ event, date: event.gregorianDate, order });
      }
      return;
    }
    if (event.hijriMonth === null || event.hijriDay === null) {
      return;
    }
    for (const date of datesByHijri.get(`${event.hijriMonth}-${event.hijriDay}`) ?? []) {
      occurrences.push({ event, date, order });
    }
  });

  occurrences.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  return occurrences.map(({ event, date }) => ({ event, date }));
}
