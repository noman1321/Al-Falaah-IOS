import {
  MASJID_TIMEZONE,
  getLocalDate,
  zonedDateTimeToInstant,
  type LocalDate,
  type LocalTime,
} from '@/domain/time/zoned';

import { buildDayRows } from './day-rows';
import type { DaySchedule, JumaSlotNumber, PrayerName } from './types';

export interface JamaatCandidate {
  /** Unique per date, for example `2026-12-04:juma-1`. */
  id: string;
  /** Key of the matching row from `buildDayRows`, for example `juma-1`. */
  rowKey: string;
  kind: 'prayer' | 'juma';
  prayer: PrayerName | null;
  jumaSlot: JumaSlotNumber | null;
  label: string;
  date: LocalDate;
  azaanTime: LocalTime | null;
  jamaatTime: LocalTime;
  qazaTime: LocalTime | null;
  /** The real instant of the Jama'at. */
  at: Date;
}

/**
 * Every Jama'at that has a valid published time, in time order.
 * This is the single place that turns published schedules into Jama'at
 * instants; the Friday Juma rule comes from `buildDayRows`.
 */
export function listJamaatCandidates(
  days: readonly DaySchedule[],
  timeZone: string = MASJID_TIMEZONE,
): JamaatCandidate[] {
  const candidates: JamaatCandidate[] = [];
  const seenDates = new Set<LocalDate>();

  for (const day of days) {
    if (seenDates.has(day.date)) {
      continue;
    }
    seenDates.add(day.date);

    for (const row of buildDayRows(day.date, day)) {
      if (row.kind === 'juma-missing' || row.jamaatTime === null) {
        continue;
      }
      const at = zonedDateTimeToInstant(day.date, row.jamaatTime, timeZone);
      if (!at) {
        continue;
      }
      candidates.push({
        id: `${day.date}:${row.key}`,
        rowKey: row.key,
        kind: row.kind,
        prayer: row.kind === 'prayer' ? row.prayer : null,
        jumaSlot: row.kind === 'juma' ? row.slot : null,
        label: row.label,
        date: day.date,
        azaanTime: row.azaanTime,
        jamaatTime: row.jamaatTime,
        qazaTime: row.qazaTime,
        at,
      });
    }
  }

  return candidates.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * The next Jama'at strictly after `now`, or null when no published schedule
 * contains one. Call again whenever the schedule changes or the app resumes.
 */
export function getNextJamaat(
  days: readonly DaySchedule[],
  now: Date,
  timeZone: string = MASJID_TIMEZONE,
): JamaatCandidate | null {
  const nowMs = now.getTime();
  return listJamaatCandidates(days, timeZone).find((c) => c.at.getTime() > nowMs) ?? null;
}

/** The published schedule for the masjid's current calendar date, if any. */
export function getTodaySchedule(
  days: readonly DaySchedule[],
  now: Date,
  timeZone: string = MASJID_TIMEZONE,
): DaySchedule | null {
  const today = getLocalDate(now, timeZone);
  return days.find((day) => day.date === today) ?? null;
}
