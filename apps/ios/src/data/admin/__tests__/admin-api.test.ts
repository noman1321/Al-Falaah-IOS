import { ApiError, NetworkError, type FetchLike } from '../../api/http';
import { AuthError } from '../../auth/supabase-auth';
import type { SupabaseProject } from '../../supabase/rest';
import { createAdminApi } from '../admin-api';
import { describeAdminError } from '../admin-errors';

// Made-up test values throughout; none of these are masjid timings.
const PROJECT: SupabaseProject = {
  url: 'https://project.supabase.test',
  publishableKey: 'sb_publishable_test',
};

const RPC = 'https://project.supabase.test/rest/v1/rpc/';

interface RecordedCall {
  fn: string;
  method: string;
  apikey: string | undefined;
  authorization: string | undefined;
  args: unknown;
}

function setup(respond: (fn: string) => Response = () => new Response('{}', { status: 200 })) {
  const calls: RecordedCall[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const fn = url.startsWith(RPC) ? url.slice(RPC.length) : url;
    calls.push({
      fn,
      method: init?.method ?? 'GET',
      apikey: headers.apikey,
      authorization: headers.Authorization,
      args: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    return respond(fn);
  };
  let tokenRequests = 0;
  const api = createAdminApi(
    PROJECT,
    () => {
      tokenRequests += 1;
      return Promise.resolve(`token-${tokenRequests}`);
    },
    fetchImpl,
  );
  return { api, calls };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createAdminApi', () => {
  it('asks for a fresh token on every call and sends it with the publishable key', async () => {
    const { api, calls } = setup();
    await api.getMe();
    await api.listJuma();
    expect(calls.map((call) => [call.method, call.fn, call.apikey, call.authorization])).toEqual([
      ['POST', 'admin_me', 'sb_publishable_test', 'Bearer token-1'],
      ['POST', 'admin_juma_list', 'sb_publishable_test', 'Bearer token-2'],
    ]);
    expect(calls[0]?.args).toEqual({});
  });

  it('does not send a request when no token can be obtained', async () => {
    const calls: string[] = [];
    const api = createAdminApi(
      PROJECT,
      () => Promise.reject(new AuthError('session_expired')),
      async (url) => {
        calls.push(url);
        return new Response('{}');
      },
    );
    await expect(api.getMe()).rejects.toBeInstanceOf(AuthError);
    expect(calls).toEqual([]);
  });

  it('saves and publishes a day of prayer timings', async () => {
    const { api, calls } = setup();
    const prayers = [{ prayer_name: 'fajr' as const, azaan_time: '05:15', jamaat_time: '05:30', qaza_time: null }];

    await api.getScheduleDay('2026-12-04');
    await api.saveScheduleDay('2026-12-04', prayers);
    await api.publishScheduleDay('2026-12-04', true);

    expect(calls.map((call) => [call.fn, call.args])).toEqual([
      ['admin_schedule_day', { p_day: '2026-12-04' }],
      ['admin_schedule_save', { p_day: '2026-12-04', p_prayers: prayers }],
      ['admin_schedule_publish', { p_day: '2026-12-04', p_confirm: true, p_notify: true }],
    ]);
  });

  it('sends ranges with from and to, and always confirms a publish', async () => {
    const { api, calls } = setup();
    await api.saveScheduleRange('2026-12-01', '2026-12-31', []);
    await api.publishScheduleRange('2026-12-01', '2026-12-31', false);
    await api.savePeriodsRange('2026-12-01', '2026-12-07', []);
    await api.publishPeriodsRange('2026-12-01', '2026-12-07');

    expect(calls.map((call) => [call.fn, call.args])).toEqual([
      ['admin_schedule_save_range', { p_from: '2026-12-01', p_to: '2026-12-31', p_prayers: [] }],
      [
        'admin_schedule_publish_range',
        { p_from: '2026-12-01', p_to: '2026-12-31', p_confirm: true, p_notify: false },
      ],
      ['admin_periods_save_range', { p_from: '2026-12-01', p_to: '2026-12-07', p_periods: [] }],
      ['admin_periods_publish_range', { p_from: '2026-12-01', p_to: '2026-12-07', p_confirm: true }],
    ]);
  });

  it('covers Juma and prayer periods', async () => {
    const { api, calls } = setup();
    const slots = [{ slot_number: 1 as const, azaan_time: null, jamaat_time: '13:15' }];
    const periods = [{ period_name: 'tulu' as const, start_time: '06:55', end_time: null, description: null }];
    await api.saveJuma('2026-12-04', slots);
    await api.publishJuma('2026-12-04', false);
    await api.deleteJuma('2026-12-04');
    await api.getPeriodsDay('2026-12-04');
    await api.savePeriodsDay('2026-12-04', periods);
    await api.publishPeriodsDay('2026-12-04');
    await api.deletePeriodsDay('2026-12-04');

    expect(calls.map((call) => [call.fn, call.args])).toEqual([
      ['admin_juma_save', { p_effective_date: '2026-12-04', p_slots: slots }],
      ['admin_juma_publish', { p_effective_date: '2026-12-04', p_confirm: true, p_notify: false }],
      ['admin_juma_delete', { p_effective_date: '2026-12-04' }],
      ['admin_periods_day', { p_day: '2026-12-04' }],
      ['admin_periods_save', { p_day: '2026-12-04', p_periods: periods }],
      ['admin_periods_publish', { p_day: '2026-12-04', p_confirm: true }],
      ['admin_periods_delete', { p_day: '2026-12-04' }],
    ]);
  });

  it('covers announcements and events', async () => {
    const { api, calls } = setup();
    const announcement = { title: 'T', body: 'B', category: null, publish_at: null, expires_at: null };
    const event = {
      title: 'E',
      category: 'masjid' as const,
      description: null,
      recommended_acts: null,
      gregorian_date: '2026-12-04',
      hijri_month: null,
      hijri_day: null,
    };
    await api.listAnnouncements(50, 0);
    await api.createAnnouncement(announcement);
    await api.updateAnnouncement('a-1', { title: 'T2' });
    await api.publishAnnouncement('a-1', true);
    await api.unpublishAnnouncement('a-1');
    await api.deleteAnnouncement('a-1');
    await api.listEvents();
    await api.createEvent(event);
    await api.updateEvent('e-1', { title: 'E2' });
    await api.publishEvent('e-1');
    await api.unpublishEvent('e-1');
    await api.deleteEvent('e-1');

    expect(calls.map((call) => [call.fn, call.args])).toEqual([
      ['admin_announcements_list', { p_limit: 50, p_offset: 0 }],
      ['admin_announcement_create', { p_announcement: announcement }],
      ['admin_announcement_update', { p_id: 'a-1', p_changes: { title: 'T2' } }],
      ['admin_announcement_publish', { p_id: 'a-1', p_confirm: true, p_send_push: true }],
      ['admin_announcement_unpublish', { p_id: 'a-1' }],
      ['admin_announcement_delete', { p_id: 'a-1' }],
      ['admin_events_list', {}],
      ['admin_event_create', { p_event: event }],
      ['admin_event_update', { p_id: 'e-1', p_changes: { title: 'E2' } }],
      ['admin_event_set_published', { p_id: 'e-1', p_published: true, p_confirm: true }],
      ['admin_event_set_published', { p_id: 'e-1', p_published: false }],
      ['admin_event_delete', { p_id: 'e-1' }],
    ]);
  });

  it('covers Ramadan, settings, admin accounts and the audit log', async () => {
    const { api, calls } = setup((fn) =>
      fn === 'admin_masjid_update' || fn === 'admin_app_settings_update'
        ? new Response(null, { status: 204 })
        : new Response('{}', { status: 200 }),
    );
    const masjid = {
      name: 'Test Masjid',
      address: null,
      latitude: null,
      longitude: null,
      history_text: null,
      phone: null,
      email: null,
      website_url: null,
      youtube_url: null,
      instagram_url: null,
    };
    const settings = {
      minimum_supported_app_version: null,
      latest_app_version: '1.0.0',
      update_banner_title: null,
      update_banner_body: null,
      update_banner_url: null,
      is_update_banner_enabled: false,
      developer_contact: null,
    };
    await api.getRamadan();
    await api.saveRamadanSettings(true, 1448);
    await api.saveRamadanSchedule([]);
    await api.publishRamadanSchedule();
    await expect(api.updateMasjid(masjid)).resolves.toBeUndefined();
    await expect(api.updateAppSettings(settings)).resolves.toBeUndefined();
    await api.listUsers();
    await api.createUser('new@masjid.test', 'a-temporary-password', 'editor');
    await api.updateUser('p-1', { is_active: false });
    await api.listAuditLogs(50, 100);

    expect(calls.map((call) => [call.fn, call.args])).toEqual([
      ['admin_ramadan', {}],
      ['admin_ramadan_save_settings', { p_is_enabled: true, p_ramadan_year: 1448 }],
      ['admin_ramadan_save_schedule', { p_days: [] }],
      ['admin_ramadan_publish', { p_confirm: true }],
      ['admin_masjid_update', { p_masjid: masjid }],
      ['admin_app_settings_update', { p_settings: settings }],
      ['admin_users_list', {}],
      [
        'admin_user_create',
        { p_email: 'new@masjid.test', p_password: 'a-temporary-password', p_role: 'editor' },
      ],
      ['admin_user_update', { p_id: 'p-1', p_changes: { is_active: false } }],
      ['admin_audit_logs', { p_limit: 50, p_offset: 100 }],
    ]);
  });

  it('never puts an identifier in the address, so it cannot reach another function', async () => {
    const { api, calls } = setup();
    await api.deleteEvent('../admin_users_list');
    expect(calls[0]?.fn).toBe('admin_event_delete');
    expect(calls[0]?.args).toEqual({ p_id: '../admin_users_list' });
  });

  describe('Hijri date settings', () => {
    const override = {
      gregorian_date: '2026-12-25',
      hijri_year: 1448,
      hijri_month: 7,
      hijri_day: 15,
      reason: 'Test',
      updated_at: '2026-12-01T00:00:00+00:00',
    };

    it('works out today from the Umm al-Qura calendar and the adjustment', async () => {
      // 25 December 2026 is 16 Rajab 1448 in the Umm al-Qura calendar.
      const plain = setup(() => json(200, { adjustment_days: 0, today: '2026-12-25', overrides: [] }));
      const hijri = await plain.api.getHijri();
      expect(plain.calls[0]?.fn).toBe('admin_hijri');
      expect(hijri.today).toBe('2026-12-25');
      expect(hijri.today_hijri).toEqual({
        year: 1448,
        month: 7,
        day: 16,
        month_name: 'Rajab',
        label: '16 Rajab 1448 AH',
        is_override: false,
      });

      const shifted = setup(() => json(200, { adjustment_days: -1, today: '2026-12-25', overrides: [] }));
      const saved = await shifted.api.saveHijriAdjustment(-1);
      expect(shifted.calls[0]).toMatchObject({
        fn: 'admin_hijri_save_adjustment',
        args: { p_adjustment_days: -1 },
      });
      expect(saved.today_hijri?.label).toBe('15 Rajab 1448 AH');
      expect(saved.today_hijri?.is_override).toBe(false);
    });

    it("uses the committee's own entry for today when there is one", async () => {
      const { api, calls } = setup(() =>
        json(200, { adjustment_days: 2, today: '2026-12-25', overrides: [override] }),
      );
      const input = { hijri_year: 1448, hijri_month: 7, hijri_day: 15, reason: 'Test' };
      const hijri = await api.saveHijriOverride('2026-12-25', input);

      expect(calls[0]).toMatchObject({
        fn: 'admin_hijri_save_override',
        args: { p_gregorian_date: '2026-12-25', p_override: input },
      });
      expect(hijri.overrides).toEqual([override]);
      expect(hijri.today_hijri?.label).toBe('15 Rajab 1448 AH');
      expect(hijri.today_hijri?.is_override).toBe(true);
    });

    it('ignores an override for another date', async () => {
      const { api } = setup(() =>
        json(200, {
          adjustment_days: 0,
          today: '2026-12-25',
          overrides: [{ ...override, gregorian_date: '2026-12-26' }],
        }),
      );
      const hijri = await api.getHijri();
      expect(hijri.today_hijri?.label).toBe('16 Rajab 1448 AH');
      expect(hijri.today_hijri?.is_override).toBe(false);
    });

    it('shows no Islamic date rather than a wrong one when the answer cannot be read', async () => {
      const { api } = setup(() => json(200, { adjustment_days: 0, today: 'soon', overrides: null }));
      const hijri = await api.getHijri();
      expect(hijri.today_hijri).toBeNull();
      expect(hijri.overrides).toEqual([]);
    });

    it('removes an override', async () => {
      const { api, calls } = setup(() => new Response(null, { status: 204 }));
      await expect(api.deleteHijriOverride('2026-12-25')).resolves.toBeUndefined();
      expect(calls[0]).toMatchObject({
        fn: 'admin_hijri_delete_override',
        args: { p_gregorian_date: '2026-12-25' },
      });
    });
  });

  it('passes on a refusal with the reason and the sentence from the database', async () => {
    const { api } = setup(() =>
      json(403, {
        code: 'PT403',
        message: 'Your role does not allow this action.',
        details: null,
        hint: 'permission_denied',
      }),
    );
    const error = (await api.publishRamadanSchedule().catch((caught: unknown) => caught)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
    expect(error.code).toBe('permission_denied');
    expect(describeAdminError(error)).toEqual({
      kind: 'forbidden',
      message: 'Your role does not allow this action.',
    });
  });

  it('reports an unreachable project as offline', async () => {
    const api = createAdminApi(
      PROJECT,
      () => Promise.resolve('token'),
      () => Promise.reject(new TypeError('Network request failed')),
    );
    const error: unknown = await api.getMe().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NetworkError);
    expect(describeAdminError(error).kind).toBe('offline');
  });
});

describe('describeAdminError', () => {
  /** An answer written by the masjid's own database functions. */
  const own = (status: number, code: string, message: string) => new ApiError(status, code, message, true);

  it('ends the session for an expired sign-in or a 401', () => {
    expect(describeAdminError(new AuthError('session_expired')).kind).toBe('signed-out');
    expect(describeAdminError(own(401, 'unauthenticated', 'Sign in is required.')).kind).toBe('signed-out');
    // What the Data API itself answers when the token has expired or is missing.
    expect(describeAdminError(new ApiError(401, 'PGRST301', 'JWT expired')).kind).toBe('signed-out');
    expect(describeAdminError(new ApiError(401, '42501', 'permission denied for function admin_me')).kind).toBe(
      'signed-out',
    );
  });

  it('reports a role refusal with the sentence from the database', () => {
    expect(describeAdminError(own(403, 'permission_denied', 'Your role does not allow this action.'))).toEqual({
      kind: 'forbidden',
      message: 'Your role does not allow this action.',
    });
    expect(
      describeAdminError(own(403, 'permission_denied', 'This account is not an authorised admin for this masjid.')),
    ).toEqual({ kind: 'forbidden', message: 'This account is not an authorised admin for this masjid.' });
  });

  it('says nothing was saved when offline', () => {
    const offline = describeAdminError(new NetworkError());
    expect(offline.kind).toBe('offline');
    expect(offline.message).toContain('Nothing was saved');
    expect(describeAdminError(new AuthError('offline')).kind).toBe('offline');
  });

  it('never shows a technical message from Supabase or Postgres', () => {
    const technical = [
      new ApiError(500, 'XX000', 'internal error: relation "admin_profiles" at character 81'),
      new ApiError(404, 'PGRST202', 'Could not find the function public.admin_me(p_x) in the schema cache'),
      new ApiError(400, '22P02', 'invalid input syntax for type uuid: "e-1"'),
      new ApiError(403, '42501', 'permission denied for table change_audit_logs'),
      new ApiError(502, 'unknown_error', '<html>Bad gateway</html>'),
      new ApiError(401, 'unknown_error', 'Invalid API key'),
      new ApiError(200, 'invalid_response', ''),
    ];
    for (const error of technical) {
      const failure = describeAdminError(error);
      expect(failure.message).not.toContain(error.message || 'never');
      expect(failure.message).not.toMatch(/relation|function|syntax|table|html|API key/i);
      expect(failure.message.length).toBeGreaterThan(10);
    }
    expect(describeAdminError(technical[0]).message).toContain('Nothing was saved');
    expect(describeAdminError(technical[2]).kind).toBe('other');
    expect(describeAdminError(technical[3]).kind).toBe('forbidden');
  });

  it('shows validation messages as they were written', () => {
    expect(
      describeAdminError(own(422, 'validation_error', "fajr: Azaan time cannot be after Jama'at time.")),
    ).toEqual({ kind: 'validation', message: "fajr: Azaan time cannot be after Jama'at time." });
    expect(describeAdminError(own(400, 'range_too_large', 'Choose a range of at most 62 days.'))).toEqual({
      kind: 'validation',
      message: 'Choose a range of at most 62 days.',
    });
  });

  it('shows the sentence for other refusals from the database', () => {
    expect(
      describeAdminError(
        own(409, 'last_owner', 'This is the only active owner. Make another account an owner first.'),
      ),
    ).toEqual({
      kind: 'other',
      message: 'This is the only active owner. Make another account an owner first.',
    });
    expect(describeAdminError(own(404, 'not_found', 'Announcement not found.')).message).toBe(
      'Announcement not found.',
    );
    expect(
      describeAdminError(own(503, 'auth_admin_not_configured', 'Creating admin accounts is not set up yet.')),
    ).toEqual({ kind: 'other', message: 'Creating admin accounts is not set up yet.' });
  });

  it('has a fixed message for the rate limit and a safe default for anything else', () => {
    expect(describeAdminError(own(429, 'rate_limited', 'Too many requests.')).message).toContain('Too many');
    expect(describeAdminError(new Error('boom'))).toEqual({
      kind: 'other',
      message: 'Something went wrong. Please try again.',
    });
  });
});
