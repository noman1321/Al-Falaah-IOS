/**
 * Hijri date display.
 *
 * The base value is the Umm al-Qura calendar. The committee can shift it by a
 * whole number of days (local moon sighting) and can set any single date by
 * hand. The result is a display label, not a ruling: the committee's own
 * entry always wins.
 */

import type { HijriDate } from '@/domain/prayer/types';
import { addDays, isValidLocalDate, type LocalDate } from '@/domain/time/zoned';

import { formatHijriDate, getHijriMonthName } from './months';
import { FIRST_HIJRI_YEAR, MONTH_STARTS } from './umm-al-qura-table';

export interface HijriParts {
  year: number;
  month: number;
  day: number;
}

const MS_PER_DAY = 86_400_000;
/** Reduced Julian Day number of 1 January 1970. */
const RJD_OF_UNIX_EPOCH = 40_588;

/**
 * The Umm al-Qura date of a Gregorian calendar date. Null for a date that is
 * not valid or lies outside the published tables (August 1924 to November 2077).
 */
export function gregorianToHijri(date: LocalDate): HijriParts | null {
  if (!isValidLocalDate(date)) {
    return null;
  }
  const utc = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
  const rjd = Math.round(utc / MS_PER_DAY) + RJD_OF_UNIX_EPOCH;

  const lastIndex = MONTH_STARTS.length - 1;
  const first = MONTH_STARTS[0];
  const end = MONTH_STARTS[lastIndex];
  if (first === undefined || end === undefined || rjd < first || rjd >= end) {
    return null;
  }

  // The last month that starts on or before the date.
  let low = 0;
  let high = lastIndex - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((MONTH_STARTS[middle] ?? Infinity) <= rjd) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const start = MONTH_STARTS[low];
  if (start === undefined) {
    return null;
  }
  return {
    year: FIRST_HIJRI_YEAR + Math.floor(low / 12),
    month: (low % 12) + 1,
    day: rjd - start + 1,
  };
}

function build(parts: HijriParts, isOverride: boolean): HijriDate | null {
  const monthName = getHijriMonthName(parts.month);
  if (
    !monthName ||
    !Number.isInteger(parts.year) ||
    !Number.isInteger(parts.day) ||
    parts.day < 1 ||
    parts.day > 30
  ) {
    return null;
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    monthName,
    label: formatHijriDate(parts.day, parts.month, parts.year),
    isOverride,
  };
}

/**
 * The Hijri date to show for a Gregorian date: the committee's own entry for
 * that date when there is one, otherwise the Umm al-Qura date shifted by the
 * committee's adjustment. Null when it cannot be worked out.
 */
export function resolveHijriDate(
  date: LocalDate,
  adjustmentDays: number = 0,
  override: HijriParts | null = null,
): HijriDate | null {
  if (override) {
    const fixed = build(override, true);
    if (fixed) {
      return fixed;
    }
  }
  if (!isValidLocalDate(date)) {
    return null;
  }
  const shift = Number.isInteger(adjustmentDays) ? adjustmentDays : 0;
  const parts = gregorianToHijri(addDays(date, shift));
  return parts ? build(parts, false) : null;
}
