import { useEffect, useState } from 'react';

import type { DaySchedule } from '@/domain/prayer/types';
import type { LocalDate } from '@/domain/time/zoned';

import { ContentError, type ContentErrorKind } from './content-error';
import { getPublicApi } from './content-source';
import type { ContentSnapshot } from './models';

export interface DayScheduleState {
  /** Null when nothing is published for the date, or while loading. */
  day: DaySchedule | null;
  status: 'ready' | 'loading' | 'error';
  errorKind: ContentErrorKind | null;
  retry: () => void;
}

interface Loaded {
  key: string;
  day: DaySchedule | null;
  errorKind: ContentErrorKind | null;
}

/** Days fetched this session, keyed by content version so a publish invalidates them. */
const sessionCache = new Map<string, DaySchedule | null>();

/**
 * The published schedule for any date. Dates inside the cached two-week
 * snapshot are answered immediately and work offline; other dates are fetched
 * from the masjid's database on demand.
 */
export function useDaySchedule(date: LocalDate, snapshot: ContentSnapshot): DayScheduleState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);

  const local = snapshot.days.find((day) => day.date === date) ?? null;
  const api = local ? null : getPublicApi();
  const key = `${snapshot.config.contentVersion ?? ''}:${date}`;
  const cached = sessionCache.has(key) ? (sessionCache.get(key) ?? null) : undefined;
  const needsFetch = !local && api !== null && cached === undefined;

  useEffect(() => {
    if (!needsFetch || !api) {
      return;
    }
    let cancelled = false;
    api
      .fetchDay(date)
      .then((day) => {
        sessionCache.set(key, day);
        if (!cancelled) {
          setLoaded({ key, day, errorKind: null });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoaded({
            key,
            day: null,
            errorKind: error instanceof ContentError ? error.kind : 'offline',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, date, key, needsFetch, attempt]);

  const retry = () => {
    setLoaded(null);
    setAttempt((value) => value + 1);
  };

  if (local) {
    return { day: local, status: 'ready', errorKind: null, retry };
  }
  if (cached !== undefined) {
    return { day: cached, status: 'ready', errorKind: null, retry };
  }
  if (!api) {
    // Not connected (development sample data): nothing beyond the snapshot exists.
    return { day: null, status: 'ready', errorKind: null, retry };
  }
  if (loaded?.key === key) {
    return loaded.errorKind
      ? { day: null, status: 'error', errorKind: loaded.errorKind, retry }
      : { day: loaded.day, status: 'ready', errorKind: null, retry };
  }
  return { day: null, status: 'loading', errorKind: null, retry };
}
