import { ApiError, NetworkError, type FetchLike } from '../../api/http';
import { registerDevice } from '../device-api';
import type { SupabaseProject } from '../rest';

const PROJECT: SupabaseProject = {
  url: 'https://project.supabase.test',
  publishableKey: 'sb_publishable_test',
};

const INSTALLATION = '11111111-1111-4111-8111-111111111111';

const MUTED = {
  push_token: null,
  app_version: '1.0.0',
  notification_permission_status: 'denied' as const,
  push_enabled: false,
};

describe('registerDevice', () => {
  it('sends the installation id and the registration, and nothing that identifies a person', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ installation_id: INSTALLATION, push_enabled: false }), { status: 200 });
    };

    await expect(registerDevice(PROJECT, INSTALLATION, MUTED, fetchImpl)).resolves.toBeUndefined();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://project.supabase.test/rest/v1/rpc/register_device');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      p_installation_id: INSTALLATION,
      p_registration: MUTED,
    });
    // The publishable key only: a worshipper is never signed in.
    expect(calls[0]?.init?.headers).toEqual({
      apikey: 'sb_publishable_test',
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
  });

  it('reports a refusal and an unreachable project so the caller can try again later', async () => {
    const refused: FetchLike = async () =>
      new Response(
        JSON.stringify({ code: 'PT429', message: 'Too many requests. Please wait and try again.', hint: 'rate_limited' }),
        { status: 429 },
      );
    const error = (await registerDevice(PROJECT, INSTALLATION, MUTED, refused).catch(
      (caught: unknown) => caught,
    )) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(429);
    expect(error.code).toBe('rate_limited');

    const offline: FetchLike = () => Promise.reject(new TypeError('Network request failed'));
    await expect(registerDevice(PROJECT, INSTALLATION, MUTED, offline)).rejects.toBeInstanceOf(NetworkError);
  });
});
