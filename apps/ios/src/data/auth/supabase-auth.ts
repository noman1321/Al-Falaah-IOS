/**
 * Supabase Auth over its REST interface, for administrator sign-in only.
 *
 * Worshippers never sign in. The only key used here is the project's
 * publishable (anon) key, which is safe to ship. This file has no React or
 * native imports so it can be tested with a fake `fetch`.
 */

import type { FetchLike } from '../api/http';

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds at which the access token stops being valid. */
  expiresAt: number;
  userId: string;
  email: string;
}

export type AuthErrorKind =
  /** Wrong email or wrong password. Deliberately not told apart. */
  | 'invalid_credentials'
  | 'offline'
  | 'rate_limited'
  | 'weak_password'
  | 'invalid_code'
  /** The saved sign-in is no longer accepted; the admin must sign in again. */
  | 'session_expired'
  | 'not_configured'
  | 'server';

export class AuthError extends Error {
  readonly kind: AuthErrorKind;

  constructor(kind: AuthErrorKind, message?: string) {
    super(message ?? AUTH_ERROR_MESSAGES[kind]);
    this.name = 'AuthError';
    this.kind = kind;
  }
}

export const AUTH_ERROR_MESSAGES: Record<AuthErrorKind, string> = {
  invalid_credentials: 'The email or password is incorrect.',
  offline: 'The server could not be reached. Check your connection and try again.',
  rate_limited: 'Too many attempts. Please wait a few minutes and try again.',
  weak_password: 'Choose a stronger password of at least 12 characters that you have not used here before.',
  invalid_code: 'That code is incorrect or has expired. Request a new one and try again.',
  session_expired: 'Your sign-in has expired. Please sign in again.',
  not_configured: 'Admin sign-in is not set up in this build.',
  server: 'Something went wrong. Please try again.',
};

export interface AuthClient {
  signIn(email: string, password: string): Promise<AuthSession>;
  refresh(refreshToken: string): Promise<AuthSession>;
  /** Ends the session on the server. Failure is not an error for the caller. */
  signOut(accessToken: string): Promise<void>;
  /** Always resolves the same way whether or not the email belongs to an admin. */
  requestPasswordReset(email: string): Promise<void>;
  verifyResetCode(email: string, code: string): Promise<AuthSession>;
  updatePassword(accessToken: string, newPassword: string): Promise<void>;
}

const TIMEOUT_MS = 15_000;

/**
 * True for a key that may be shipped in the app. Secret and service-role keys
 * are refused so a misconfigured build cannot carry one into use.
 */
export function isPublishableKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed || trimmed.startsWith('sb_secret_')) {
    return false;
  }
  if (trimmed.startsWith('sb_publishable_')) {
    return true;
  }
  const payload = trimmed.split('.')[1];
  if (!payload) {
    return false;
  }
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const claims = JSON.parse(atob(padded)) as { role?: unknown };
    return claims.role === 'anon';
  } catch {
    return false;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function toSession(payload: unknown, now: number): AuthSession {
  const record = asRecord(payload);
  const user = asRecord(record.user);
  const accessToken = record.access_token;
  const refreshToken = record.refresh_token;
  const userId = user.id;
  if (typeof accessToken !== 'string' || typeof refreshToken !== 'string' || typeof userId !== 'string') {
    throw new AuthError('server');
  }
  const expiresAt =
    typeof record.expires_at === 'number'
      ? record.expires_at * 1000
      : now + (typeof record.expires_in === 'number' ? record.expires_in : 3600) * 1000;
  return {
    accessToken,
    refreshToken,
    expiresAt,
    userId,
    email: typeof user.email === 'string' ? user.email : '',
  };
}

function errorCode(payload: unknown): string {
  const record = asRecord(payload);
  for (const key of ['error_code', 'error', 'code']) {
    const value = record[key];
    if (typeof value === 'string') {
      return value;
    }
  }
  return '';
}

export function createAuthClient(
  supabaseUrl: string,
  publishableKey: string,
  fetchImpl: FetchLike = fetch,
  now: () => number = Date.now,
): AuthClient {
  const base = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1`;

  async function call(
    path: string,
    init: { method: 'POST' | 'PUT'; body?: unknown; accessToken?: string },
  ): Promise<{ status: number; ok: boolean; payload: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetchImpl(`${base}${path}`, {
        method: init.method,
        headers: {
          apikey: publishableKey,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(init.accessToken ? { Authorization: `Bearer ${init.accessToken}` } : {}),
        },
        body: JSON.stringify(init.body ?? {}),
        signal: controller.signal,
      });
      const text = await response.text();
      let payload: unknown = null;
      if (text) {
        try {
          payload = JSON.parse(text) as unknown;
        } catch {
          payload = null;
        }
      }
      return { status: response.status, ok: response.ok, payload };
    } catch {
      throw new AuthError('offline');
    } finally {
      clearTimeout(timer);
    }
  }

  /** Maps a failed answer to an error; `clientError` is used for any other 4xx. */
  function fail(status: number, clientError: AuthErrorKind): never {
    if (status === 429) {
      throw new AuthError('rate_limited');
    }
    throw new AuthError(status >= 400 && status < 500 ? clientError : 'server');
  }

  return {
    async signIn(email, password) {
      const result = await call('/token?grant_type=password', {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), password },
      });
      if (!result.ok) {
        // Unknown email, wrong password and disabled account all look the same.
        fail(result.status, 'invalid_credentials');
      }
      return toSession(result.payload, now());
    },

    async refresh(refreshToken) {
      const result = await call('/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: refreshToken },
      });
      if (!result.ok) {
        fail(result.status, 'session_expired');
      }
      return toSession(result.payload, now());
    },

    async signOut(accessToken) {
      try {
        await call('/logout?scope=local', { method: 'POST', accessToken });
      } catch {
        // The local session is removed regardless.
      }
    },

    async requestPasswordReset(email) {
      const result = await call('/recover', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
      });
      if (result.status === 429) {
        throw new AuthError('rate_limited');
      }
      if (result.status >= 500) {
        throw new AuthError('server');
      }
      // Any other answer is reported as success so the screen cannot be used
      // to find out which email addresses are admin accounts.
    },

    async verifyResetCode(email, code) {
      const result = await call('/verify', {
        method: 'POST',
        body: { type: 'recovery', email: email.trim().toLowerCase(), token: code.trim() },
      });
      if (!result.ok) {
        fail(result.status, 'invalid_code');
      }
      return toSession(result.payload, now());
    },

    async updatePassword(accessToken, newPassword) {
      const result = await call('/user', {
        method: 'PUT',
        body: { password: newPassword },
        accessToken,
      });
      if (!result.ok) {
        if (result.status === 401 || result.status === 403) {
          throw new AuthError('session_expired');
        }
        const code = errorCode(result.payload);
        if (code === 'reauthentication_needed' || code === 'reauthentication_not_valid') {
          throw new AuthError(
            'session_expired',
            'For security, sign out, sign in again, and then change the password.',
          );
        }
        fail(result.status, 'weak_password');
      }
    },
  };
}
