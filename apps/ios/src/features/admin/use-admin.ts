import { useEffect, useRef, useState } from 'react';

import type { AdminApi } from '@/data/admin/admin-api';
import { describeAdminError, type AdminFailure } from '@/data/admin/admin-errors';
import { useContent } from '@/data/content-context';

import { useAdminSession } from './admin-session-context';

export interface AdminResource<T> {
  data: T | null;
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  isOffline: boolean;
  reload: () => void;
  /** Replaces the loaded value, for example with the answer to a save. */
  setData: (data: T) => void;
}

/**
 * Loads one admin resource. `key` identifies what is being loaded (for
 * example the selected date); the resource reloads whenever it changes.
 */
export function useAdminResource<T>(key: string, load: (api: AdminApi) => Promise<T>): AdminResource<T> {
  const { api, reportFailure } = useAdminSession();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    key: string;
    data: T | null;
    status: AdminResource<T>['status'];
    failure: AdminFailure | null;
  }>({ key, data: null, status: 'loading', failure: null });

  const loadRef = useRef(load);
  const reportRef = useRef(reportFailure);
  useEffect(() => {
    loadRef.current = load;
    reportRef.current = reportFailure;
  });

  useEffect(() => {
    if (!api) {
      return;
    }
    let cancelled = false;
    loadRef.current(api).then(
      (data) => {
        if (!cancelled) {
          setState({ key, data, status: 'ready', failure: null });
        }
      },
      (error: unknown) => {
        if (cancelled) {
          return;
        }
        const failure = describeAdminError(error);
        reportRef.current(failure);
        setState({ key, data: null, status: 'error', failure });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, key, attempt]);

  const isCurrent = state.key === key;
  return {
    data: isCurrent ? state.data : null,
    status: isCurrent ? state.status : 'loading',
    error: isCurrent ? (state.failure?.message ?? null) : null,
    isOffline: isCurrent && state.failure?.kind === 'offline',
    reload: () => {
      setState((current) => ({ ...current, key, status: 'loading', failure: null }));
      setAttempt((value) => value + 1);
    },
    setData: (data) => setState({ key, data, status: 'ready', failure: null }),
  };
}

export interface AdminAction {
  /** True while a change is being sent. Disable the form's buttons meanwhile. */
  busy: boolean;
  /** The last failure, ready to show. Cleared when the next action starts. */
  error: string | null;
  /** Short confirmation of the last successful action. */
  notice: string | null;
  clear: () => void;
  /**
   * Runs one change. Returns the result, or `undefined` when it failed (the
   * reason is then in `error`). `published: true` refreshes the public content
   * so the admin sees their own change on the worshipper screens.
   */
  run: <T>(
    change: (api: AdminApi) => Promise<T>,
    options?: { notice?: string | ((result: T) => string); published?: boolean },
  ) => Promise<T | undefined>;
  fail: (message: string) => void;
}

export function useAdminAction(): AdminAction {
  const { api, reportFailure } = useAdminSession();
  const { refresh } = useContent();
  const [state, setState] = useState<{ busy: boolean; error: string | null; notice: string | null }>({
    busy: false,
    error: null,
    notice: null,
  });

  return {
    ...state,
    clear: () => setState((current) => ({ ...current, error: null, notice: null })),
    fail: (message) => setState({ busy: false, error: message, notice: null }),
    run: async (change, options) => {
      if (!api) {
        setState({ busy: false, error: 'Please sign in again.', notice: null });
        return undefined;
      }
      setState({ busy: true, error: null, notice: null });
      try {
        const result = await change(api);
        const notice = typeof options?.notice === 'function' ? options.notice(result) : options?.notice;
        setState({ busy: false, error: null, notice: notice ?? null });
        if (options?.published) {
          void refresh();
        }
        return result;
      } catch (error) {
        const failure = describeAdminError(error);
        reportFailure(failure);
        setState({ busy: false, error: failure.message, notice: null });
        return undefined;
      }
    },
  };
}
