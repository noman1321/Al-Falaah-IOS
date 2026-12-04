import { listMonthDates, type LocalMonth } from '@/domain/time/month';
import type { LocalDate } from '@/domain/time/zoned';

import type { CalendarDay, CalendarMonth, ContentSnapshot } from './models';

/**
 * What is already known about a month from the cached snapshot: Hijri labels
 * for the days it covers and the events inside its range. Used while the full
 * month loads, when offline, and for development sample data.
 */
export function buildCalendarFromSnapshot(
  month: LocalMonth,
  snapshot: ContentSnapshot,
): Map<LocalDate, CalendarDay> {
  const result = new Map<LocalDate, CalendarDay>();
  for (const date of listMonthDates(month)) {
    result.set(date, {
      date,
      hijri: snapshot.days.find((day) => day.date === date)?.hijri ?? null,
      events: snapshot.events.filter((event) => event.date === date),
    });
  }
  return result;
}

/** Overlays a fetched month on the snapshot-derived fallback. */
export function mergeCalendarMonth(
  fallback: Map<LocalDate, CalendarDay>,
  fetched: CalendarMonth | null,
): Map<LocalDate, CalendarDay> {
  if (!fetched) {
    return fallback;
  }
  const result = new Map(fallback);
  for (const day of fetched.days) {
    if (result.has(day.date)) {
      result.set(day.date, day);
    }
  }
  return result;
}
