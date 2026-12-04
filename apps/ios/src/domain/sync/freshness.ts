/** Cached content older than this is shown with a stale warning. */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export type Freshness = 'never-synced' | 'fresh' | 'stale';

export function getFreshness(
  lastSyncedAt: Date | null,
  now: Date,
  staleAfterMs: number = STALE_AFTER_MS,
): Freshness {
  if (!lastSyncedAt) {
    return 'never-synced';
  }
  return now.getTime() - lastSyncedAt.getTime() > staleAfterMs ? 'stale' : 'fresh';
}

/** Short relative description such as `just now`, `5 min ago`, `3 hr ago`, `2 days ago`. */
export function describeAge(lastSyncedAt: Date, now: Date): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - lastSyncedAt.getTime()) / 1000));
  if (seconds < 60) {
    return 'just now';
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} hr ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
