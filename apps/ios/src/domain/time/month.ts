import { getMonthName, getWeekday, isValidLocalDate, type LocalDate } from './zoned';

/** A calendar month as `YYYY-MM`. */
export type LocalMonth = string;

/** Column headings for a week that starts on Sunday. */
export const WEEKDAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function splitMonth(month: LocalMonth): { year: number; month: number } {
  if (!isValidMonth(month)) {
    throw new Error(`Invalid month "${month}"`);
  }
  return { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) };
}

export function isValidMonth(value: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

/** `2026-12-04` → `2026-12`. */
export function getMonthOf(date: LocalDate): LocalMonth {
  if (!isValidLocalDate(date)) {
    throw new Error(`Invalid local date "${date}"`);
  }
  return date.slice(0, 7);
}

/** Adds whole months, crossing year boundaries. */
export function addMonths(month: LocalMonth, count: number): LocalMonth {
  const parts = splitMonth(month);
  const index = parts.year * 12 + (parts.month - 1) + count;
  return `${Math.floor(index / 12)}-${pad2((index % 12) + 1)}`;
}

export function getDaysInMonth(month: LocalMonth): number {
  const parts = splitMonth(month);
  return new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate();
}

/** Every date of the month, in order. */
export function listMonthDates(month: LocalMonth): LocalDate[] {
  const total = getDaysInMonth(month);
  return Array.from({ length: total }, (_, index) => `${month}-${pad2(index + 1)}`);
}

/**
 * The month laid out in weeks that start on Sunday. Cells outside the month
 * are null, and every week has exactly seven cells.
 */
export function buildMonthGrid(month: LocalMonth): (LocalDate | null)[][] {
  const dates = listMonthDates(month);
  const first = dates[0];
  const cells: (LocalDate | null)[] = [];
  if (first) {
    for (let blank = 0; blank < getWeekday(first); blank += 1) {
      cells.push(null);
    }
  }
  cells.push(...dates);
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  const weeks: (LocalDate | null)[][] = [];
  for (let start = 0; start < cells.length; start += 7) {
    weeks.push(cells.slice(start, start + 7));
  }
  return weeks;
}

/** `2026-12` → `December 2026`. */
export function formatMonthTitle(month: LocalMonth): string {
  const parts = splitMonth(month);
  return `${getMonthName(parts.month)} ${parts.year}`;
}
