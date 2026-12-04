import { useEffect, useState } from 'react';

import type { LocalMonth } from '@/domain/time/month';
import type { LocalDate } from '@/domain/time/zoned';

import { buildCalendarFromSnapshot, mergeCalendarMonth } from './calendar-days';
import { ContentError, type ContentErrorKind } from './content-error';
import { getPublicApi } from './content-source';
import type { CalendarDay, CalendarMonth, ContentSnapshot } from './models';

export interface CalendarMonthState {
  /** One entry per date of the month. Always complete, even while loading. */
  days: Map<LocalDate, CalendarDay>;
  status: 'ready' | 'loading' | 'error';
  errorKind: ContentErrorKind | null;
  /** False when only the cached two weeks are known (offline or sample data). */
  isComplete: boolean;
  retry: () => void;
}

interface Loaded {
  key: string;
  month: CalendarMonth | null;
  errorKind: ContentErrorKind | null;
}

const sessionCache = new Map<string, CalendarMonth>();

/** Hijri labels and published events for a whole month. */
export function useCalendarMonth(month: LocalMonth, snapshot: ContentSnapshot): CalendarMonthState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);

  const api = getPublicApi();
  const key = `${snapshot.config.contentVersion ?? ''}:${month}`;
  const cached = sessionCache.get(key) ?? null;
  const needsFetch = api !== null && cached === null;

  useEffect(() => {
    if (!needsFetch || !api) {
      return;
    }
    let cancelled = false;
    api
      .fetchCalendarMonth(month)
      .then((result) => {
        sessionCache.set(key, result);
        if (!cancelled) {
          setLoaded({ key, month: result, errorKind: null });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoaded({
            key,
            month: null,
            errorKind: error instanceof ContentError ? error.kind : 'offline',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, key, month, needsFetch, attempt]);

  const retry = () => {
    setLoaded(null);
    setAttempt((value) => value + 1);
  };

  const fallback = buildCalendarFromSnapshot(month, snapshot);
  const fetched = cached ?? (loaded?.key === key ? loaded.month : null);
  const days = mergeCalendarMonth(fallback, fetched);

  if (fetched) {
    return { days, status: 'ready', errorKind: null, isComplete: true, retry };
  }
  if (!api) {
    return { days, status: 'ready', errorKind: null, isComplete: false, retry };
  }
  if (loaded?.key === key && loaded.errorKind) {
    return { days, status: 'error', errorKind: loaded.errorKind, isComplete: false, retry };
  }
  return { days, status: 'loading', errorKind: null, isComplete: false, retry };
}
