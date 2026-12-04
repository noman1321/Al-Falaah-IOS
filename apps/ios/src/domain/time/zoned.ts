/**
 * Masjid timetable values are wall-clock dates and times in the masjid timezone.
 * These helpers convert between those values and real instants without ever
 * using the phone's own timezone.
 */

/** Calendar date in the masjid timezone, `YYYY-MM-DD`. */
export type LocalDate = string;
/** Wall-clock time in the masjid timezone, `HH:mm` or `HH:mm:ss`. */
export type LocalTime = string;

export const MASJID_TIMEZONE = 'Asia/Kolkata';

/**
 * Fixed offsets (minutes east of UTC) used only if the JavaScript engine cannot
 * resolve the IANA zone through Intl. India has a single zone with no DST.
 */
const FIXED_OFFSET_FALLBACK_MINUTES: Record<string, number> = {
  'Asia/Kolkata': 330,
};

export interface ZonedParts {
  date: LocalDate;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
}

export interface TimeParts {
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function toLocalDate(year: number, month: number, day: number): LocalDate {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds (east is positive). */
function getOffsetMs(instant: Date, timeZone: string): number {
  try {
    const parts = getFormatter(timeZone).formatToParts(instant);
    const read = (type: Intl.DateTimeFormatPartTypes): number => {
      const part = parts.find((p) => p.type === type);
      if (!part) {
        throw new Error(`Missing ${type}`);
      }
      const value = Number(part.value);
      if (!Number.isFinite(value)) {
        throw new Error(`Invalid ${type}`);
      }
      return value;
    };
    // Some engines report midnight as hour 24 even with h23.
    const hour = read('hour') % 24;
    const asUtc = Date.UTC(
      read('year'),
      read('month') - 1,
      read('day'),
      hour,
      read('minute'),
      read('second'),
    );
    const instantSeconds = Math.floor(instant.getTime() / 1000) * 1000;
    return asUtc - instantSeconds;
  } catch (error) {
    const fallback = FIXED_OFFSET_FALLBACK_MINUTES[timeZone];
    if (fallback === undefined) {
      throw new Error(`Cannot resolve timezone "${timeZone}": ${String(error)}`);
    }
    return fallback * 60_000;
  }
}

/** The given IANA zone when the engine knows it, otherwise the masjid default. */
export function resolveTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone) {
    return MASJID_TIMEZONE;
  }
  try {
    getFormatter(timeZone);
    return timeZone;
  } catch {
    return MASJID_TIMEZONE;
  }
}

/** Wall-clock date and time in `timeZone` at `instant`. */
export function getZonedParts(instant: Date, timeZone: string = MASJID_TIMEZONE): ZonedParts {
  const shifted = new Date(instant.getTime() + getOffsetMs(instant, timeZone));
  return {
    date: toLocalDate(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate()),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    weekday: shifted.getUTCDay(),
  };
}

/** Today's calendar date in the masjid timezone. */
export function getLocalDate(instant: Date, timeZone: string = MASJID_TIMEZONE): LocalDate {
  return getZonedParts(instant, timeZone).date;
}

export function isValidLocalDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day
  );
}

function splitLocalDate(date: LocalDate): { year: number; month: number; day: number } {
  if (!isValidLocalDate(date)) {
    throw new Error(`Invalid local date "${date}"`);
  }
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

/** Parses `HH:mm` or `HH:mm:ss`. Returns null for anything else. */
export function parseLocalTime(time: string | null | undefined): TimeParts | null {
  if (!time) {
    return null;
  }
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] === undefined ? 0 : Number(match[3]);
  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  return { hour, minute, second };
}

/** The real instant of a masjid wall-clock date and time. Returns null if the time is invalid. */
export function zonedDateTimeToInstant(
  date: LocalDate,
  time: LocalTime,
  timeZone: string = MASJID_TIMEZONE,
): Date | null {
  const parts = parseLocalTime(time);
  if (!parts || !isValidLocalDate(date)) {
    return null;
  }
  const { year, month, day } = splitLocalDate(date);
  const wallAsUtc = Date.UTC(year, month - 1, day, parts.hour, parts.minute, parts.second);
  const firstGuess = wallAsUtc - getOffsetMs(new Date(wallAsUtc), timeZone);
  // Re-resolve at the guessed instant so zones with DST transitions stay correct.
  const corrected = wallAsUtc - getOffsetMs(new Date(firstGuess), timeZone);
  return new Date(corrected);
}

/** Adds whole calendar days to a local date. */
export function addDays(date: LocalDate, days: number): LocalDate {
  const { year, month, day } = splitLocalDate(date);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return toLocalDate(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/** Day of week of a calendar date: 0 = Sunday … 6 = Saturday. */
export function getWeekday(date: LocalDate): number {
  const { year, month, day } = splitLocalDate(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function isFriday(date: LocalDate): boolean {
  return getWeekday(date) === 5;
}

/** Number of whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  const a = splitLocalDate(from);
  const b = splitLocalDate(to);
  const ms = Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day);
  return Math.round(ms / 86_400_000);
}

/** `05:15:00` → `5:15 AM`. Returns null if the time is invalid. */
export function formatTime12h(time: string | null | undefined): string | null {
  const parts = parseLocalTime(time);
  if (!parts) {
    return null;
  }
  const suffix = parts.hour < 12 ? 'AM' : 'PM';
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  return `${hour12}:${pad2(parts.minute)} ${suffix}`;
}

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function getWeekdayName(date: LocalDate): string {
  return WEEKDAY_NAMES[getWeekday(date)] ?? '';
}

export function getMonthName(month: number): string {
  return MONTH_NAMES[month - 1] ?? '';
}

/** `2026-12-04` → `Friday, 4 December 2026`. */
export function formatLongDate(date: LocalDate): string {
  const { year, month, day } = splitLocalDate(date);
  return `${getWeekdayName(date)}, ${day} ${getMonthName(month)} ${year}`;
}

/** `2026-12-04` → `4 Dec`. */
export function formatShortDate(date: LocalDate): string {
  const { month, day } = splitLocalDate(date);
  return `${day} ${getMonthName(month).slice(0, 3)}`;
}

/**
 * An instant as masjid wall-clock text: `4 Dec 2026, 6:05 PM`.
 * Accepts a Date or an ISO timestamp; returns null when it cannot be read.
 */
export function formatInstant(instant: Date | string, timeZone: string = MASJID_TIMEZONE): string | null {
  const value = typeof instant === 'string' ? new Date(instant) : instant;
  if (Number.isNaN(value.getTime())) {
    return null;
  }
  const parts = getZonedParts(value, timeZone);
  const time = formatTime12h(`${pad2(parts.hour)}:${pad2(parts.minute)}`);
  return `${formatShortDate(parts.date)} ${parts.date.slice(0, 4)}, ${time}`;
}
