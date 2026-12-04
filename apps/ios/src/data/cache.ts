import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ContentSnapshot } from './models';

/** Bump the suffix when the snapshot shape changes so old caches are ignored. */
const CACHE_KEY = 'alfalaah.content-snapshot.v1';

function looksLikeSnapshot(value: unknown): value is ContentSnapshot {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.fetchedAt === 'string' &&
    !Number.isNaN(Date.parse(record.fetchedAt)) &&
    typeof record.config === 'object' &&
    record.config !== null &&
    Array.isArray(record.days) &&
    Array.isArray(record.announcements) &&
    Array.isArray(record.events) &&
    typeof record.ramadan === 'object' &&
    record.ramadan !== null
  );
}

/** Parses a stored snapshot. Returns null for anything unreadable. */
export function parseCachedSnapshot(raw: string | null): ContentSnapshot | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return looksLikeSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The last published content successfully downloaded, if any. */
export async function loadCachedSnapshot(): Promise<ContentSnapshot | null> {
  try {
    return parseCachedSnapshot(await AsyncStorage.getItem(CACHE_KEY));
  } catch {
    return null;
  }
}

/** Only content fetched from the backend is ever cached. */
export async function saveCachedSnapshot(snapshot: ContentSnapshot): Promise<void> {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // A failed write only means the next offline launch has older data.
  }
}
