/**
 * Calls a database function through Supabase's Data API.
 *
 * The key sent is the project's publishable key, which is safe to ship: what
 * a caller may read or do is decided inside the database, not by this file.
 * Admin calls also carry the administrator's own sign-in token; the database
 * looks up that person's role on every call. It has no React or native
 * imports so it can be tested with a fake `fetch`.
 */

import { ApiError, DEFAULT_TIMEOUT_MS, NetworkError, type FetchLike } from '../api/http';

export interface SupabaseProject {
  /** `https://<project>.supabase.co`, without a trailing slash. */
  url: string;
  publishableKey: string;
}

export interface RpcOptions {
  /** The signed-in administrator's access token. Never set for worshipper calls. */
  accessToken?: string | null;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

/**
 * The masjid's database functions refuse a call with SQLSTATE `PT<status>`,
 * which the Data API turns into that HTTP status. The short reason is in
 * `hint` and the sentence for people in `message`.
 */
function toApiError(status: number, payload: unknown): ApiError {
  const record = asRecord(payload);
  const rawCode = typeof record.code === 'string' ? record.code : 'unknown_error';
  const message = typeof record.message === 'string' ? record.message.trim() : '';
  const hint = typeof record.hint === 'string' ? record.hint : '';
  // Only an answer in exactly this form was written by the masjid's functions.
  const own = /^PT\d{3}$/.test(rawCode) && /^[a-z][a-z_]*$/.test(hint) && message !== '';
  return new ApiError(
    status,
    own ? hint : rawCode,
    message || 'The request could not be completed.',
    own,
  );
}

/**
 * Runs `fn` with named arguments and returns its JSON result (null when the
 * function returns nothing).
 *
 * - `NetworkError`: no answer arrived (offline, timeout).
 * - `ApiError`: the Data API answered with an error.
 */
export async function supabaseRpc<T>(
  project: SupabaseProject,
  fn: string,
  args: Record<string, unknown> = {},
  options: RpcOptions = {},
): Promise<T> {
  const fetchImpl: FetchLike = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const headers: Record<string, string> = {
    apikey: project.publishableKey,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  let response: Response;
  let text: string;
  try {
    response = await fetchImpl(`${project.url.replace(/\/+$/, '')}/rest/v1/rpc/${encodeURIComponent(fn)}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
      signal: controller.signal,
    });
    text = await response.text();
  } catch {
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
  }

  let payload: unknown;
  try {
    payload = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    payload = undefined;
  }

  if (!response.ok) {
    throw toApiError(response.status, payload);
  }
  if (payload === undefined) {
    throw new ApiError(response.status, 'invalid_response', 'The answer could not be read.');
  }
  return payload as T;
}
