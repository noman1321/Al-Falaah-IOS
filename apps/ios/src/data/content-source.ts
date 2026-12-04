import { getSupabaseAuthConfig } from './auth/auth-config';
import type { ContentSnapshot } from './models';
import { buildSampleSnapshot } from './sample/sample-content';
import { createPublicApi, type PublicApi } from './supabase/public-api';

export { ContentError, type ContentErrorKind } from './content-error';

export interface ContentSource {
  readonly kind: 'api' | 'sample';
  /** `saved` is the content already on the phone, if any; see `PublicApi.fetchSnapshot`. */
  fetchSnapshot(now: Date, saved?: ContentSnapshot | null): Promise<ContentSnapshot>;
}

const sampleSource: ContentSource = {
  kind: 'sample',
  fetchSnapshot: (now) => Promise.resolve(buildSampleSnapshot(now)),
};

let cachedApi: { key: string; api: PublicApi } | null = null;

/** Reads published content from Supabase, or null when no project is configured. */
export function getPublicApi(): PublicApi | null {
  const project = getSupabaseAuthConfig();
  if (!project) {
    return null;
  }
  const key = `${project.url}|${project.publishableKey}`;
  if (cachedApi?.key !== key) {
    cachedApi = { key, api: createPublicApi(project) };
  }
  return cachedApi.api;
}

/**
 * The masjid's Supabase project when one is configured. Otherwise labelled
 * sample data in development builds only. A release build with no project
 * configured gets no source, so it can never show sample timings.
 */
export function getContentSource(): ContentSource | null {
  const api = getPublicApi();
  if (api) {
    return { kind: 'api', fetchSnapshot: (now, saved) => api.fetchSnapshot(now, saved) };
  }
  if (__DEV__) {
    return sampleSource;
  }
  return null;
}
