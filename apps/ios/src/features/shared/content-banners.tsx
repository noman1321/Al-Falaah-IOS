import { StatusBanner } from '@/components/status-banner';
import { useContent } from '@/data/content-context';
import { describeAge, getFreshness } from '@/domain/sync/freshness';
import { useNow } from '@/hooks/use-now';

/**
 * Tells the user how far to trust what is on screen: sample data, offline,
 * failed refresh, or a schedule that has not been refreshed for a long time.
 */
export function ContentBanners() {
  const { snapshot, origin, errorKind, lastSyncedAt } = useContent();
  const now = useNow(60_000);

  if (!snapshot) {
    return null;
  }

  if (origin === 'sample') {
    return (
      <StatusBanner
        tone="warning"
        icon="warning"
        title="Sample data"
        message="Development sample only. These are not official masjid timings."
      />
    );
  }

  const age = lastSyncedAt ? describeAge(lastSyncedAt, now) : null;
  const savedText = age ? `Showing the schedule saved ${age}.` : 'Showing the last saved schedule.';
  const isStale = getFreshness(lastSyncedAt, now) === 'stale';

  if (errorKind === 'offline') {
    return (
      <StatusBanner
        tone={isStale ? 'warning' : 'info'}
        icon="offline"
        title="You're offline"
        message={isStale ? `${savedText} Timings may have changed since then.` : savedText}
      />
    );
  }

  if (errorKind) {
    return (
      <StatusBanner
        tone="warning"
        icon="warning"
        title="Couldn't refresh"
        message={`${savedText} Pull down to try again.`}
      />
    );
  }

  if (isStale) {
    return (
      <StatusBanner
        tone="warning"
        icon="warning"
        title="Schedule may be out of date"
        message={age ? `Last updated ${age}. Pull down to refresh.` : 'Pull down to refresh.'}
      />
    );
  }

  return null;
}
