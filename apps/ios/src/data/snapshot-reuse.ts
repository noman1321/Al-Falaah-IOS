/**
 * When the content saved on the phone can be kept instead of downloaded again.
 *
 * The database gives a short "content version" that changes whenever anything
 * worshippers can see changes. If the saved content has the same version, it
 * is still exactly what the committee has published, so only that short
 * answer has to travel. This keeps the masjid inside Supabase's free data
 * allowance.
 */

import { addDays, type LocalDate } from '@/domain/time/zoned';

import type { ContentSnapshot } from './models';

/** How many days of schedule a full download covers, starting today. */
export const SNAPSHOT_DAYS = 14;

/**
 * Saved content is kept only while it still reaches this many days ahead,
 * today included. A week always contains a Friday and is as far as the
 * reminder scheduler looks, and it means a full download at least weekly.
 */
export const MIN_DAYS_AHEAD = 7;

/** True when the saved content has a version and covers today and the days ahead. */
export function canReuseSnapshot(snapshot: ContentSnapshot | null | undefined, today: LocalDate): boolean {
  if (!snapshot || !snapshot.config.contentVersion) {
    return false;
  }
  const lastNeeded = addDays(today, MIN_DAYS_AHEAD - 1);
  return (
    snapshot.days.some((day) => day.date === today) && snapshot.days.some((day) => day.date === lastNeeded)
  );
}

/**
 * The saved content, confirmed current at `now`: days and events before today
 * are dropped and the time of the check is recorded.
 */
export function carrySnapshotForward(snapshot: ContentSnapshot, today: LocalDate, now: Date): ContentSnapshot {
  return {
    ...snapshot,
    days: snapshot.days.filter((day) => day.date >= today),
    events: snapshot.events.filter((event) => event.date >= today),
    fetchedAt: now.toISOString(),
  };
}
