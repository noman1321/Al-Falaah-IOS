/**
 * Builds the app's models from the published rows the database sends.
 *
 * The database sends rows; the rules live here and in `domain/`: which Juma
 * entry is in force on a Friday, the Hijri date of each day, and the dates a
 * Hijri-dated event falls on. The strict checks in `api/mappers.ts` still
 * apply, so a row that cannot be read is dropped rather than shown.
 */

import { expandEventOccurrences } from '@/domain/calendar/event-occurrences';
import { resolveHijriDate, type HijriParts } from '@/domain/hijri/umm-al-qura';
import { getJumaEffectiveDate } from '@/domain/prayer/juma-in-force';
import { PERIOD_NAMES, PRAYER_NAMES, type DaySchedule, type HijriDate } from '@/domain/prayer/types';
import { isValidMonth, listMonthDates, type LocalMonth } from '@/domain/time/month';
import { addDays, daysBetween, isFriday, isValidLocalDate, type LocalDate } from '@/domain/time/zoned';

import type { AppSettingsDto, DayScheduleDto, HijriDto, RamadanDto } from '../api/dto';
import {
  toAnnouncements,
  toDaySchedules,
  toEvents,
  toPublicConfig,
  toRamadanInfo,
} from '../api/mappers';
import { ContentError } from '../content-error';
import type { CalendarMonth, ContentSnapshot, IslamicEvent } from '../models';
import type { PublicDaysDoc, PublicSnapshotDoc } from './public-rows';

const NO_APP_SETTINGS: AppSettingsDto = {
  minimum_supported_app_version: null,
  latest_app_version: null,
  update_banner: { enabled: false, title: null, body: null, url: null },
  developer_contact: null,
};

const NO_RAMADAN: RamadanDto = { is_enabled: false, ramadan_year: null, days: [] };

type DaysDoc = PublicDaysDoc | null | undefined;

/** The rows of a list, leaving out anything that is not a row. */
function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'object' && item !== null) : [];
}

/** Every date from `from` to `to`, both included. Empty when the range cannot be read. */
export function listDates(from: LocalDate, to: LocalDate): LocalDate[] {
  if (!isValidLocalDate(from) || !isValidLocalDate(to)) {
    return [];
  }
  const count = daysBetween(from, to) + 1;
  return count > 0 ? Array.from({ length: count }, (_, index) => addDays(from, index)) : [];
}

type HijriResolver = (date: LocalDate) => HijriDate | null;

/** The Hijri date of any day, using the committee's adjustment and overrides in `doc`. */
function createHijriResolver(doc: DaysDoc): HijriResolver {
  const adjustment = doc?.hijri?.adjustment_days;
  const adjustmentDays = typeof adjustment === 'number' && Number.isInteger(adjustment) ? adjustment : 0;

  const overrides = new Map<LocalDate, HijriParts>();
  for (const row of asArray(doc?.hijri?.overrides)) {
    if (typeof row.gregorian_date === 'string') {
      overrides.set(row.gregorian_date, {
        year: row.hijri_year,
        month: row.hijri_month,
        day: row.hijri_day,
      });
    }
  }

  const resolved = new Map<LocalDate, HijriDate | null>();
  return (date) => {
    if (!resolved.has(date)) {
      resolved.set(date, resolveHijriDate(date, adjustmentDays, overrides.get(date) ?? null));
    }
    return resolved.get(date) ?? null;
  };
}

function toHijriDto(hijri: HijriDate | null): HijriDto | null {
  return hijri
    ? {
        year: hijri.year,
        month: hijri.month,
        day: hijri.day,
        month_name: hijri.monthName,
        label: hijri.label,
        is_override: hijri.isOverride,
      }
    : null;
}

/** Position of a name in the app's own order; unknown names go last. */
function orderIn(names: readonly string[], name: string): number {
  const index = names.indexOf(name);
  return index === -1 ? names.length : index;
}

function buildDays(doc: DaysDoc, from: LocalDate, to: LocalDate, hijriOf: HijriResolver): DaySchedule[] {
  const prayers = asArray(doc?.prayers);
  const periods = asArray(doc?.periods);
  const juma = asArray(doc?.juma);
  const effectiveDates = [...new Set(juma.map((row) => row.effective_date))];

  const days: DayScheduleDto[] = listDates(from, to).map((date) => {
    const friday = isFriday(date);
    const jumaEffectiveDate = getJumaEffectiveDate(effectiveDates, date);
    return {
      date,
      is_friday: friday,
      juma_replaces_dhuhr: friday,
      prayers: prayers
        .filter((row) => row.prayer_date === date)
        .sort((a, b) => orderIn(PRAYER_NAMES, a.prayer_name) - orderIn(PRAYER_NAMES, b.prayer_name)),
      juma: jumaEffectiveDate ? juma.filter((row) => row.effective_date === jumaEffectiveDate) : [],
      juma_effective_date: jumaEffectiveDate,
      periods: periods
        .filter((row) => row.period_date === date)
        .sort((a, b) => orderIn(PERIOD_NAMES, a.period_name) - orderIn(PERIOD_NAMES, b.period_name)),
      hijri: toHijriDto(hijriOf(date)),
      updated_at: null,
    };
  });
  return toDaySchedules(days);
}

function buildEventList(doc: DaysDoc, dates: readonly LocalDate[], hijriOf: HijriResolver): IslamicEvent[] {
  const rows = asArray(doc?.events).map((row) => ({
    row,
    gregorianDate: typeof row.gregorian_date === 'string' ? row.gregorian_date : null,
    hijriMonth: typeof row.hijri_month === 'number' ? row.hijri_month : null,
    hijriDay: typeof row.hijri_day === 'number' ? row.hijri_day : null,
  }));
  const occurrences = expandEventOccurrences(rows, dates, hijriOf);
  return toEvents(
    occurrences.map(({ event, date }) => ({
      id: event.row.id,
      title: event.row.title,
      category: event.row.category,
      description: event.row.description,
      recommended_acts: event.row.recommended_acts,
      date,
      hijri_month: event.hijriMonth,
      hijri_day: event.hijriDay,
    })),
  );
}

/** One schedule per date from `from` to `to`, including dates with nothing published. */
export function buildDaySchedules(doc: DaysDoc, from: LocalDate, to: LocalDate): DaySchedule[] {
  return buildDays(doc, from, to, createHijriResolver(doc));
}

/** Published events on each date from `from` to `to`, in date order. */
export function buildEvents(doc: DaysDoc, from: LocalDate, to: LocalDate): IslamicEvent[] {
  return buildEventList(doc, listDates(from, to), createHijriResolver(doc));
}

/** Hijri date and events for every date of a month. */
export function buildCalendarMonth(doc: DaysDoc, month: LocalMonth): CalendarMonth {
  if (!isValidMonth(month)) {
    return { month, days: [] };
  }
  const dates = listMonthDates(month);
  const hijriOf = createHijriResolver(doc);
  const events = buildEventList(doc, dates, hijriOf);
  return {
    month,
    days: dates.map((date) => ({
      date,
      hijri: hijriOf(date),
      events: events.filter((event) => event.date === date),
    })),
  };
}

/**
 * Everything the app keeps on the phone, built from one `public_snapshot`
 * answer for the dates `from` to `to`.
 */
export function buildSnapshot(
  doc: PublicSnapshotDoc | null | undefined,
  from: LocalDate,
  to: LocalDate,
  now: Date,
): ContentSnapshot {
  if (!doc || typeof doc !== 'object' || !doc.masjid) {
    throw new ContentError('server', 'The masjid has not been set up yet.');
  }
  const hijriOf = createHijriResolver(doc);
  const ramadan = doc.ramadan ?? NO_RAMADAN;
  return {
    config: toPublicConfig({
      masjid: doc.masjid,
      app_settings: doc.app_settings ?? NO_APP_SETTINGS,
      ramadan_enabled: Boolean(ramadan.is_enabled),
      content_version: typeof doc.content_version === 'string' ? doc.content_version : '',
      server_time: typeof doc.server_time === 'string' ? doc.server_time : now.toISOString(),
    }),
    days: buildDays(doc, from, to, hijriOf),
    announcements: toAnnouncements(asArray(doc.announcements)),
    events: buildEventList(doc, listDates(from, to), hijriOf),
    ramadan: toRamadanInfo(ramadan),
    fetchedAt: now.toISOString(),
  };
}
