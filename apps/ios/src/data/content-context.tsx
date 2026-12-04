import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { loadCachedSnapshot, saveCachedSnapshot } from './cache';
import { ContentError, getContentSource, type ContentErrorKind } from './content-source';
import type { ContentOrigin, ContentSnapshot } from './models';

/** Do not refetch on resume more often than this. */
const RESUME_REFRESH_MIN_INTERVAL_MS = 60_000;

export interface ContentState {
  snapshot: ContentSnapshot | null;
  origin: ContentOrigin | null;
  /** `loading` only while there is nothing at all to show yet. */
  status: 'loading' | 'ready' | 'error';
  /** Why the most recent refresh failed, or null if it succeeded. */
  errorKind: ContentErrorKind | null;
  isRefreshing: boolean;
  /** When the content on screen was last downloaded or confirmed unchanged. */
  lastSyncedAt: Date | null;
}

interface ContentContextValue extends ContentState {
  refresh: () => Promise<void>;
}

const INITIAL_STATE: ContentState = {
  snapshot: null,
  origin: null,
  status: 'loading',
  errorKind: null,
  isRefreshing: false,
  lastSyncedAt: null,
};

const ContentContext = createContext<ContentContextValue | null>(null);

function toErrorKind(error: unknown): ContentErrorKind {
  return error instanceof ContentError ? error.kind : 'offline';
}

export function ContentProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ContentState>(INITIAL_STATE);
  const inFlight = useRef<Promise<void> | null>(null);
  const lastAttemptAt = useRef(0);
  /** The published content already on the phone, so a refresh can keep it when nothing changed. */
  const saved = useRef<ContentSnapshot | null>(null);

  const refresh = (): Promise<void> => {
    if (inFlight.current) {
      return inFlight.current;
    }

    const run = async () => {
      lastAttemptAt.current = Date.now();
      const source = getContentSource();
      if (!source) {
        setState((current) => ({
          ...current,
          status: current.snapshot ? 'ready' : 'error',
          errorKind: 'not-configured',
          isRefreshing: false,
        }));
        return;
      }

      setState((current) => ({ ...current, isRefreshing: true }));
      try {
        const snapshot = await source.fetchSnapshot(new Date(), saved.current);
        if (source.kind === 'api') {
          saved.current = snapshot;
          await saveCachedSnapshot(snapshot);
        }
        setState({
          snapshot,
          origin: source.kind === 'api' ? 'network' : 'sample',
          status: 'ready',
          errorKind: null,
          isRefreshing: false,
          lastSyncedAt: new Date(snapshot.fetchedAt),
        });
      } catch (error) {
        setState((current) => ({
          ...current,
          status: current.snapshot ? 'ready' : 'error',
          errorKind: toErrorKind(error),
          isRefreshing: false,
        }));
      }
    };

    const promise = run().finally(() => {
      inFlight.current = null;
    });
    inFlight.current = promise;
    return promise;
  };

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  // Cold launch: show the cached schedule immediately, then fetch.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cached = getContentSource()?.kind === 'api' ? await loadCachedSnapshot() : null;
      if (cancelled) {
        return;
      }
      if (cached) {
        saved.current ??= cached;
        setState((current) =>
          current.snapshot
            ? current
            : {
                ...current,
                snapshot: cached,
                origin: 'cache',
                status: 'ready',
                lastSyncedAt: new Date(cached.fetchedAt),
              },
        );
      }
      await refreshRef.current();
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Foreground/resume: iOS may have suspended the app for any length of time.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (
        next === 'active' &&
        Date.now() - lastAttemptAt.current >= RESUME_REFRESH_MIN_INTERVAL_MS
      ) {
        void refreshRef.current();
      }
    });
    return () => subscription.remove();
  }, []);

  return <ContentContext value={{ ...state, refresh }}>{children}</ContentContext>;
}

export function useContent(): ContentContextValue {
  const value = use(ContentContext);
  if (!value) {
    throw new Error('useContent must be used inside ContentProvider');
  }
  return value;
}
