import { ApiError, NetworkError, type FetchLike } from '../../api/http';
import { SNAPSHOT_DAYS } from '../../snapshot-reuse';
import { createPublicApi } from '../public-api';
import type { PublicSnapshotDoc } from '../public-rows';
import { supabaseRpc, type SupabaseProject } from '../rest';

interface RecordedCall {
  url: string;
  init: RequestInit | undefined;
  body: unknown;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function recordingFetch(respond: (fn: string, body: Record<string, unknown>) => Response): {
  fetchImpl: FetchLike;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  return {
    calls,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      calls.push({ url, init, body });
      return respond(url.slice(url.lastIndexOf('/') + 1), body);
    },
  };
}

const PROJECT: SupabaseProject = {
  url: 'https://project.supabase.test',
  publishableKey: 'sb_publishable_test',
};

const RPC = 'https://project.supabase.test/rest/v1/rpc';

// 06:30 UTC on 30 November 2026 is midday in Mumbai. Made-up test values throughout.
const NOW = new Date('2026-11-30T06:30:00Z');
const VERSION = '7-abcdef12';

function snapshotDoc(overrides: Partial<PublicSnapshotDoc> = {}): PublicSnapshotDoc {
  return {
    masjid: {
      id: 'm1',
      name: 'Test Masjid',
      timezone: 'Asia/Kolkata',
      address: null,
      latitude: null,
      longitude: null,
      history_text: null,
      phone: null,
      email: null,
      website_url: null,
      youtube_url: null,
      instagram_url: null,
      updated_at: '2026-11-30T06:00:00+00:00',
    },
    app_settings: null,
    ramadan: { is_enabled: false, ramadan_year: null, days: [] },
    announcements: [],
    prayers: [
      { prayer_date: '2026-11-30', prayer_name: 'fajr', azaan_time: null, jamaat_time: '06:00:00', qaza_time: null },
    ],
    periods: [],
    juma: [],
    hijri: { adjustment_days: 0, overrides: [] },
    events: [],
    content_version: VERSION,
    server_time: NOW.toISOString(),
    ...overrides,
  };
}

function respondWith(doc: PublicSnapshotDoc, version: string = VERSION) {
  return (fn: string): Response => {
    if (fn === 'public_content_version') {
      return jsonResponse(200, version);
    }
    if (fn === 'public_snapshot') {
      return jsonResponse(200, doc);
    }
    return jsonResponse(404, { code: 'PGRST202', message: 'Could not find the function.' });
  };
}

describe('supabaseRpc', () => {
  it('posts the arguments with the publishable key and nothing else that identifies anyone', async () => {
    const { fetchImpl, calls } = recordingFetch(() => jsonResponse(200, { ok: true }));
    const result = await supabaseRpc<{ ok: boolean }>(
      { ...PROJECT, url: 'https://project.supabase.test//' },
      'public_days',
      { p_from: '2026-12-01', p_to: '2026-12-02' },
      { fetchImpl },
    );
    expect(result).toEqual({ ok: true });
    expect(calls[0]?.url).toBe(`${RPC}/public_days`);
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.body).toEqual({ p_from: '2026-12-01', p_to: '2026-12-02' });
    expect(calls[0]?.init?.headers).toEqual({
      apikey: 'sb_publishable_test',
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
  });

  it('sends an empty object when the function takes no arguments', async () => {
    const { fetchImpl, calls } = recordingFetch(() => jsonResponse(200, 'v'));
    await expect(supabaseRpc<string>(PROJECT, 'public_content_version', undefined, { fetchImpl })).resolves.toBe('v');
    expect(calls[0]?.init?.body).toBe('{}');
  });

  it('turns a database error into an ApiError with its code and message', async () => {
    const { fetchImpl } = recordingFetch(() =>
      jsonResponse(400, { code: '22023', message: 'Give a date range that runs forwards.', details: null, hint: null }),
    );
    const error = (await supabaseRpc(PROJECT, 'public_days', {}, { fetchImpl }).catch(
      (caught: unknown) => caught,
    )) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe('22023');
    expect(error.message).toBe('Give a date range that runs forwards.');
  });

  it('adds the signed-in admin token only when one is given', async () => {
    const { fetchImpl, calls } = recordingFetch(() => jsonResponse(200, {}));
    await supabaseRpc(PROJECT, 'admin_me', {}, { fetchImpl, accessToken: 'token-123' });
    await supabaseRpc(PROJECT, 'public_content_version', {}, { fetchImpl, accessToken: null });
    await supabaseRpc(PROJECT, 'public_content_version', {}, { fetchImpl, accessToken: '' });

    expect(calls[0]?.init?.headers).toEqual({
      apikey: 'sb_publishable_test',
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer token-123',
    });
    expect((calls[1]?.init?.headers as Record<string, string>).Authorization).toBeUndefined();
    expect((calls[2]?.init?.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("reads a refusal from the masjid's own functions: the reason is in the hint", async () => {
    const { fetchImpl } = recordingFetch(() =>
      jsonResponse(422, {
        code: 'PT422',
        message: "fajr: Azaan time cannot be after Jama'at time.",
        details: null,
        hint: 'validation_error',
      }),
    );
    const error = (await supabaseRpc(PROJECT, 'admin_schedule_save', {}, { fetchImpl }).catch(
      (caught: unknown) => caught,
    )) as ApiError;
    expect(error.status).toBe(422);
    expect(error.code).toBe('validation_error');
    expect(error.message).toBe("fajr: Azaan time cannot be after Jama'at time.");
    expect(error.hasReadableMessage).toBe(true);
  });

  it('does not treat a hint on any other error as a reason', async () => {
    const { fetchImpl } = recordingFetch(() =>
      jsonResponse(404, {
        code: 'PGRST202',
        message: 'Could not find the function public.admin_me in the schema cache',
        details: null,
        hint: 'Perhaps you meant to call the function public.admin_hijri',
      }),
    );
    const error = (await supabaseRpc(PROJECT, 'admin_me', {}, { fetchImpl }).catch(
      (caught: unknown) => caught,
    )) as ApiError;
    expect(error.code).toBe('PGRST202');
    expect(error.hasReadableMessage).toBe(false);

    const odd: unknown[] = [
      { code: 'PT422', message: 'm', hint: null },
      { code: 'PT422', message: 'm', hint: 'Try something else.' },
      { code: 'PT422', message: '', hint: 'validation_error' },
      { code: 'P0001', message: 'm', hint: 'validation_error' },
      // An answer from the gateway in front of the Data API has no code at all.
      { message: 'Invalid API key', hint: 'Double check your Supabase key.' },
    ];
    for (const body of odd) {
      const { fetchImpl: answering } = recordingFetch(() => jsonResponse(422, body));
      const refused = (await supabaseRpc(PROJECT, 'admin_me', {}, { fetchImpl: answering }).catch(
        (caught: unknown) => caught,
      )) as ApiError;
      expect(refused).toBeInstanceOf(ApiError);
      expect(refused.hasReadableMessage).toBe(false);
      expect(refused.code).not.toBe('validation_error');
    }
  });

  it('returns null when a function answers with nothing', async () => {
    const fetchImpl: FetchLike = async () => new Response(null, { status: 204 });
    await expect(supabaseRpc(PROJECT, 'admin_masjid_update', {}, { fetchImpl })).resolves.toBeNull();
  });

  it('copes with an error answer that is not JSON', async () => {
    const fetchImpl: FetchLike = async () => new Response('<html>Bad gateway</html>', { status: 502 });
    const error = (await supabaseRpc(PROJECT, 'public_days', {}, { fetchImpl }).catch(
      (caught: unknown) => caught,
    )) as ApiError;
    expect(error.status).toBe(502);
    expect(error.code).toBe('unknown_error');
  });

  it('reports an unreadable success body as an ApiError', async () => {
    const fetchImpl: FetchLike = async () => new Response('not json', { status: 200 });
    const error = (await supabaseRpc(PROJECT, 'public_days', {}, { fetchImpl }).catch(
      (caught: unknown) => caught,
    )) as ApiError;
    expect(error.code).toBe('invalid_response');
  });

  it('reports a failed connection and a timeout as a NetworkError', async () => {
    const failing: FetchLike = () => Promise.reject(new TypeError('Network request failed'));
    await expect(supabaseRpc(PROJECT, 'public_days', {}, { fetchImpl: failing })).rejects.toBeInstanceOf(
      NetworkError,
    );
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    await expect(
      supabaseRpc(PROJECT, 'public_days', {}, { fetchImpl: hanging, timeoutMs: 10 }),
    ).rejects.toBeInstanceOf(NetworkError);
  });
});

describe('createPublicApi', () => {
  describe('fetchSnapshot with nothing saved', () => {
    it('downloads two weeks starting on the masjid date, in one request', async () => {
      const { fetchImpl, calls } = recordingFetch(respondWith(snapshotDoc()));
      const snapshot = await createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW);

      expect(calls.map((call) => call.url)).toEqual([`${RPC}/public_snapshot`]);
      expect(calls[0]?.body).toEqual({ p_from: '2026-11-30', p_to: '2026-12-13' });
      expect(snapshot.fetchedAt).toBe(NOW.toISOString());
      expect(snapshot.config.masjid.name).toBe('Test Masjid');
      expect(snapshot.config.contentVersion).toBe(VERSION);
      expect(snapshot.days).toHaveLength(SNAPSHOT_DAYS);
      expect(snapshot.days[0]?.prayers[0]?.jamaatTime).toBe('06:00');
    });

    it('uses the Mumbai date even when the device clock is still on the previous UTC day', async () => {
      const { fetchImpl, calls } = recordingFetch(respondWith(snapshotDoc()));
      // 19:00 UTC on 30 November is 00:30 on 1 December in Mumbai.
      await createPublicApi(PROJECT, fetchImpl).fetchSnapshot(new Date('2026-11-30T19:00:00Z'));
      expect(calls[0]?.body).toEqual({ p_from: '2026-12-01', p_to: '2026-12-14' });
    });

    it('reports an unreachable project as offline', async () => {
      const fetchImpl: FetchLike = () => Promise.reject(new TypeError('Network request failed'));
      await expect(createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW)).rejects.toMatchObject({
        name: 'ContentError',
        kind: 'offline',
      });
    });

    it('reports a failure answer as a server error', async () => {
      const { fetchImpl } = recordingFetch(() => jsonResponse(503, { message: 'Unavailable' }));
      await expect(createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW)).rejects.toMatchObject({
        name: 'ContentError',
        kind: 'server',
      });
    });

    it('reports a project with no masjid set up as a server error', async () => {
      const { fetchImpl } = recordingFetch(respondWith(snapshotDoc({ masjid: null })));
      await expect(createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW)).rejects.toMatchObject({
        name: 'ContentError',
        kind: 'server',
      });
    });
  });

  describe('fetchSnapshot with saved content', () => {
    async function savedSnapshot() {
      const { fetchImpl } = recordingFetch(respondWith(snapshotDoc()));
      return createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW);
    }

    it('asks only for the version and keeps the saved content when nothing changed', async () => {
      const saved = await savedSnapshot();
      const later = new Date('2026-12-02T03:00:00Z');
      const { fetchImpl, calls } = recordingFetch(respondWith(snapshotDoc()));
      const snapshot = await createPublicApi(PROJECT, fetchImpl).fetchSnapshot(later, saved);

      expect(calls.map((call) => call.url)).toEqual([`${RPC}/public_content_version`]);
      expect(calls[0]?.body).toEqual({});
      expect(snapshot.fetchedAt).toBe(later.toISOString());
      expect(snapshot.config).toBe(saved.config);
      expect(snapshot.days[0]?.date).toBe('2026-12-02');
      expect(snapshot.days).toHaveLength(SNAPSHOT_DAYS - 2);
    });

    it('downloads again when the committee has changed something', async () => {
      const saved = await savedSnapshot();
      const changed = snapshotDoc({
        content_version: '8-abcdef12',
        prayers: [
          { prayer_date: '2026-11-30', prayer_name: 'fajr', azaan_time: null, jamaat_time: '06:15:00', qaza_time: null },
        ],
      });
      const { fetchImpl, calls } = recordingFetch(respondWith(changed, '8-abcdef12'));
      const snapshot = await createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW, saved);

      expect(calls.map((call) => call.url)).toEqual([`${RPC}/public_content_version`, `${RPC}/public_snapshot`]);
      expect(snapshot.config.contentVersion).toBe('8-abcdef12');
      expect(snapshot.days[0]?.prayers[0]?.jamaatTime).toBe('06:15');
    });

    it('downloads again when an announcement has gone live or expired', async () => {
      const saved = await savedSnapshot();
      const { fetchImpl, calls } = recordingFetch(respondWith(snapshotDoc(), '7-99999999'));
      await createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW, saved);
      expect(calls).toHaveLength(2);
    });

    it('downloads again without asking for the version once less than a week ahead is saved', async () => {
      const saved = await savedSnapshot();
      const eightDaysOn = new Date('2026-12-08T06:30:00Z');
      const { fetchImpl, calls } = recordingFetch(respondWith(snapshotDoc()));
      const snapshot = await createPublicApi(PROJECT, fetchImpl).fetchSnapshot(eightDaysOn, saved);

      expect(calls.map((call) => call.url)).toEqual([`${RPC}/public_snapshot`]);
      expect(calls[0]?.body).toEqual({ p_from: '2026-12-08', p_to: '2026-12-21' });
      expect(snapshot.days).toHaveLength(SNAPSHOT_DAYS);
    });

    it('downloads again when the saved content has no version', async () => {
      const saved = await savedSnapshot();
      const unversioned = { ...saved, config: { ...saved.config, contentVersion: null } };
      const { fetchImpl, calls } = recordingFetch(respondWith(snapshotDoc()));
      await createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW, unversioned);
      expect(calls.map((call) => call.url)).toEqual([`${RPC}/public_snapshot`]);
    });

    it('downloads again when the version answer is not text', async () => {
      const saved = await savedSnapshot();
      const { fetchImpl, calls } = recordingFetch((fn) =>
        fn === 'public_content_version' ? jsonResponse(200, null) : jsonResponse(200, snapshotDoc()),
      );
      await createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW, saved);
      expect(calls).toHaveLength(2);
    });

    it('reports offline, and does not hand back the saved content as if it were checked', async () => {
      const saved = await savedSnapshot();
      const fetchImpl: FetchLike = () => Promise.reject(new TypeError('Network request failed'));
      await expect(createPublicApi(PROJECT, fetchImpl).fetchSnapshot(NOW, saved)).rejects.toMatchObject({
        name: 'ContentError',
        kind: 'offline',
      });
    });
  });

  it('fetches a single day with its timings', async () => {
    const { fetchImpl, calls } = recordingFetch(() =>
      jsonResponse(200, {
        prayers: [
          { prayer_date: '2026-12-25', prayer_name: 'asr', azaan_time: null, jamaat_time: '16:45:00', qaza_time: null },
        ],
        juma: [{ effective_date: '2026-11-20', slot_number: 1, azaan_time: null, jamaat_time: '13:15:00' }],
      }),
    );
    const day = await createPublicApi(PROJECT, fetchImpl).fetchDay('2026-12-25');

    expect(calls[0]?.url).toBe(`${RPC}/public_days`);
    expect(calls[0]?.body).toEqual({ p_from: '2026-12-25', p_to: '2026-12-25' });
    expect(day?.date).toBe('2026-12-25');
    expect(day?.prayers.map((item) => item.prayer)).toEqual(['asr']);
    // 25 December 2026 is a Friday.
    expect(day?.juma).toEqual([{ slot: 1, azaanTime: null, jamaatTime: '13:15' }]);
    expect(day?.hijri?.label).toBe('16 Rajab 1448 AH');
  });

  it('returns nothing for a day it cannot read', async () => {
    const { fetchImpl } = recordingFetch(() => jsonResponse(200, {}));
    await expect(createPublicApi(PROJECT, fetchImpl).fetchDay('soon')).resolves.toBeNull();
  });

  it('fetches a calendar month without the timings', async () => {
    const { fetchImpl, calls } = recordingFetch(() =>
      jsonResponse(200, {
        events: [
          {
            id: 'e1',
            title: 'Test event',
            category: 'masjid',
            description: null,
            recommended_acts: null,
            gregorian_date: '2027-02-15',
            hijri_month: null,
            hijri_day: null,
          },
        ],
      }),
    );
    const month = await createPublicApi(PROJECT, fetchImpl).fetchCalendarMonth('2027-02');

    expect(calls[0]?.url).toBe(`${RPC}/public_days`);
    expect(calls[0]?.body).toEqual({ p_from: '2027-02-01', p_to: '2027-02-28', p_with_timings: false });
    expect(month.days).toHaveLength(28);
    expect(month.days[14]?.events.map((item) => item.title)).toEqual(['Test event']);
    expect(month.days[7]?.hijri?.label).toBe('1 Ramadan 1448 AH');
  });

  it('refuses a month it cannot read without calling the project', async () => {
    const { fetchImpl, calls } = recordingFetch(() => jsonResponse(200, {}));
    await expect(createPublicApi(PROJECT, fetchImpl).fetchCalendarMonth('2026-13')).rejects.toMatchObject({
      name: 'ContentError',
      kind: 'server',
    });
    expect(calls).toHaveLength(0);
  });

  it('reports failures while fetching a day or a month', async () => {
    const offline: FetchLike = () => Promise.reject(new TypeError('Network request failed'));
    await expect(createPublicApi(PROJECT, offline).fetchDay('2026-12-25')).rejects.toMatchObject({ kind: 'offline' });
    const { fetchImpl } = recordingFetch(() => jsonResponse(500, { message: 'Broken' }));
    await expect(createPublicApi(PROJECT, fetchImpl).fetchCalendarMonth('2026-12')).rejects.toMatchObject({
      kind: 'server',
    });
  });
});
