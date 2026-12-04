// A backup that has never been restored is not a backup. This fills a
// database through the same functions the app uses, writes it out with
// database/tools/backup.sql, restores the output into an empty database with
// the migrations applied, and compares the two.
//
// All timings, names and dates here are made-up test data, not masjid timings.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ADMIN, MASJID, NET_STUB, OWNER, boot } from '../test-support/pglite.mjs';

const BACKUP_SQL = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'backup.sql'),
  'utf8',
);

// The two sign-in tables as Supabase has them, cut down: each has a column
// the database works out by itself, which a restore must not try to write.
const AUTH_TABLES = `
  CREATE TABLE auth.users (
    id UUID PRIMARY KEY,
    email TEXT UNIQUE,
    encrypted_password TEXT,
    raw_app_meta_data JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    confirmed_at TIMESTAMPTZ GENERATED ALWAYS AS (created_at) STORED
  );
  CREATE TABLE auth.identities (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    identity_data JSONB NOT NULL,
    email TEXT GENERATED ALWAYS AS (lower(identity_data ->> 'email')) STORED
  );
`;

const MONDAY = '2026-11-30';
const PAST_FRIDAY = '2025-01-03';
const INSTALLATION = 'cccccccc-0000-4000-8000-000000000001';
// Text that breaks a careless export: quotes, a backslash, a percent sign, a
// line break, and letters outside ASCII.
const AWKWARD = "It's 100% \\ \"quoted\"\nsecond line — جمعة";

const COMPARED = [
  'auth.users',
  'auth.identities',
  'masjids',
  'admin_profiles',
  'prayer_timings',
  'juma_timings',
  'prayer_periods',
  'announcements',
  'islamic_events',
  'hijri_settings',
  'hijri_date_overrides',
  'ramadan_settings',
  'ramadan_schedule',
  'app_settings',
  'notification_devices',
  'change_audit_logs',
];

async function takeBackup(T) {
  await T.db.exec(BACKUP_SQL);
  const rows = await T.rows('SELECT statement FROM pg_temp.alfalaah_backup() ORDER BY seq');
  return rows.map((row) => row.statement);
}

/** All or nothing, the way the restore tool runs it. */
async function restore(T, statements) {
  await T.db.exec('BEGIN');
  try {
    await T.db.exec(statements.join('\n'));
    await T.db.exec('COMMIT');
  } catch (error) {
    await T.db.exec('ROLLBACK');
    throw error;
  }
}

async function contents(T, table) {
  const rows = await T.rows(`SELECT to_jsonb(t) AS row FROM ${table} AS t`);
  return rows.map((row) => JSON.stringify(row.row, Object.keys(row.row).sort())).sort();
}

async function fill(T) {
  await T.db.exec(`
    INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data, created_at) VALUES
      ('${OWNER}', 'owner@masjid.test', '$2a$10$not.a.real.hash', '{"provider":"email"}',
       '2026-01-02 03:04:05.678+00'),
      ('${ADMIN}', 'admin@masjid.test', NULL, NULL, '2026-02-03 04:05:06+05:30');
    INSERT INTO auth.identities (id, user_id, identity_data) VALUES
      ('dddddddd-0000-4000-8000-000000000001', '${OWNER}', '{"email":"Owner@Masjid.Test"}');
  `);

  await T.call(ADMIN, 'admin_schedule_save', {
    p_day: MONDAY,
    p_prayers: [
      { prayer_name: 'fajr', azaan_time: '05:40', jamaat_time: '06:00', qaza_time: '06:50' },
      { prayer_name: 'isha', azaan_time: null, jamaat_time: '20:00', qaza_time: null },
    ],
  });
  await T.call(ADMIN, 'admin_schedule_publish', { p_day: MONDAY, p_confirm: true });
  // A draft that is not published must come back as a draft.
  await T.call(ADMIN, 'admin_schedule_save', {
    p_day: '2026-12-01',
    p_prayers: [{ prayer_name: 'asr', azaan_time: '16:30', jamaat_time: '16:45', qaza_time: null }],
  });
  await T.call(ADMIN, 'admin_juma_save', {
    p_effective_date: PAST_FRIDAY,
    p_slots: [{ slot_number: 1, azaan_time: '12:45', jamaat_time: '13:15' }],
  });
  await T.call(ADMIN, 'admin_juma_publish', { p_effective_date: PAST_FRIDAY, p_confirm: true });
  await T.call(ADMIN, 'admin_periods_save', {
    p_day: MONDAY,
    p_periods: [{ period_name: 'tulu', start_time: '06:55', end_time: '07:15', description: AWKWARD }],
  });
  await T.call(ADMIN, 'admin_periods_publish', { p_day: MONDAY, p_confirm: true });

  const announcement = await T.call(ADMIN, 'admin_announcement_create', {
    p_announcement: { title: 'Test announcement', body: AWKWARD, category: null },
  });
  await T.call(ADMIN, 'admin_announcement_publish', { p_id: announcement.id, p_confirm: true });
  await T.call(ADMIN, 'admin_announcement_create', {
    p_announcement: { title: 'Unpublished', body: 'Draft' },
  });

  const event = await T.call(ADMIN, 'admin_event_create', {
    p_event: { title: 'Test event', category: 'masjid', gregorian_date: MONDAY },
  });
  await T.call(ADMIN, 'admin_event_set_published', {
    p_id: event.id,
    p_published: true,
    p_confirm: true,
  });

  await T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: -1 });
  await T.call(ADMIN, 'admin_hijri_save_override', {
    p_gregorian_date: MONDAY,
    p_override: { hijri_year: 1448, hijri_month: 6, hijri_day: 20, reason: AWKWARD },
  });
  await T.call(ADMIN, 'admin_ramadan_save_schedule', {
    p_days: [
      { ramadan_day: 1, gregorian_date: '2027-02-08', sehri_end_time: '05:45', iftar_time: '18:35' },
    ],
  });
  await T.call(ADMIN, 'admin_ramadan_publish', { p_confirm: true });
  await T.call(ADMIN, 'admin_ramadan_save_settings', { p_is_enabled: true, p_ramadan_year: 1448 });
  await T.call(ADMIN, 'admin_masjid_update', {
    p_masjid: { name: "Test Masjid's name", address: AWKWARD, latitude: 19.076, longitude: 72.8777 },
  });
  await T.call(ADMIN, 'admin_app_settings_update', {
    p_settings: { latest_app_version: '1.1.0', developer_contact: 'dev@example.test' },
  });

  await T.callAnon('register_device', {
    p_installation_id: INSTALLATION,
    p_registration: {
      push_token: 'ExponentPushToken[backup-test]',
      app_version: '1.0.0',
      notification_permission_status: 'granted',
      push_enabled: true,
    },
  });
  // Publishing with a push leaves rows in the working tables that are not backed up.
  await T.call(ADMIN, 'admin_schedule_save', {
    p_day: '2026-12-02',
    p_prayers: [{ prayer_name: 'asr', azaan_time: '16:30', jamaat_time: '16:45', qaza_time: null }],
  });
  await T.call(ADMIN, 'admin_schedule_publish', {
    p_day: '2026-12-02',
    p_confirm: true,
    p_notify: true,
  });
}

const publicView = async (T) => {
  const snapshot = await T.callAnon('public_snapshot', { p_from: MONDAY, p_to: '2026-12-13' });
  delete snapshot.content_version;
  delete snapshot.server_time;
  return snapshot;
};

let source;
let statements;

before(async () => {
  source = await boot({ before: NET_STUB + AUTH_TABLES });
  await fill(source);
  statements = await takeBackup(source);
});

describe('what is written', () => {
  test('the working tables were in use, so leaving them out is a real choice', async () => {
    for (const table of ['admin_write_log', 'push_messages', 'push_batches']) {
      const { count } = await source.one(`SELECT count(*)::int AS count FROM ${table}`);
      assert.ok(count > 0, `${table} is empty, so the test proves nothing`);
      assert.equal(statements.some((line) => line.includes(table)), false, `${table} was written`);
    }
  });

  test('every other table with rows is written, one statement per row', async () => {
    for (const table of COMPARED) {
      const name = table.includes('.') ? table : `public.${table}`;
      const { count } = await source.one(`SELECT count(*)::int AS count FROM ${table}`);
      assert.ok(count > 0, `${table} is empty, so the test proves nothing`);
      const written = statements.filter((line) => line.startsWith(`INSERT INTO ${name} (`));
      assert.equal(written.length, count, table);
    }
  });

  test('no table in the database is forgotten', async () => {
    const tables = await source.rows(`
      SELECT n.nspname || '.' || c.relname AS name
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind = 'r' AND n.nspname = 'public'
    `);
    const expected = [
      ...COMPARED.map((table) => (table.includes('.') ? table : `public.${table}`)),
      'public.content_versions',
      'public.admin_write_log',
      'public.push_messages',
      'public.push_batches',
    ];
    for (const { name } of tables) {
      assert.ok(expected.includes(name), `${name} is new: decide whether it is backed up and add it here`);
    }
  });

  test('a table is written after the tables it points to', () => {
    const first = (name) => statements.findIndex((line) => line.startsWith(`INSERT INTO ${name} `));
    assert.ok(first('auth.users') < first('auth.identities'));
    assert.ok(first('public.masjids') < first('public.admin_profiles'));
    assert.ok(first('public.masjids') < first('public.prayer_timings'));
    assert.ok(first('public.masjids') < first('public.change_audit_logs'));
    assert.match(statements.at(-1), /^INSERT INTO public\.content_versions /);
  });

  test('columns the database works out by itself are not written', () => {
    const users = statements.find((line) => line.startsWith('INSERT INTO auth.users '));
    const identities = statements.find((line) => line.startsWith('INSERT INTO auth.identities '));
    assert.equal(users.includes('confirmed_at'), false);
    assert.match(users, /\(id, email, encrypted_password, raw_app_meta_data, created_at\)/);
    assert.match(identities, /\(id, user_id, identity_data\)/);
  });

  test('taking a backup changes nothing and gives the same output twice', async () => {
    const version = await source.one('SELECT version FROM content_versions');
    assert.deepEqual(await takeBackup(source), statements);
    assert.deepEqual(await source.one('SELECT version FROM content_versions'), version);
  });
});

describe('restoring into an empty database', () => {
  let target;

  before(async () => {
    target = await boot({ before: NET_STUB + AUTH_TABLES, seed: false });
    await restore(target, statements);
  });

  test('every row comes back exactly, including awkward text and empty values', async () => {
    for (const table of COMPARED) {
      assert.deepEqual(await contents(target, table), await contents(source, table), table);
    }
    const period = await target.one(`SELECT description FROM prayer_periods`);
    assert.equal(period.description, AWKWARD);
    const admin = await target.one(`SELECT encrypted_password FROM auth.users WHERE id = $1`, [ADMIN]);
    assert.equal(admin.encrypted_password, null);
  });

  test('columns the database works out are worked out again', async () => {
    const identity = await target.one('SELECT email FROM auth.identities');
    assert.equal(identity.email, 'owner@masjid.test');
    const user = await target.one(
      `SELECT confirmed_at = created_at AS same FROM auth.users WHERE id = $1`,
      [OWNER],
    );
    assert.equal(user.same, true);
  });

  test('worshippers see the same published content', async () => {
    assert.deepEqual(await publicView(target), await publicView(source));
  });

  test('the content version ends above the saved one, so every phone downloads again', async () => {
    const saved = await source.one('SELECT version FROM content_versions WHERE masjid_id = $1', [MASJID]);
    const restored = await target.one('SELECT version FROM content_versions WHERE masjid_id = $1', [
      MASJID,
    ]);
    assert.ok(Number(restored.version) > Number(saved.version));
    assert.notEqual(
      await target.callAnon('public_content_version'),
      await source.callAnon('public_content_version'),
    );
  });

  test('administrators keep their roles and can work straight away', async () => {
    const me = await target.call(OWNER, 'admin_me');
    assert.equal(me.role, 'owner');
    const day = await target.call(ADMIN, 'admin_schedule_day', { p_day: MONDAY });
    assert.equal(day.published.length, 2);
    const logs = await target.call(OWNER, 'admin_audit_logs', { p_limit: 100 });
    const before = await source.call(OWNER, 'admin_audit_logs', { p_limit: 100 });
    assert.deepEqual(logs, before);
    await target.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: 1 });
  });

  test('the registered phone still receives pushes', async () => {
    const device = await target.one(
      `SELECT push_token, push_enabled FROM notification_devices WHERE user_installation_id = $1`,
      [INSTALLATION],
    );
    assert.deepEqual(device, { push_token: 'ExponentPushToken[backup-test]', push_enabled: true });
  });

  test('a backup of the restored database matches the original', async () => {
    // An earlier test changed the Hijri adjustment on the restored database,
    // so the tables that change touched are left out of the comparison.
    const again = await takeBackup(target);
    const stable = (lines) =>
      lines.filter(
        (line) =>
          !/^INSERT INTO public\.(content_versions|hijri_settings|change_audit_logs) /.test(line),
      );
    assert.deepEqual(stable(again), stable(statements));
  });
});

describe('restoring where data already exists', () => {
  test('is refused as a whole and leaves the database as it was', async () => {
    const target = await boot({ before: NET_STUB + AUTH_TABLES });
    const before = await contents(target, 'admin_profiles');
    await assert.rejects(restore(target, statements), /duplicate key/);
    assert.deepEqual(await contents(target, 'admin_profiles'), before);
    assert.deepEqual(await contents(target, 'auth.users'), []);
    assert.deepEqual(await contents(target, 'prayer_timings'), []);
  });
});
