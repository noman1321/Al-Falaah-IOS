/**
 * What the database's public read functions return, exactly as sent
 * (`database/migrations/0004_public_read.sql`). Every field is treated as
 * possibly missing: `assemble.ts` checks what it uses.
 */

import type { AnnouncementDto, AppSettingsDto, MasjidDto, RamadanDto } from '../api/dto';

export interface PrayerTimingRow {
  prayer_date: string;
  prayer_name: string;
  azaan_time: string | null;
  jamaat_time: string | null;
  qaza_time: string | null;
}

export interface PrayerPeriodRow {
  period_date: string;
  period_name: string;
  start_time: string;
  end_time: string | null;
  description: string | null;
}

export interface JumaTimingRow {
  effective_date: string;
  slot_number: number;
  azaan_time: string | null;
  jamaat_time: string;
}

export interface HijriOverrideRow {
  gregorian_date: string;
  hijri_year: number;
  hijri_month: number;
  hijri_day: number;
}

export interface EventRow {
  id: string;
  title: string;
  category: string | null;
  description: string | null;
  recommended_acts: string | null;
  /** Set for an event on one Gregorian date; otherwise the Hijri month and day are set. */
  gregorian_date: string | null;
  hijri_month: number | null;
  hijri_day: number | null;
}

/** Result of `public_days(p_from, p_to, p_with_timings)`. */
export interface PublicDaysDoc {
  prayers?: PrayerTimingRow[] | null;
  periods?: PrayerPeriodRow[] | null;
  juma?: JumaTimingRow[] | null;
  hijri?: {
    adjustment_days?: number | null;
    overrides?: HijriOverrideRow[] | null;
  } | null;
  events?: EventRow[] | null;
}

/** Result of `public_snapshot(p_from, p_to)`. `masjid` is null when none is set up. */
export interface PublicSnapshotDoc extends PublicDaysDoc {
  masjid?: MasjidDto | null;
  app_settings?: AppSettingsDto | null;
  ramadan?: RamadanDto | null;
  announcements?: AnnouncementDto[] | null;
  content_version?: string | null;
  server_time?: string | null;
}
