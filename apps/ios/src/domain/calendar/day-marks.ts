/**
 * Decides how a day is highlighted in the month calendar and how its events
 * are grouped when the day is opened.
 */

import { isFriday, type LocalDate } from '@/domain/time/zoned';

export type EventCategory = 'islamic' | 'masjid';

/** What a day's background colour stands for. */
export type DayMark = EventCategory | 'juma';

/** The order used everywhere two kinds meet: Islamic events before masjid events. */
export const EVENT_CATEGORY_ORDER: readonly EventCategory[] = ['islamic', 'masjid'];

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  islamic: 'Islamic event',
  masjid: 'Masjid event',
};

export const EVENT_CATEGORY_HEADINGS: Record<EventCategory, string> = {
  islamic: 'Islamic events',
  masjid: 'Masjid events',
};

interface Categorised {
  category: EventCategory;
}

/** The kinds of event on a day, without repeats, in display order. */
export function getEventCategories(events: readonly Categorised[]): EventCategory[] {
  return EVENT_CATEGORY_ORDER.filter((category) => events.some((event) => event.category === category));
}

/**
 * The one highlight a day gets. An event outranks Juma, because every Friday
 * is already recognisable by its column, and an Islamic event outranks a
 * masjid event. A day with both still shows a dot for each.
 */
export function getDayMark(date: LocalDate, events: readonly Categorised[]): DayMark | null {
  const [first] = getEventCategories(events);
  if (first) {
    return first;
  }
  return isFriday(date) ? 'juma' : null;
}

/** Spoken summary of a day's highlights, for VoiceOver. Null when there is nothing to say. */
export function describeDayMarks(date: LocalDate, events: readonly Categorised[]): string | null {
  const parts: string[] = [];
  if (isFriday(date)) {
    parts.push('Juma');
  }
  for (const category of EVENT_CATEGORY_ORDER) {
    const count = events.filter((event) => event.category === category).length;
    if (count === 1) {
      parts.push(`1 ${EVENT_CATEGORY_LABELS[category]}`);
    } else if (count > 1) {
      parts.push(`${count} ${EVENT_CATEGORY_HEADINGS[category]}`);
    }
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

export interface EventGroup<T> {
  category: EventCategory;
  heading: string;
  events: T[];
}

/** Events split by kind, Islamic first. Kinds with no event are left out. */
export function groupEventsByCategory<T extends Categorised>(events: readonly T[]): EventGroup<T>[] {
  return getEventCategories(events).map((category) => ({
    category,
    heading: EVENT_CATEGORY_HEADINGS[category],
    events: events.filter((event) => event.category === category),
  }));
}
