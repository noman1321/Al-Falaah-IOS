/**
 * Pure conversions between what the backend sends, what an admin types into a
 * form, and what is sent back. Nothing here decides what is valid in the
 * masjid's eyes: the backend validates every value again.
 */

import type {
  JumaSlotInput,
  PeriodInput,
  PrayerTimingInput,
  RamadanDayInput,
} from '@/data/admin/admin-dto';
import {
  PERIOD_LABELS,
  PERIOD_NAMES,
  PRAYER_LABELS,
  PRAYER_NAMES,
  type PeriodName,
  type PrayerName,
} from '@/domain/prayer/types';
import { addDays, daysBetween, isValidLocalDate, type LocalDate } from '@/domain/time/zoned';

import { readOptionalTime, toTimeInput } from './time-input';

export type FormResult<T> = { ok: true; value: T } | { ok: false; message: string };

function invalidTime(what: string): FormResult<never> {
  return { ok: false, message: `${what}: enter the hours and minutes, such as 05:15, and choose AM or PM.` };
}

/** Empty or whitespace-only text becomes null; anything else is trimmed. */
export function textOrNull(text: string): string | null {
  const trimmed = text.trim();
  return trimmed ? trimmed : null;
}

// ---------------------------------------------------------------- prayers

export interface PrayerRowForm {
  azaan: string;
  jamaat: string;
  qaza: string;
}

export type PrayerForm = Record<PrayerName, PrayerRowForm>;

/** Starts the form from the draft where one exists, otherwise from what is published. */
export function buildPrayerForm(draft: PrayerTimingInput[], published: PrayerTimingInput[]): PrayerForm {
  const form = {} as PrayerForm;
  for (const prayer of PRAYER_NAMES) {
    const source =
      draft.find((row) => row.prayer_name === prayer) ?? published.find((row) => row.prayer_name === prayer);
    form[prayer] = {
      azaan: toTimeInput(source?.azaan_time),
      jamaat: toTimeInput(source?.jamaat_time),
      qaza: toTimeInput(source?.qaza_time),
    };
  }
  return form;
}

/**
 * Reads the prayer form. A prayer is sent when it has at least one time, or
 * when it is listed in `existing` (so clearing a saved prayer is sent too).
 */
export function readPrayerForm(form: PrayerForm, existing: readonly PrayerName[]): FormResult<PrayerTimingInput[]> {
  const prayers: PrayerTimingInput[] = [];
  for (const prayer of PRAYER_NAMES) {
    const row = form[prayer];
    const azaan = readOptionalTime(row.azaan);
    const jamaat = readOptionalTime(row.jamaat);
    const qaza = readOptionalTime(row.qaza);
    if (azaan === undefined) {
      return invalidTime(`${PRAYER_LABELS[prayer]} Azaan`);
    }
    if (jamaat === undefined) {
      return invalidTime(`${PRAYER_LABELS[prayer]} Jama'at`);
    }
    if (qaza === undefined) {
      return invalidTime(`${PRAYER_LABELS[prayer]} Qaza`);
    }
    if (azaan !== null || jamaat !== null || qaza !== null || existing.includes(prayer)) {
      prayers.push({ prayer_name: prayer, azaan_time: azaan, jamaat_time: jamaat, qaza_time: qaza });
    }
  }
  if (prayers.length === 0) {
    return { ok: false, message: 'Enter at least one time before saving.' };
  }
  return { ok: true, value: prayers };
}

// ---------------------------------------------------------------- juma

export interface JumaSlotForm {
  azaan: string;
  jamaat: string;
}

export interface JumaForm {
  first: JumaSlotForm;
  second: JumaSlotForm;
}

export function buildJumaForm(slots: { slot_number: number; azaan_time: string | null; jamaat_time: string }[]): JumaForm {
  const read = (slotNumber: number): JumaSlotForm => {
    const slot = slots.find((item) => item.slot_number === slotNumber);
    return { azaan: toTimeInput(slot?.azaan_time), jamaat: toTimeInput(slot?.jamaat_time) };
  };
  return { first: read(1), second: read(2) };
}

/** Juma 1 is required. Juma 2 is sent only when its Jama'at time is filled in. */
export function readJumaForm(form: JumaForm): FormResult<JumaSlotInput[]> {
  const slots: JumaSlotInput[] = [];
  const entries: [1 | 2, JumaSlotForm][] = [
    [1, form.first],
    [2, form.second],
  ];
  for (const [slotNumber, slot] of entries) {
    const azaan = readOptionalTime(slot.azaan);
    const jamaat = readOptionalTime(slot.jamaat);
    if (azaan === undefined) {
      return invalidTime(`Juma ${slotNumber} Azaan`);
    }
    if (jamaat === undefined) {
      return invalidTime(`Juma ${slotNumber} Jama'at`);
    }
    if (jamaat === null) {
      if (slotNumber === 1) {
        return { ok: false, message: "Juma 1 Jama'at time is required." };
      }
      if (azaan !== null) {
        return { ok: false, message: "Juma 2 has an Azaan time but no Jama'at time." };
      }
      continue;
    }
    slots.push({ slot_number: slotNumber, azaan_time: azaan, jamaat_time: jamaat });
  }
  return { ok: true, value: slots };
}

// ---------------------------------------------------------------- periods

export interface PeriodRowForm {
  start: string;
  end: string;
  description: string;
}

export type PeriodForm = Record<PeriodName, PeriodRowForm>;

export function buildPeriodForm(draft: PeriodInput[], published: PeriodInput[]): PeriodForm {
  // A saved draft is the complete set for the day, so it is not mixed with published rows.
  const source = draft.length > 0 ? draft : published;
  const form = {} as PeriodForm;
  for (const period of PERIOD_NAMES) {
    const row = source.find((item) => item.period_name === period);
    form[period] = {
      start: toTimeInput(row?.start_time),
      end: toTimeInput(row?.end_time),
      description: row?.description ?? '',
    };
  }
  return form;
}

/** A period is sent when it has a start time. The set sent replaces the day's draft. */
export function readPeriodForm(form: PeriodForm): FormResult<PeriodInput[]> {
  const periods: PeriodInput[] = [];
  for (const period of PERIOD_NAMES) {
    const row = form[period];
    const start = readOptionalTime(row.start);
    const end = readOptionalTime(row.end);
    if (start === undefined) {
      return invalidTime(`${PERIOD_LABELS[period]} start`);
    }
    if (end === undefined) {
      return invalidTime(`${PERIOD_LABELS[period]} end`);
    }
    if (start === null) {
      if (end !== null || row.description.trim()) {
        return { ok: false, message: `${PERIOD_LABELS[period]}: add a start time, or clear the other fields.` };
      }
      continue;
    }
    periods.push({
      period_name: period,
      start_time: start,
      end_time: end,
      description: textOrNull(row.description),
    });
  }
  if (periods.length === 0) {
    return { ok: false, message: 'Enter at least one period before saving.' };
  }
  return { ok: true, value: periods };
}

// ---------------------------------------------------------------- ramadan

export interface RamadanRowForm {
  ramadanDay: number;
  date: LocalDate;
  sehri: string;
  iftar: string;
}

export function buildRamadanForm(
  days: { ramadan_day: number; gregorian_date: string; sehri_end_time: string; iftar_time: string }[],
): RamadanRowForm[] {
  return [...days]
    .sort((a, b) => a.ramadan_day - b.ramadan_day)
    .map((day) => ({
      ramadanDay: day.ramadan_day,
      date: day.gregorian_date,
      sehri: toTimeInput(day.sehri_end_time),
      iftar: toTimeInput(day.iftar_time),
    }));
}

/**
 * Lays out consecutive days from the first day of Ramadan, keeping any times
 * already typed for the same Ramadan day number.
 */
export function layoutRamadanDays(
  firstDay: LocalDate,
  dayCount: number,
  current: RamadanRowForm[],
): RamadanRowForm[] {
  if (!isValidLocalDate(firstDay)) {
    return current;
  }
  const count = Math.max(1, Math.min(30, Math.trunc(dayCount)));
  return Array.from({ length: count }, (_, index) => {
    const ramadanDay = index + 1;
    const existing = current.find((row) => row.ramadanDay === ramadanDay);
    return {
      ramadanDay,
      date: addDays(firstDay, index),
      sehri: existing?.sehri ?? '',
      iftar: existing?.iftar ?? '',
    };
  });
}

/** Every listed day needs both times; the list replaces the whole draft timetable. */
export function readRamadanForm(rows: RamadanRowForm[]): FormResult<RamadanDayInput[]> {
  if (rows.length === 0) {
    return { ok: false, message: 'Set the first day of Ramadan to create the timetable.' };
  }
  const days: RamadanDayInput[] = [];
  for (const row of rows) {
    const sehri = readOptionalTime(row.sehri);
    const iftar = readOptionalTime(row.iftar);
    if (sehri === undefined || sehri === null) {
      return invalidTime(`Day ${row.ramadanDay} Sehri end`);
    }
    if (iftar === undefined || iftar === null) {
      return invalidTime(`Day ${row.ramadanDay} Iftar`);
    }
    days.push({
      ramadan_day: row.ramadanDay,
      gregorian_date: row.date,
      sehri_end_time: sehri,
      iftar_time: iftar,
    });
  }
  return { ok: true, value: days };
}

// ---------------------------------------------------------------- date ranges

/** The backend accepts at most this many days in one range request. */
export const MAX_RANGE_DAYS = 62;

/** Returns the problem with a date range, or null when it can be sent. */
export function checkRange(from: LocalDate | null, to: LocalDate | null): string | null {
  if (!from || !to) {
    return 'Choose the first and the last date.';
  }
  const span = daysBetween(from, to) + 1;
  if (span < 1) {
    return 'The last date must be on or after the first date.';
  }
  if (span > MAX_RANGE_DAYS) {
    return `Choose at most ${MAX_RANGE_DAYS} days at a time.`;
  }
  return null;
}

// ---------------------------------------------------------------- numbers

/** Reads a whole number within a range, or null when the text is not one. */
export function readInteger(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return value >= min && value <= max ? value : null;
}

/** Reads a decimal number within a range, or null when the text is not one. */
export function readDecimal(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
}
