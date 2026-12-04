/**
 * Keeps the administrator's Supabase session: restores it from secure storage,
 * refreshes the access token shortly before it expires, and clears it when
 * Supabase no longer accepts it. No React or native imports.
 */

import { AuthError, type AuthClient, type AuthSession } from './supabase-auth';

/** Where the session is kept between launches (the iOS Keychain on device). */
export interface SessionStorage {
  load(): Promise<string | null>;
  save(value: string): Promise<void>;
  clear(): Promise<void>;
}

/** Refresh this long before expiry so a request never carries a dying token. */
export const REFRESH_MARGIN_MS = 60_000;

export function parseStoredSession(raw: string | null): AuthSession | null {
  if (!raw) {
    return null;
  }
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof AuthSession, unknown>> | null;
    if (
      value &&
      typeof value.accessToken === 'string' &&
      typeof value.refreshToken === 'string' &&
      typeof value.expiresAt === 'number' &&
      Number.isFinite(value.expiresAt) &&
      typeof value.userId === 'string' &&
      typeof value.email === 'string'
    ) {
      return {
        accessToken: value.accessToken,
        refreshToken: value.refreshToken,
        expiresAt: value.expiresAt,
        userId: value.userId,
        email: value.email,
      };
    }
  } catch {
    // Unreadable value: treated as signed out.
  }
  return null;
}

export class SessionManager {
  private session: AuthSession | null = null;
  private refreshing: Promise<AuthSession> | null = null;
  private readonly client: AuthClient;
  private readonly storage: SessionStorage;
  private readonly now: () => number;

  constructor(client: AuthClient, storage: SessionStorage, now: () => number = Date.now) {
    this.client = client;
    this.storage = storage;
    this.now = now;
  }

  getSession(): AuthSession | null {
    return this.session;
  }

  /** Loads the saved session, if any. Never throws. */
  async restore(): Promise<AuthSession | null> {
    try {
      this.session = parseStoredSession(await this.storage.load());
    } catch {
      this.session = null;
    }
    return this.session;
  }

  async signIn(email: string, password: string): Promise<AuthSession> {
    return this.adopt(await this.client.signIn(email, password));
  }

  /** Makes `session` the current one and saves it. */
  async adopt(session: AuthSession): Promise<AuthSession> {
    this.session = session;
    try {
      await this.storage.save(JSON.stringify(session));
    } catch {
      // Still signed in for this launch if the Keychain write fails.
    }
    return session;
  }

  /**
   * A token that is valid for at least the refresh margin.
   * Throws `session_expired` (after clearing the session) when Supabase
   * rejects the refresh, and `offline` when it could not be reached.
   */
  async getAccessToken(): Promise<string> {
    const current = this.session;
    if (!current) {
      throw new AuthError('session_expired');
    }
    if (current.expiresAt - this.now() > REFRESH_MARGIN_MS) {
      return current.accessToken;
    }
    return (await this.refresh(current)).accessToken;
  }

  private refresh(current: AuthSession): Promise<AuthSession> {
    // Refresh tokens are single-use, so concurrent callers share one request.
    if (!this.refreshing) {
      this.refreshing = this.client
        .refresh(current.refreshToken)
        .then((next) => this.adopt({ ...next, email: next.email || current.email }))
        .catch(async (error: unknown) => {
          if (error instanceof AuthError && error.kind === 'session_expired') {
            await this.clearLocal();
          }
          throw error;
        })
        .finally(() => {
          this.refreshing = null;
        });
    }
    return this.refreshing;
  }

  /** Signs out locally in every case; the server call is best effort. */
  async signOut(): Promise<void> {
    const current = this.session;
    await this.clearLocal();
    if (current) {
      await this.client.signOut(current.accessToken);
    }
  }

  private async clearLocal(): Promise<void> {
    this.session = null;
    try {
      await this.storage.clear();
    } catch {
      // Nothing more can be done; the in-memory session is already gone.
    }
  }
}
