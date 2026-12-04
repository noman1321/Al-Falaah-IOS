import type { DaySchedule } from '@/domain/prayer/types';
import { getDaysInMonth, isValidMonth } from '@/domain/time/month';
import { addDays, getLocalDate, MASJID_TIMEZONE, type LocalDate } from '@/domain/time/zoned';

import { NetworkError, type FetchLike } from '../api/http';
import { ContentError } from '../content-error';
import type { CalendarMonth, ContentSnapshot } from '../models';
import { canReuseSnapshot, carrySnapshotForward, SNAPSHOT_DAYS } from '../snapshot-reuse';
import { buildCalendarMonth, buildDaySchedules, buildSnapshot } from './assemble';
import type { PublicDaysDoc, PublicSnapshotDoc } from './public-rows';
import { supabaseRpc, type SupabaseProject } from './rest';

function toContentError(error: unknown): ContentError {
  if (error instanceof ContentError) {
    return error;
  }
  if (error instanceof NetworkError) {
    return new ContentError('offline', 'The masjid schedule could not be reached.');
  }
  return new ContentError('server', 'The masjid schedule could not be loaded.');
}

/** Published content for the worshipper screens. Nothing here needs a sign-in. */
export interface PublicApi {
  /**
   * The content to keep on the phone, starting today. When `saved` is given
   * and the committee has changed nothing since, it is returned again (marked
   * as checked now) without downloading the content a second time.
   */
  fetchSnapshot(now: Date, saved?: ContentSnapshot | null): Promise<ContentSnapshot>;
  fetchDay(date: LocalDate): Promise<DaySchedule | null>;
  fetchCalendarMonth(month: string): Promise<CalendarMonth>;
}

/** Reads published content straight from the masjid's Supabase project. */
export function createPublicApi(project: SupabaseProject, fetchImpl?: FetchLike): PublicApi {
  const rpc = <T>(fn: string, args?: Record<string, unknown>) =>
    supabaseRpc<T>(project, fn, args, { fetchImpl });

  return {
    async fetchSnapshot(now, saved = null) {
      const from = getLocalDate(now, MASJID_TIMEZONE);
      const to = addDays(from, SNAPSHOT_DAYS - 1);
      try {
        if (saved && canReuseSnapshot(saved, from)) {
          const version = await rpc<unknown>('public_content_version');
          if (version === saved.config.contentVersion) {
            return carrySnapshotForward(saved, from, now);
          }
        }
        const doc = await rpc<PublicSnapshotDoc>('public_snapshot', { p_from: from, p_to: to });
        return buildSnapshot(doc, from, to, now);
      } catch (error) {
        throw toContentError(error);
      }
    },

    async fetchDay(date) {
      try {
        const doc = await rpc<PublicDaysDoc>('public_days', { p_from: date, p_to: date });
        return buildDaySchedules(doc, date, date)[0] ?? null;
      } catch (error) {
        throw toContentError(error);
      }
    },

    async fetchCalendarMonth(month) {
      if (!isValidMonth(month)) {
        throw new ContentError('server', 'That month cannot be shown.');
      }
      try {
        const doc = await rpc<PublicDaysDoc>('public_days', {
          p_from: `${month}-01`,
          p_to: `${month}-${String(getDaysInMonth(month)).padStart(2, '0')}`,
          p_with_timings: false,
        });
        return buildCalendarMonth(doc, month);
      } catch (error) {
        throw toContentError(error);
      }
    },
  };
}
