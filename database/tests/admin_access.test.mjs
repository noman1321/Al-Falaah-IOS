// Who may do what in the admin area. Runs the real migrations on PGlite and
// calls the admin functions the way Supabase's Data API does: as the
// "authenticated" (or "anon") database role with the caller's user id.
//
// All values here are made-up test data, not masjid timings.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, beforeEach, describe, test } from 'node:test';

import {
  ADMIN,
  AUTH_STUB,
  EDITOR,
  INACTIVE_ADMIN,
  NET_STUB,
  OTHER_MASJID,
  OTHER_MASJID_OWNER,
  OUTSIDER,
  OWNER,
  boot,
  refused,
} from '../test-support/pglite.mjs';

const DAY = '2026-11-30';
const PRAYERS = [
  { prayer_name: 'fajr', azaan_time: '05:40', jamaat_time: '06:00', qaza_time: '06:50' },
  { prayer_name: 'dhuhr', azaan_time: '13:00', jamaat_time: '13:30', qaza_time: null },
  { prayer_name: 'asr', azaan_time: '16:30', jamaat_time: '16:45', qaza_time: null },
  { prayer_name: 'maghrib', azaan_time: '18:05', jamaat_time: '18:08', qaza_time: null },
  { prayer_name: 'isha', azaan_time: '19:45', jamaat_time: '20:00', qaza_time: null },
];

// The functions the app may call. Anything else in the database is internal.
const ANYONE_MAY_CALL = [
  'public_content_version',
  'public_days',
  'public_masjid_id',
  'public_snapshot',
  'register_device',
];

let T;
/** @type {{ name: string, args: Record<string, unknown> }[]} */
let adminFunctions;

const DUMMY = {
  date: () => DAY,
  jsonb: () => ({}),
  uuid: () => randomUUID(),
  boolean: () => true,
  integer: () => 1,
  text: () => 'x',
};

before(async () => {
  T = await boot({ before: NET_STUB + AUTH_STUB });
  const found = await T.rows(`
    SELECT p.proname AS name, p.proargnames AS names,
           ARRAY(
             SELECT format_type(t.type, NULL)
             FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY AS t(type, position)
             ORDER BY t.position
           ) AS types
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'admin\\_%'
    ORDER BY p.proname`);
  adminFunctions = found.map((fn) => ({
    name: fn.name,
    args: Object.fromEntries(
      (fn.names ?? []).map((argument, index) => {
        const make = DUMMY[fn.types[index]];
        assert.ok(make, `${fn.name}: no test value for type ${fn.types[index]}`);
        return [argument, make()];
      }),
    ),
  }));
});

beforeEach(async () => {
  await T.reset();
});

async function audit(entityType) {
  const page = await T.call(OWNER, 'admin_audit_logs', {
    p_limit: 100,
    p_entity_type: entityType ?? null,
  });
  return page.items;
}

async function publicPrayers(day) {
  const days = await T.callAnon('public_days', { p_from: day, p_to: day, p_with_timings: true });
  return days.prayers;
}

async function setUpSignInService(answer) {
  await T.db.exec(`
    INSERT INTO vault.decrypted_secrets (name, decrypted_secret) VALUES
      ('alfalaah_project_url', 'https://project.test/'),
      ('alfalaah_service_key', 'test-secret-key-value');
  `);
  if (answer) {
    await T.db.query(`INSERT INTO extensions.next_answer (status, content) VALUES ($1, $2)`, [
      answer.status,
      answer.content,
    ]);
  }
}

describe('every admin function checks who is calling', () => {
  test('there are admin functions to check', () => {
    assert.ok(adminFunctions.length >= 40, `found ${adminFunctions.length}`);
    assert.ok(adminFunctions.some((fn) => fn.name === 'admin_schedule_publish'));
  });

  test('none can be run without signing in', async () => {
    for (const fn of adminFunctions) {
      await assert.rejects(
        T.callAnon(fn.name, fn.args),
        /permission denied for function/,
        `${fn.name} must not be callable by anon`,
      );
    }
  });

  test('none accepts a signed-in role that has no user id', async () => {
    for (const fn of adminFunctions) {
      await refused(T.call(null, fn.name, fn.args), 401, 'unauthenticated');
    }
  });

  test('none accepts a signed-in user who is not an admin', async () => {
    for (const fn of adminFunctions) {
      await refused(T.call(OUTSIDER, fn.name, fn.args), 403, 'permission_denied');
    }
  });

  test('none accepts an admin of another masjid', async () => {
    for (const fn of adminFunctions) {
      await refused(T.call(OTHER_MASJID_OWNER, fn.name, fn.args), 403, 'permission_denied');
    }
  });

  test('none accepts a deactivated admin', async () => {
    for (const fn of adminFunctions) {
      await refused(T.call(INACTIVE_ADMIN, fn.name, fn.args), 403, 'permission_denied');
    }
  });

  test('each one identifies the caller before doing anything else', async () => {
    const sources = await T.rows(`
      SELECT p.proname AS name, p.prosecdef AS definer, p.prosrc AS source
      FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'admin\\_%'`);
    for (const fn of sources) {
      assert.equal(fn.definer, true, `${fn.name} must run with its owner's rights`);
      const declarations = fn.source.split(/\bBEGIN\b/)[0];
      assert.match(
        declarations,
        /v_ctx admin_ctx := adm_enter\(/,
        `${fn.name} must call adm_enter() before its first statement`,
      );
    }
  });
});

describe('what the app can reach', () => {
  async function callable(role) {
    const found = await T.rows(
      `SELECT DISTINCT p.proname AS name
       FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace
         AND p.prorettype <> 'trigger'::regtype
         AND has_function_privilege($1, p.oid, 'EXECUTE')
       ORDER BY 1`,
      [role],
    );
    return found.map((fn) => fn.name);
  }

  test('without signing in: only the public reads and device sign-up', async () => {
    assert.deepEqual(await callable('anon'), ANYONE_MAY_CALL);
  });

  test('signed in: the same, plus the admin functions', async () => {
    const expected = [...ANYONE_MAY_CALL, ...adminFunctions.map((fn) => fn.name)].sort();
    assert.deepEqual(await callable('authenticated'), [...new Set(expected)]);
  });

  test('internal helpers cannot be called directly', async () => {
    await T.as('authenticated', OWNER, async () => {
      await assert.rejects(
        T.db.query(`SELECT adm_enter('users.manage')`),
        /permission denied for function/,
      );
      await assert.rejects(
        T.db.query(`SELECT push_send($1, $2, 't', 'b', '{}')`, [randomUUID(), OWNER]),
        /permission denied for function/,
      );
      await assert.rejects(T.db.query(`SELECT push_sweep()`), /permission denied for function/);
      await assert.rejects(
        T.db.query(`SELECT adm_auth_create_user('a@b.test', 'a-long-password')`),
        /permission denied for function/,
      );
    });
  });

  test('every function that runs with its owner\'s rights pins its search path', async () => {
    const definers = await T.rows(`
      SELECT p.proname AS name, p.proconfig AS config
      FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef`);
    assert.ok(definers.length >= 45);
    for (const fn of definers) {
      assert.ok(
        (fn.config ?? []).some((setting) => /^search_path=public, ?pg_temp$/.test(setting)),
        `${fn.name} must set search_path (has ${JSON.stringify(fn.config)})`,
      );
    }
  });

  test('an admin still cannot write to a table directly', async () => {
    await T.as('authenticated', OWNER, async () => {
      await assert.rejects(
        T.db.query(`UPDATE admin_profiles SET role = 'owner'`),
        /permission denied/,
      );
      await assert.rejects(T.db.query(`DELETE FROM change_audit_logs`), /permission denied/);
      await assert.rejects(T.db.query(`SELECT * FROM admin_write_log`), /permission denied/);
      await assert.rejects(T.db.query(`SELECT * FROM notification_devices`), /permission denied/);
    });
  });
});

describe('roles', () => {
  test('me returns the role and its capabilities', async () => {
    const owner = await T.call(OWNER, 'admin_me');
    assert.equal(owner.role, 'owner');
    assert.equal(owner.email, 'owner@masjid.test');
    assert.equal(owner.masjid_name, 'Test Masjid');
    assert.ok(owner.capabilities.includes('users.manage'));

    const admin = await T.call(ADMIN, 'admin_me');
    assert.deepEqual(admin.capabilities, [
      'audit.read',
      'content.edit',
      'content.publish',
      'settings.manage',
    ]);

    const editor = await T.call(EDITOR, 'admin_me');
    assert.equal(editor.role, 'editor');
    assert.deepEqual(editor.capabilities, ['content.edit']);
  });

  const EDITOR_FORBIDDEN = [
    ['admin_schedule_publish', { p_day: DAY, p_confirm: true }],
    ['admin_schedule_publish_range', { p_from: DAY, p_to: DAY, p_confirm: true }],
    ['admin_juma_publish', { p_effective_date: DAY, p_confirm: true }],
    ['admin_juma_delete', { p_effective_date: DAY }],
    ['admin_periods_publish', { p_day: DAY, p_confirm: true }],
    ['admin_periods_publish_range', { p_from: DAY, p_to: DAY, p_confirm: true }],
    ['admin_periods_delete', { p_day: DAY }],
    ['admin_ramadan_publish', { p_confirm: true }],
    ['admin_ramadan_save_settings', { p_is_enabled: true }],
    ['admin_hijri_save_adjustment', { p_adjustment_days: 1 }],
    [
      'admin_hijri_save_override',
      { p_gregorian_date: DAY, p_override: { hijri_year: 1448, hijri_month: 6, hijri_day: 20 } },
    ],
    ['admin_hijri_delete_override', { p_gregorian_date: DAY }],
    ['admin_masjid_update', { p_masjid: { name: 'Changed' } }],
    ['admin_app_settings_update', { p_settings: { latest_app_version: '2.0.0' } }],
    ['admin_event_set_published', { p_id: randomUUID(), p_published: true, p_confirm: true }],
    ['admin_announcement_publish', { p_id: randomUUID(), p_confirm: true }],
    ['admin_announcement_unpublish', { p_id: randomUUID() }],
    ['admin_audit_logs', {}],
    ['admin_users_list', {}],
    [
      'admin_user_create',
      { p_email: 'x@example.test', p_password: 'long-password-1', p_role: 'editor' },
    ],
    ['admin_user_update', { p_id: randomUUID(), p_changes: { role: 'owner' } }],
  ];

  for (const [name, args] of EDITOR_FORBIDDEN) {
    test(`an editor cannot call ${name}`, async () => {
      await refused(
        T.call(EDITOR, name, args),
        403,
        'permission_denied',
        'Your role does not allow this action.',
      );
    });
  }

  test('an editor can save drafts, and they stay unpublished', async () => {
    const saved = await T.call(EDITOR, 'admin_schedule_save', { p_day: DAY, p_prayers: PRAYERS });
    assert.equal(saved.has_unpublished_changes, true);
    assert.deepEqual(await publicPrayers(DAY), []);
  });

  test('an editor cannot change or archive a published announcement', async () => {
    const created = await T.call(EDITOR, 'admin_announcement_create', {
      p_announcement: { title: 'Test', body: 'Test body' },
    });
    // An editor may edit an unpublished item.
    const edited = await T.call(EDITOR, 'admin_announcement_update', {
      p_id: created.id,
      p_changes: { title: 'Edited' },
    });
    assert.equal(edited.title, 'Edited');

    await T.call(ADMIN, 'admin_announcement_publish', { p_id: created.id, p_confirm: true });
    await refused(
      T.call(EDITOR, 'admin_announcement_update', {
        p_id: created.id,
        p_changes: { title: 'Sneaky' },
      }),
      403,
      'permission_denied',
    );
    await refused(
      T.call(EDITOR, 'admin_announcement_delete', { p_id: created.id }),
      403,
      'permission_denied',
    );
    const snapshot = await T.callAnon('public_snapshot', { p_from: DAY, p_to: DAY });
    assert.deepEqual(
      snapshot.announcements.map((item) => item.title),
      ['Edited'],
    );
  });

  test('an editor cannot change or archive a published event', async () => {
    const created = await T.call(EDITOR, 'admin_event_create', {
      p_event: { title: 'Test event', gregorian_date: DAY },
    });
    await T.call(ADMIN, 'admin_event_set_published', {
      p_id: created.id,
      p_published: true,
      p_confirm: true,
    });
    await refused(
      T.call(EDITOR, 'admin_event_update', { p_id: created.id, p_changes: { title: 'Sneaky' } }),
      403,
      'permission_denied',
    );
    await refused(
      T.call(EDITOR, 'admin_event_delete', { p_id: created.id }),
      403,
      'permission_denied',
    );
  });

  test('an admin cannot manage admin accounts', async () => {
    await refused(T.call(ADMIN, 'admin_users_list'), 403, 'permission_denied');
    await refused(
      T.call(ADMIN, 'admin_user_create', {
        p_email: 'x@example.test',
        p_password: 'long-password-1',
        p_role: 'owner',
      }),
      403,
      'permission_denied',
    );
    await refused(
      T.call(ADMIN, 'admin_user_update', { p_id: randomUUID(), p_changes: { role: 'owner' } }),
      403,
      'permission_denied',
    );
  });

  test('an admin can publish and read the audit log', async () => {
    await T.call(ADMIN, 'admin_schedule_save', { p_day: DAY, p_prayers: PRAYERS });
    await T.call(ADMIN, 'admin_schedule_publish', { p_day: DAY, p_confirm: true });
    const logs = await T.call(ADMIN, 'admin_audit_logs');
    assert.equal(logs.total, 2);
    assert.equal((await publicPrayers(DAY)).length, 5);
  });

  test('publishing needs an explicit confirmation', async () => {
    await T.call(ADMIN, 'admin_schedule_save', { p_day: DAY, p_prayers: PRAYERS });
    for (const confirm of [false, null]) {
      await refused(
        T.call(ADMIN, 'admin_schedule_publish', { p_day: DAY, p_confirm: confirm }),
        422,
        'validation_error',
        'Publishing must be confirmed.',
      );
    }
    assert.deepEqual(await publicPrayers(DAY), []);
  });

  test('admin writes are rate limited per person; reads are not', async () => {
    for (let n = 0; n < 120; n += 1) {
      await T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: 0 });
    }
    for (let n = 0; n < 2; n += 1) {
      await refused(
        T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: 0 }),
        429,
        'rate_limited',
      );
    }
    assert.equal((await T.call(ADMIN, 'admin_me')).role, 'admin');
    assert.equal((await T.call(ADMIN, 'admin_hijri')).adjustment_days, 0);
    // Someone else is not held back.
    const other = await T.call(OWNER, 'admin_hijri_save_adjustment', { p_adjustment_days: 1 });
    assert.equal(other.adjustment_days, 1);

    // A minute later the limit has passed.
    await T.db.exec(`UPDATE admin_write_log SET created_at = created_at - INTERVAL '61 seconds'`);
    const later = await T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: 2 });
    assert.equal(later.adjustment_days, 2);
  });
});

describe('admin accounts (owner only)', () => {
  const NEW_ADMIN = {
    p_email: 'New.Admin@Example.Test',
    p_password: 'a-temporary-password',
    p_role: 'admin',
  };

  async function profileId(role) {
    const users = (await T.call(OWNER, 'admin_users_list')).items;
    return users.find((user) => user.role === role && user.is_active).id;
  }

  test('the owner lists only this masjid\'s admins', async () => {
    const users = (await T.call(OWNER, 'admin_users_list')).items;
    assert.deepEqual(users.map((user) => user.role).sort(), ['admin', 'admin', 'editor', 'owner']);
    assert.ok(users.every((user) => !user.email.endsWith('@other.test')));
  });

  test('the owner creates an admin who can then use the admin area', async () => {
    const newUserId = randomUUID();
    await setUpSignInService({ status: 200, content: JSON.stringify({ id: newUserId }) });

    const user = await T.call(OWNER, 'admin_user_create', NEW_ADMIN);
    assert.equal(user.email, 'new.admin@example.test');
    assert.equal(user.role, 'admin');
    assert.equal(user.is_active, true);
    assert.equal(user.auth_user_id, newUserId);

    const requests = await T.rows(`SELECT * FROM extensions.requests`);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].uri, 'https://project.test/auth/v1/admin/users');
    assert.deepEqual(requests[0].headers, {
      apikey: 'test-secret-key-value',
      Authorization: 'Bearer test-secret-key-value',
    });
    assert.deepEqual(requests[0].content, {
      email: 'new.admin@example.test',
      password: 'a-temporary-password',
      email_confirm: true,
    });

    const me = await T.call(newUserId, 'admin_me');
    assert.equal(me.role, 'admin');
  });

  test('the password and the secret key never reach the audit log or the answer', async () => {
    await setUpSignInService({ status: 200, content: JSON.stringify({ id: randomUUID() }) });
    const user = await T.call(OWNER, 'admin_user_create', NEW_ADMIN);
    assert.equal('password' in user, false);

    const entries = await audit('admin_user');
    assert.deepEqual(entries[0].after_data, {
      email: 'new.admin@example.test',
      role: 'admin',
      is_active: true,
    });
    const everything = JSON.stringify([user, await audit()]);
    assert.equal(everything.includes('a-temporary-password'), false);
    assert.equal(everything.includes('test-secret-key-value'), false);
  });

  test('duplicate and invalid accounts are refused', async () => {
    await setUpSignInService({ status: 200, content: JSON.stringify({ id: randomUUID() }) });
    await T.call(OWNER, 'admin_user_create', NEW_ADMIN);
    await refused(T.call(OWNER, 'admin_user_create', NEW_ADMIN), 409, 'admin_exists');

    for (const change of [
      { p_password: 'short' },
      { p_password: 'x'.repeat(73) },
      { p_password: null },
      { p_email: 'nope' },
      { p_email: null },
      { p_role: 'superuser' },
      { p_role: null },
    ]) {
      await refused(
        T.call(OWNER, 'admin_user_create', {
          ...NEW_ADMIN,
          p_email: 'another@example.test',
          ...change,
        }),
        422,
        'validation_error',
      );
    }
    assert.equal((await T.rows(`SELECT 1 FROM extensions.requests`)).length, 1);
  });

  test('an account already taken at the sign-in service creates no profile', async () => {
    await setUpSignInService({ status: 422, content: '{"msg":"already registered"}' });
    await refused(
      T.call(OWNER, 'admin_user_create', NEW_ADMIN),
      409,
      'account_exists_or_invalid',
    );
    const users = (await T.call(OWNER, 'admin_users_list')).items;
    assert.ok(users.every((user) => user.email !== 'new.admin@example.test'));
    assert.deepEqual(await audit('admin_user'), []);
  });

  test('creating accounts says so when it has not been set up', async () => {
    await refused(
      T.call(OWNER, 'admin_user_create', NEW_ADMIN),
      503,
      'auth_admin_not_configured',
    );
  });

  test('a sign-in service that is down or answers oddly creates no profile', async () => {
    await setUpSignInService(null);
    await refused(T.call(OWNER, 'admin_user_create', NEW_ADMIN), 503, 'auth_unavailable');

    await T.db.exec(`INSERT INTO extensions.next_answer VALUES (500, 'oops')`);
    await refused(T.call(OWNER, 'admin_user_create', NEW_ADMIN), 503, 'auth_unavailable');

    await T.db.exec(`UPDATE extensions.next_answer SET status = 200, content = 'not json'`);
    await refused(T.call(OWNER, 'admin_user_create', NEW_ADMIN), 502, 'auth_unexpected_response');

    await T.db.exec(`UPDATE extensions.next_answer SET content = '{"id":"not-a-uuid"}'`);
    await refused(T.call(OWNER, 'admin_user_create', NEW_ADMIN), 502, 'auth_unexpected_response');

    assert.equal((await T.call(OWNER, 'admin_users_list')).items.length, 4);
    assert.deepEqual(await audit('admin_user'), []);
  });

  test('deactivating an admin removes access on the very next call', async () => {
    const adminProfile = await profileId('admin');
    assert.equal((await T.call(ADMIN, 'admin_me')).role, 'admin');

    const updated = await T.call(OWNER, 'admin_user_update', {
      p_id: adminProfile,
      p_changes: { is_active: false },
    });
    assert.equal(updated.is_active, false);
    // Their sign-in is still valid at the sign-in service, but the database refuses it.
    await refused(T.call(ADMIN, 'admin_me'), 403, 'permission_denied');

    const entry = (await audit('admin_user'))[0];
    assert.equal(entry.action, 'update');
    assert.equal(entry.actor_role, 'owner');
    assert.equal(entry.before_data.is_active, true);
    assert.equal(entry.after_data.is_active, false);

    await T.call(OWNER, 'admin_user_update', { p_id: adminProfile, p_changes: { is_active: true } });
    assert.equal((await T.call(ADMIN, 'admin_me')).role, 'admin');
  });

  test('a role change takes effect on the next call', async () => {
    const adminProfile = await profileId('admin');
    await T.call(OWNER, 'admin_user_update', { p_id: adminProfile, p_changes: { role: 'editor' } });
    assert.equal((await T.call(ADMIN, 'admin_me')).role, 'editor');
    await refused(
      T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: 1 }),
      403,
      'permission_denied',
    );
  });

  test('the last active owner cannot be demoted or deactivated', async () => {
    const ownerProfile = await profileId('owner');
    for (const change of [{ role: 'admin' }, { is_active: false }]) {
      await refused(
        T.call(OWNER, 'admin_user_update', { p_id: ownerProfile, p_changes: change }),
        409,
        'last_owner',
      );
    }
    assert.equal((await T.call(OWNER, 'admin_me')).role, 'owner');
  });

  test('an owner can step down once another owner exists', async () => {
    const ownerProfile = await profileId('owner');
    const adminProfile = await profileId('admin');
    const promoted = await T.call(OWNER, 'admin_user_update', {
      p_id: adminProfile,
      p_changes: { role: 'owner' },
    });
    assert.equal(promoted.role, 'owner');
    const steppedDown = await T.call(OWNER, 'admin_user_update', {
      p_id: ownerProfile,
      p_changes: { role: 'admin' },
    });
    assert.equal(steppedDown.role, 'admin');
    await refused(T.call(OWNER, 'admin_users_list'), 403, 'permission_denied');
    assert.equal((await T.call(ADMIN, 'admin_users_list')).items.length, 4);
  });

  test('accounts of another masjid cannot be changed', async () => {
    const other = await T.one(`SELECT id FROM admin_profiles WHERE masjid_id = $1`, [OTHER_MASJID]);
    await refused(
      T.call(OWNER, 'admin_user_update', { p_id: other.id, p_changes: { is_active: false } }),
      404,
      'not_found',
    );
    const after = await T.one(`SELECT is_active FROM admin_profiles WHERE id = $1`, [other.id]);
    assert.equal(after.is_active, true);
  });

  test('an empty or unknown change is refused', async () => {
    const ownerProfile = await profileId('owner');
    for (const changes of [{}, { role: null }, { email: 'new@example.test' }, { role: 'king' }]) {
      await refused(
        T.call(OWNER, 'admin_user_update', { p_id: ownerProfile, p_changes: changes }),
        422,
        'validation_error',
      );
    }
  });
});
