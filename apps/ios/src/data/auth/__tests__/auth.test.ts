import type { FetchLike } from '../../api/http';
import { readSupabaseAuthConfig } from '../auth-config';
import { parseStoredSession, REFRESH_MARGIN_MS, SessionManager, type SessionStorage } from '../session-manager';
import { AuthError, createAuthClient, isPublishableKey, type AuthClient, type AuthSession } from '../supabase-auth';

const SUPABASE = 'https://project.supabase.test';
const NOW = Date.UTC(2026, 10, 30, 6, 30);

function jwtWithRole(role: string): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${encode({ alg: 'HS256' })}.${encode({ role, iss: 'supabase' })}.signature`;
}

const ANON_KEY = jwtWithRole('anon');

interface RecordedCall {
  url: string;
  init: RequestInit | undefined;
}

function recordingFetch(respond: (url: string) => Response): { fetchImpl: FetchLike; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  return {
    calls,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return respond(url);
    },
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const SESSION_BODY = {
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  expires_in: 3600,
  user: { id: 'user-1', email: 'admin@masjid.test' },
};

async function kindOf(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  return error instanceof AuthError ? error.kind : `not an AuthError: ${String(error)}`;
}

describe('isPublishableKey', () => {
  it('accepts publishable and anon keys only', () => {
    expect(isPublishableKey('sb_publishable_abc123')).toBe(true);
    expect(isPublishableKey(ANON_KEY)).toBe(true);
  });

  it('refuses secret and service-role keys, and anything unreadable', () => {
    expect(isPublishableKey('sb_secret_abc123')).toBe(false);
    expect(isPublishableKey(jwtWithRole('service_role'))).toBe(false);
    expect(isPublishableKey('')).toBe(false);
    expect(isPublishableKey('not-a-key')).toBe(false);
    expect(isPublishableKey('a.b.c')).toBe(false);
  });
});

describe('readSupabaseAuthConfig', () => {
  it('returns the trimmed address and key', () => {
    expect(readSupabaseAuthConfig(` ${SUPABASE}/ `, ` ${ANON_KEY} `)).toEqual({
      url: SUPABASE,
      publishableKey: ANON_KEY,
    });
  });

  it('is not configured when a value is missing, not https, or a service-role key', () => {
    expect(readSupabaseAuthConfig(undefined, ANON_KEY)).toBeNull();
    expect(readSupabaseAuthConfig(SUPABASE, undefined)).toBeNull();
    expect(readSupabaseAuthConfig('http://project.supabase.test', ANON_KEY)).toBeNull();
    expect(readSupabaseAuthConfig(SUPABASE, jwtWithRole('service_role'))).toBeNull();
  });
});

describe('createAuthClient', () => {
  it('signs in with the publishable key and a lower-cased email', async () => {
    const { fetchImpl, calls } = recordingFetch(() => json(200, SESSION_BODY));
    const client = createAuthClient(`${SUPABASE}/`, ANON_KEY, fetchImpl, () => NOW);

    const session = await client.signIn('  Admin@Masjid.Test ', 'correct horse');

    expect(session).toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresAt: NOW + 3_600_000,
      userId: 'user-1',
      email: 'admin@masjid.test',
    });
    expect(calls[0]?.url).toBe(`${SUPABASE}/auth/v1/token?grant_type=password`);
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.apikey).toBe(ANON_KEY);
    expect(headers.Authorization).toBeUndefined();
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      email: 'admin@masjid.test',
      password: 'correct horse',
    });
  });

  it('prefers the absolute expiry time when Supabase sends one', async () => {
    const { fetchImpl } = recordingFetch(() => json(200, { ...SESSION_BODY, expires_at: 1_800_000_000 }));
    const session = await createAuthClient(SUPABASE, ANON_KEY, fetchImpl, () => NOW).signIn('a@b.test', 'pw');
    expect(session.expiresAt).toBe(1_800_000_000_000);
  });

  it('gives the same error for an unknown email and a wrong password', async () => {
    const unknownEmail = recordingFetch(() => json(400, { error_code: 'invalid_credentials', msg: 'x' }));
    const wrongPassword = recordingFetch(() => json(400, { error: 'invalid_grant', error_description: 'y' }));
    const disabled = recordingFetch(() => json(403, { error_code: 'user_banned' }));

    const errors = await Promise.all(
      [unknownEmail, wrongPassword, disabled].map(({ fetchImpl }) =>
        createAuthClient(SUPABASE, ANON_KEY, fetchImpl)
          .signIn('a@b.test', 'pw')
          .catch((caught: unknown) => caught as AuthError),
      ),
    );

    expect(errors.map((error) => (error as AuthError).kind)).toEqual([
      'invalid_credentials',
      'invalid_credentials',
      'invalid_credentials',
    ]);
    expect(new Set(errors.map((error) => (error as AuthError).message)).size).toBe(1);
  });

  it('reports rate limiting, server faults and lost connections separately', async () => {
    const limited = createAuthClient(SUPABASE, ANON_KEY, recordingFetch(() => json(429, {})).fetchImpl);
    const broken = createAuthClient(SUPABASE, ANON_KEY, recordingFetch(() => json(500, {})).fetchImpl);
    const offline = createAuthClient(SUPABASE, ANON_KEY, () => Promise.reject(new TypeError('offline')));

    expect(await kindOf(limited.signIn('a@b.test', 'pw'))).toBe('rate_limited');
    expect(await kindOf(broken.signIn('a@b.test', 'pw'))).toBe('server');
    expect(await kindOf(offline.signIn('a@b.test', 'pw'))).toBe('offline');
  });

  it('treats a success answer without tokens as a server fault', async () => {
    const { fetchImpl } = recordingFetch(() => json(200, { user: { id: 'user-1' } }));
    expect(await kindOf(createAuthClient(SUPABASE, ANON_KEY, fetchImpl).signIn('a@b.test', 'pw'))).toBe('server');
  });

  it('reports a rejected refresh as an expired session', async () => {
    const { fetchImpl, calls } = recordingFetch(() => json(400, { error_code: 'refresh_token_not_found' }));
    const client = createAuthClient(SUPABASE, ANON_KEY, fetchImpl);
    expect(await kindOf(client.refresh('old-token'))).toBe('session_expired');
    expect(calls[0]?.url).toBe(`${SUPABASE}/auth/v1/token?grant_type=refresh_token`);
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ refresh_token: 'old-token' });
  });

  it('answers a password reset request the same way whether or not the email is known', async () => {
    const known = createAuthClient(SUPABASE, ANON_KEY, recordingFetch(() => json(200, {})).fetchImpl);
    const unknown = createAuthClient(SUPABASE, ANON_KEY, recordingFetch(() => json(400, { msg: 'no user' })).fetchImpl);
    await expect(known.requestPasswordReset('a@b.test')).resolves.toBeUndefined();
    await expect(unknown.requestPasswordReset('nobody@b.test')).resolves.toBeUndefined();

    const limited = createAuthClient(SUPABASE, ANON_KEY, recordingFetch(() => json(429, {})).fetchImpl);
    expect(await kindOf(limited.requestPasswordReset('a@b.test'))).toBe('rate_limited');
  });

  it('verifies a reset code and then sets the new password with that session', async () => {
    const { fetchImpl, calls } = recordingFetch((url) =>
      url.endsWith('/verify') ? json(200, SESSION_BODY) : json(200, { id: 'user-1' }),
    );
    const client = createAuthClient(SUPABASE, ANON_KEY, fetchImpl, () => NOW);

    const session = await client.verifyResetCode('Admin@Masjid.Test', ' 123456 ');
    await client.updatePassword(session.accessToken, 'a-new-long-password');

    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      type: 'recovery',
      email: 'admin@masjid.test',
      token: '123456',
    });
    expect(calls[1]?.url).toBe(`${SUPABASE}/auth/v1/user`);
    expect(calls[1]?.init?.method).toBe('PUT');
    expect((calls[1]?.init?.headers as Record<string, string>).Authorization).toBe('Bearer access-1');
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ password: 'a-new-long-password' });
  });

  it('reports a wrong code and a rejected password', async () => {
    const wrongCode = createAuthClient(SUPABASE, ANON_KEY, recordingFetch(() => json(403, { error_code: 'otp_expired' })).fetchImpl);
    expect(await kindOf(wrongCode.verifyResetCode('a@b.test', '000000'))).toBe('invalid_code');

    const weak = createAuthClient(SUPABASE, ANON_KEY, recordingFetch(() => json(422, { error_code: 'weak_password' })).fetchImpl);
    expect(await kindOf(weak.updatePassword('access-1', 'short'))).toBe('weak_password');

    const expired = createAuthClient(SUPABASE, ANON_KEY, recordingFetch(() => json(401, {})).fetchImpl);
    expect(await kindOf(expired.updatePassword('access-1', 'a-new-long-password'))).toBe('session_expired');
  });

  it('never throws from sign-out', async () => {
    const offline = createAuthClient(SUPABASE, ANON_KEY, () => Promise.reject(new TypeError('offline')));
    await expect(offline.signOut('access-1')).resolves.toBeUndefined();
  });
});

function memoryStorage(initial: string | null = null): SessionStorage & { value: string | null } {
  const storage = {
    value: initial,
    load: () => Promise.resolve(storage.value),
    save: (value: string) => {
      storage.value = value;
      return Promise.resolve();
    },
    clear: () => {
      storage.value = null;
      return Promise.resolve();
    },
  };
  return storage;
}

function session(overrides: Partial<AuthSession> = {}): AuthSession {
  return {
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
    expiresAt: NOW + 3_600_000,
    userId: 'user-1',
    email: 'admin@masjid.test',
    ...overrides,
  };
}

function fakeClient(overrides: Partial<AuthClient> = {}): AuthClient & { signOutCalls: string[] } {
  const signOutCalls: string[] = [];
  return {
    signOutCalls,
    signIn: () => Promise.resolve(session()),
    refresh: () => Promise.resolve(session({ accessToken: 'access-2', refreshToken: 'refresh-2' })),
    signOut: (accessToken) => {
      signOutCalls.push(accessToken);
      return Promise.resolve();
    },
    requestPasswordReset: () => Promise.resolve(),
    verifyResetCode: () => Promise.resolve(session()),
    updatePassword: () => Promise.resolve(),
    ...overrides,
  };
}

describe('parseStoredSession', () => {
  it('reads a complete session and rejects anything else', () => {
    expect(parseStoredSession(JSON.stringify(session()))).toEqual(session());
    expect(parseStoredSession(null)).toBeNull();
    expect(parseStoredSession('not json')).toBeNull();
    expect(parseStoredSession('null')).toBeNull();
    expect(parseStoredSession(JSON.stringify({ ...session(), refreshToken: 5 }))).toBeNull();
    expect(parseStoredSession(JSON.stringify({ accessToken: 'only' }))).toBeNull();
  });
});

describe('SessionManager', () => {
  it('saves the session on sign-in and restores it on the next launch', async () => {
    const storage = memoryStorage();
    const first = new SessionManager(fakeClient(), storage, () => NOW);
    await first.signIn('admin@masjid.test', 'pw');
    expect(storage.value).not.toBeNull();

    const second = new SessionManager(fakeClient(), storage, () => NOW);
    expect(second.getSession()).toBeNull();
    expect(await second.restore()).toEqual(session());
  });

  it('starts signed out when storage is empty, unreadable or failing', async () => {
    expect(await new SessionManager(fakeClient(), memoryStorage()).restore()).toBeNull();
    expect(await new SessionManager(fakeClient(), memoryStorage('garbage')).restore()).toBeNull();
    const failing: SessionStorage = {
      load: () => Promise.reject(new Error('keychain locked')),
      save: () => Promise.resolve(),
      clear: () => Promise.resolve(),
    };
    expect(await new SessionManager(fakeClient(), failing).restore()).toBeNull();
  });

  it('returns the current token while it is comfortably valid', async () => {
    let refreshes = 0;
    const client = fakeClient({
      refresh: () => {
        refreshes += 1;
        return Promise.resolve(session());
      },
    });
    const manager = new SessionManager(client, memoryStorage(JSON.stringify(session())), () => NOW);
    await manager.restore();
    expect(await manager.getAccessToken()).toBe('access-1');
    expect(refreshes).toBe(0);
  });

  it('refreshes once when the token is about to expire, even for concurrent callers', async () => {
    let refreshes = 0;
    const client = fakeClient({
      refresh: async (refreshToken) => {
        refreshes += 1;
        expect(refreshToken).toBe('refresh-1');
        return session({ accessToken: 'access-2', refreshToken: 'refresh-2', expiresAt: NOW + 7_200_000 });
      },
    });
    const storage = memoryStorage(JSON.stringify(session({ expiresAt: NOW + REFRESH_MARGIN_MS - 1 })));
    const manager = new SessionManager(client, storage, () => NOW);
    await manager.restore();

    const tokens = await Promise.all([manager.getAccessToken(), manager.getAccessToken(), manager.getAccessToken()]);

    expect(tokens).toEqual(['access-2', 'access-2', 'access-2']);
    expect(refreshes).toBe(1);
    expect(parseStoredSession(storage.value)?.refreshToken).toBe('refresh-2');
  });

  it('signs out locally when Supabase rejects the refresh', async () => {
    const client = fakeClient({ refresh: () => Promise.reject(new AuthError('session_expired')) });
    const storage = memoryStorage(JSON.stringify(session({ expiresAt: NOW - 1 })));
    const manager = new SessionManager(client, storage, () => NOW);
    await manager.restore();

    expect(await kindOf(manager.getAccessToken())).toBe('session_expired');
    expect(manager.getSession()).toBeNull();
    expect(storage.value).toBeNull();
  });

  it('keeps the session when the refresh only failed because the phone is offline', async () => {
    const client = fakeClient({ refresh: () => Promise.reject(new AuthError('offline')) });
    const storage = memoryStorage(JSON.stringify(session({ expiresAt: NOW - 1 })));
    const manager = new SessionManager(client, storage, () => NOW);
    await manager.restore();

    expect(await kindOf(manager.getAccessToken())).toBe('offline');
    expect(manager.getSession()).not.toBeNull();
    expect(storage.value).not.toBeNull();
  });

  it('has no token when signed out', async () => {
    expect(await kindOf(new SessionManager(fakeClient(), memoryStorage()).getAccessToken())).toBe('session_expired');
  });

  it('clears the Keychain on sign-out and tells Supabase', async () => {
    const client = fakeClient();
    const storage = memoryStorage(JSON.stringify(session()));
    const manager = new SessionManager(client, storage, () => NOW);
    await manager.restore();

    await manager.signOut();

    expect(manager.getSession()).toBeNull();
    expect(storage.value).toBeNull();
    expect(client.signOutCalls).toEqual(['access-1']);
  });
});
