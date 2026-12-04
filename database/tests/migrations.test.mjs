// Runs the real migration files on a real PostgreSQL engine (PGlite, PostgreSQL
// compiled to WebAssembly) and checks constraints and Row Level Security as
// five identities: anonymous, ordinary signed-in user, editor, admin, owner.
//
// All timetable values here are made-up test data, not masjid timings.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const MASJID = '11111111-1111-4111-8111-111111111111';
const INACTIVE_MASJID = '22222222-2222-4222-8222-222222222222';
const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000002';
const EDITOR = 'aaaaaaaa-0000-4000-8000-000000000003';
const ORDINARY = 'aaaaaaaa-0000-4000-8000-000000000006';

const IDENTITIES = [
  { name: 'anonymous', role: 'anon', userId: null },
  { name: 'ordinary signed-in user', role: 'authenticated', userId: ORDINARY },
  { name: 'editor', role: 'authenticated', userId: EDITOR },
  { name: 'admin', role: 'authenticated', userId: ADMIN },
  { name: 'owner', role: 'authenticated', userId: OWNER },
];

const ALL_TABLES = [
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
  'content_versions',
  'push_messages',
  'push_batches',
  'admin_write_log',
];

/** @type {PGlite} */
let db;

// What a Supabase project provides before our migrations run.
const SUPABASE_STUB = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated;
  GRANT USAGE ON SCHEMA public TO anon, authenticated;
  -- Supabase grants everything on new public tables and functions to these roles by default.
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
`;

const SEED = `
  INSERT INTO masjids (id, name, slug, is_active) VALUES
    ('${MASJID}', 'Test Masjid', 'test-masjid', true),
    ('${INACTIVE_MASJID}', 'Inactive Masjid', 'inactive-masjid', false);

  INSERT INTO admin_profiles (id, auth_user_id, masjid_id, email, role) VALUES
    (gen_random_uuid(), '${OWNER}', '${MASJID}', 'owner@example.test', 'owner'),
    (gen_random_uuid(), '${ADMIN}', '${MASJID}', 'admin@example.test', 'admin'),
    (gen_random_uuid(), '${EDITOR}', '${MASJID}', 'editor@example.test', 'editor');

  INSERT INTO prayer_timings
    (id, masjid_id, prayer_date, prayer_name, jamaat_time, status, updated_by) VALUES
    (gen_random_uuid(), '${MASJID}', '2026-11-30', 'fajr', '06:00', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '2026-11-30', 'fajr', '06:15', 'draft', '${EDITOR}'),
    (gen_random_uuid(), '${INACTIVE_MASJID}', '2026-11-30', 'fajr', '05:00', 'published', '${ADMIN}');

  INSERT INTO juma_timings
    (id, masjid_id, effective_date, slot_number, jamaat_time, status, updated_by) VALUES
    (gen_random_uuid(), '${MASJID}', '2026-12-04', 1, '13:15', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '2026-12-04', 2, '14:00', 'draft', '${EDITOR}');

  INSERT INTO prayer_periods
    (id, masjid_id, period_date, period_name, start_time, status, updated_by) VALUES
    (gen_random_uuid(), '${MASJID}', '2026-11-30', 'zawaal', '12:20', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '2026-11-30', 'tulu', '06:55', 'draft', '${EDITOR}');

  INSERT INTO ramadan_schedule
    (id, masjid_id, ramadan_day, gregorian_date, sehri_end_time, iftar_time, status, updated_by)
  VALUES
    (gen_random_uuid(), '${MASJID}', 1, '2027-02-08', '05:45', '18:35', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 2, '2027-02-09', '05:44', '18:36', 'draft', '${EDITOR}');

  INSERT INTO announcements
    (id, masjid_id, title, body, is_published, publish_at, expires_at, archived_at,
     created_by, updated_by)
  VALUES
    (gen_random_uuid(), '${MASJID}', 'Visible', 'b', true, NULL, NULL, NULL, '${ADMIN}', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 'Unpublished', 'b', false, NULL, NULL, NULL, '${ADMIN}', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 'Scheduled', 'b', true, now() + interval '1 day', NULL, NULL, '${ADMIN}', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 'Expired', 'b', true, NULL, now() - interval '1 day', NULL, '${ADMIN}', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 'Archived', 'b', true, NULL, NULL, now(), '${ADMIN}', '${ADMIN}');

  INSERT INTO islamic_events
    (id, masjid_id, title, gregorian_date, is_published, created_by, updated_by) VALUES
    (gen_random_uuid(), '${MASJID}', 'Published event', '2026-12-15', true, '${ADMIN}', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 'Draft event', '2026-12-16', false, '${ADMIN}', '${ADMIN}');

  INSERT INTO hijri_settings (masjid_id, adjustment_days, updated_by)
    VALUES ('${MASJID}', 1, '${ADMIN}');
  INSERT INTO ramadan_settings (masjid_id, is_enabled, updated_by)
    VALUES ('${MASJID}', true, '${ADMIN}');
  INSERT INTO app_settings (masjid_id, latest_app_version, updated_by)
    VALUES ('${MASJID}', '1.0.0', '${ADMIN}');

  INSERT INTO notification_devices (id, masjid_id, user_installation_id, push_token, push_enabled)
    VALUES (gen_random_uuid(), '${MASJID}', gen_random_uuid(), 'ExponentPushToken[secret]', true);

  INSERT INTO change_audit_logs
    (id, masjid_id, actor_auth_user_id, actor_role, entity_type, entity_id, action)
    VALUES (gen_random_uuid(), '${MASJID}', '${ADMIN}', 'admin', 'prayer_schedule', '2026-11-30', 'publish');
`;

/** Runs `fn` as the given database role and signed-in user, then restores the superuser. */
async function as(identity, fn) {
  await db.exec(`SET ROLE ${identity.role}`);
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [identity.userId ?? '']);
  try {
    return await fn();
  } finally {
    await db.exec('RESET ROLE');
    await db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
  }
}

async function rows(sql, params = []) {
  return (await db.query(sql, params)).rows;
}

async function count(table) {
  return Number((await rows(`SELECT count(*) AS n FROM ${table}`))[0].n);
}

before(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  assert.deepEqual(files, [
    '0001_schema.sql',
    '0002_row_level_security.sql',
    '0003_event_category.sql',
    '0004_public_read.sql',
    '0005_devices_and_push.sql',
    '0006_admin.sql',
  ]);
  for (const file of files) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await db.exec(SEED);
});

describe('schema', () => {
  test('every table exists and has Row Level Security enabled', async () => {
    const result = await rows(
      `SELECT relname, relrowsecurity FROM pg_class
       WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY relname`,
    );
    assert.deepEqual(result.map((row) => row.relname), [...ALL_TABLES].sort());
    for (const row of result) {
      assert.equal(row.relrowsecurity, true, `${row.relname} must have RLS enabled`);
    }
  });

  test('every policy is read-only', async () => {
    const policies = await rows(`SELECT tablename, policyname, cmd FROM pg_policies`);
    assert.ok(policies.length >= 12);
    for (const policy of policies) {
      assert.equal(policy.cmd, 'SELECT', `${policy.policyname} must be a SELECT policy`);
    }
  });

  test('anon and authenticated hold no write privilege on any table', async () => {
    const grants = await rows(
      `SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants
       WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
         AND privilege_type <> 'SELECT'`,
    );
    assert.deepEqual(grants, []);
  });

  const invalid = [
    [
      'a third Juma slot',
      `INSERT INTO juma_timings (id, masjid_id, effective_date, slot_number, jamaat_time, status, updated_by)
       VALUES (gen_random_uuid(), '${MASJID}', '2026-12-11', 3, '13:00', 'draft', '${ADMIN}')`,
    ],
    [
      'an unknown prayer name',
      `INSERT INTO prayer_timings (id, masjid_id, prayer_date, prayer_name, status, updated_by)
       VALUES (gen_random_uuid(), '${MASJID}', '2026-12-01', 'juma', 'draft', '${ADMIN}')`,
    ],
    [
      'an unknown status',
      `INSERT INTO prayer_timings (id, masjid_id, prayer_date, prayer_name, status, updated_by)
       VALUES (gen_random_uuid(), '${MASJID}', '2026-12-01', 'fajr', 'live', '${ADMIN}')`,
    ],
    [
      'a duplicate published prayer for the same date',
      `INSERT INTO prayer_timings (id, masjid_id, prayer_date, prayer_name, status, updated_by)
       VALUES (gen_random_uuid(), '${MASJID}', '2026-11-30', 'fajr', 'published', '${ADMIN}')`,
    ],
    [
      'an unknown role',
      `INSERT INTO admin_profiles (id, auth_user_id, masjid_id, email, role)
       VALUES (gen_random_uuid(), gen_random_uuid(), '${MASJID}', 'x@example.test', 'superuser')`,
    ],
    [
      'a second profile for the same sign-in',
      `INSERT INTO admin_profiles (id, auth_user_id, masjid_id, email, role)
       VALUES (gen_random_uuid(), '${OWNER}', '${MASJID}', 'x@example.test', 'editor')`,
    ],
    [
      'a Hijri adjustment outside -2..2',
      `UPDATE hijri_settings SET adjustment_days = 3 WHERE masjid_id = '${MASJID}'`,
    ],
    [
      'Ramadan day 31',
      `INSERT INTO ramadan_schedule (id, masjid_id, ramadan_day, gregorian_date, sehri_end_time, iftar_time, status, updated_by)
       VALUES (gen_random_uuid(), '${MASJID}', 31, '2027-03-10', '05:00', '18:00', 'draft', '${ADMIN}')`,
    ],
    [
      'an event with both a Gregorian and a Hijri date',
      `INSERT INTO islamic_events (id, masjid_id, title, gregorian_date, hijri_month, hijri_day, created_by, updated_by)
       VALUES (gen_random_uuid(), '${MASJID}', 'x', '2026-12-01', 9, 27, '${ADMIN}', '${ADMIN}')`,
    ],
    [
      'an event with no date',
      `INSERT INTO islamic_events (id, masjid_id, title, created_by, updated_by)
       VALUES (gen_random_uuid(), '${MASJID}', 'x', '${ADMIN}', '${ADMIN}')`,
    ],
    [
      'an event with an unknown category',
      `INSERT INTO islamic_events (id, masjid_id, title, category, gregorian_date, created_by, updated_by)
       VALUES (gen_random_uuid(), '${MASJID}', 'x', 'party', '2026-12-01', '${ADMIN}', '${ADMIN}')`,
    ],
    [
      'a non-iOS device',
      `INSERT INTO notification_devices (id, masjid_id, user_installation_id, platform)
       VALUES (gen_random_uuid(), '${MASJID}', gen_random_uuid(), 'android')`,
    ],
    [
      'an unknown audit action',
      `INSERT INTO change_audit_logs (id, masjid_id, actor_auth_user_id, actor_role, entity_type, entity_id, action)
       VALUES (gen_random_uuid(), '${MASJID}', '${ADMIN}', 'admin', 'x', 'x', 'hack')`,
    ],
    [
      'a row for a masjid that does not exist',
      `INSERT INTO hijri_settings (masjid_id, adjustment_days, updated_by)
       VALUES (gen_random_uuid(), 0, '${ADMIN}')`,
    ],
  ];
  for (const [label, sql] of invalid) {
    test(`rejects ${label}`, async () => {
      await assert.rejects(db.exec(sql), /violates|duplicate key/);
    });
  }

  test('the upgrade migrations can be run again without error', async () => {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0003_event_category.sql'), 'utf8'));
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0004_public_read.sql'), 'utf8'));
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0005_devices_and_push.sql'), 'utf8'));
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0006_admin.sql'), 'utf8'));
  });

  test('a draft and a published row can exist for the same date and prayer', async () => {
    const result = await rows(
      `SELECT status FROM prayer_timings
       WHERE masjid_id = $1 AND prayer_date = '2026-11-30' AND prayer_name = 'fajr' ORDER BY status`,
      [MASJID],
    );
    assert.deepEqual(result.map((row) => row.status), ['draft', 'published']);
  });
});

describe('row level security', () => {
  for (const identity of IDENTITIES) {
    describe(`as ${identity.name}`, () => {
      test('sees only published timetable rows of the active masjid', async () => {
        await as(identity, async () => {
          const prayers = await rows(`SELECT masjid_id, status, jamaat_time FROM prayer_timings`);
          assert.deepEqual(prayers, [{ masjid_id: MASJID, status: 'published', jamaat_time: '06:00:00' }]);

          const juma = await rows(`SELECT slot_number, status FROM juma_timings`);
          assert.deepEqual(juma, [{ slot_number: 1, status: 'published' }]);

          const periods = await rows(`SELECT period_name FROM prayer_periods`);
          assert.deepEqual(periods, [{ period_name: 'zawaal' }]);

          const ramadan = await rows(`SELECT ramadan_day FROM ramadan_schedule`);
          assert.deepEqual(ramadan, [{ ramadan_day: 1 }]);
        });
      });

      test('sees only announcements and events that are live', async () => {
        await as(identity, async () => {
          const announcements = await rows(`SELECT title FROM announcements`);
          assert.deepEqual(announcements, [{ title: 'Visible' }]);
          const events = await rows(`SELECT title, category FROM islamic_events`);
          assert.deepEqual(events, [{ title: 'Published event', category: 'islamic' }]);
        });
      });

      test('sees the active masjid and its public settings only', async () => {
        await as(identity, async () => {
          assert.deepEqual(await rows(`SELECT name FROM masjids`), [{ name: 'Test Masjid' }]);
          assert.deepEqual(await rows(`SELECT adjustment_days FROM hijri_settings`), [
            { adjustment_days: 1 },
          ]);
          assert.deepEqual(await rows(`SELECT is_enabled FROM ramadan_settings`), [
            { is_enabled: true },
          ]);
          assert.deepEqual(await rows(`SELECT latest_app_version FROM app_settings`), [
            { latest_app_version: '1.0.0' },
          ]);
        });
      });

      test('cannot read who edited a row', async () => {
        await as(identity, async () => {
          for (const table of ['prayer_timings', 'juma_timings', 'prayer_periods', 'app_settings']) {
            await assert.rejects(rows(`SELECT updated_by FROM ${table}`), /permission denied/);
          }
          await assert.rejects(rows(`SELECT created_by FROM announcements`), /permission denied/);
        });
      });

      test('cannot read device push tokens or the audit log', async () => {
        await as(identity, async () => {
          await assert.rejects(rows(`SELECT * FROM notification_devices`), /permission denied/);
          await assert.rejects(rows(`SELECT push_token FROM notification_devices`), /permission denied/);
          await assert.rejects(rows(`SELECT * FROM change_audit_logs`), /permission denied/);
        });
      });

      test('cannot insert, update or delete in any table', async () => {
        const before = {};
        for (const table of ALL_TABLES) before[table] = await count(table);

        await as(identity, async () => {
          for (const table of ALL_TABLES) {
            await assert.rejects(
              db.exec(`INSERT INTO ${table} DEFAULT VALUES`),
              /permission denied/,
              `${table}: insert must be denied`,
            );
            await assert.rejects(
              db.exec(`DELETE FROM ${table}`),
              /permission denied/,
              `${table}: delete must be denied`,
            );
          }
          const updates = [
            `UPDATE prayer_timings SET jamaat_time = '01:00'`,
            `UPDATE prayer_timings SET status = 'published'`,
            `UPDATE juma_timings SET jamaat_time = '01:00'`,
            `UPDATE announcements SET is_published = true`,
            `UPDATE masjids SET name = 'Changed'`,
            `UPDATE app_settings SET update_banner_url = 'https://evil.example.test'`,
            `UPDATE admin_profiles SET role = 'owner'`,
            `UPDATE admin_profiles SET is_active = true`,
            `UPDATE notification_devices SET push_enabled = false`,
            `UPDATE change_audit_logs SET action = 'update'`,
          ];
          for (const sql of updates) {
            await assert.rejects(db.exec(sql), /permission denied/, `must be denied: ${sql}`);
          }
        });

        for (const table of ALL_TABLES) {
          assert.equal(await count(table), before[table], `${table} must be unchanged`);
        }
      });
    });
  }

  test('anonymous cannot read admin profiles at all', async () => {
    await as(IDENTITIES[0], async () => {
      await assert.rejects(rows(`SELECT * FROM admin_profiles`), /permission denied/);
    });
  });

  test('an ordinary signed-in user sees no admin profile', async () => {
    await as(IDENTITIES[1], async () => {
      assert.deepEqual(await rows(`SELECT role FROM admin_profiles`), []);
    });
  });

  for (const [identity, role] of [
    [IDENTITIES[2], 'editor'],
    [IDENTITIES[3], 'admin'],
    [IDENTITIES[4], 'owner'],
  ]) {
    test(`${role} sees only their own admin profile`, async () => {
      await as(identity, async () => {
        const profiles = await rows(`SELECT auth_user_id, role FROM admin_profiles`);
        assert.deepEqual(profiles, [{ auth_user_id: identity.userId, role }]);
      });
    });
  }

  test('the editor cannot promote themselves and their role is unchanged', async () => {
    await as(IDENTITIES[2], async () => {
      await assert.rejects(
        db.exec(`UPDATE admin_profiles SET role = 'owner' WHERE auth_user_id = '${EDITOR}'`),
        /permission denied/,
      );
    });
    const [profile] = await rows(`SELECT role FROM admin_profiles WHERE auth_user_id = $1`, [EDITOR]);
    assert.equal(profile.role, 'editor');
  });

  test('deactivating the masjid hides all of its content', async () => {
    await db.exec(`UPDATE masjids SET is_active = false WHERE id = '${MASJID}'`);
    try {
      await as(IDENTITIES[0], async () => {
        for (const table of [
          'masjids',
          'prayer_timings',
          'juma_timings',
          'prayer_periods',
          'ramadan_schedule',
          'announcements',
          'islamic_events',
          'hijri_settings',
          'ramadan_settings',
          'app_settings',
        ]) {
          assert.equal(await count(table), 0, `${table} must be hidden`);
        }
      });
    } finally {
      await db.exec(`UPDATE masjids SET is_active = true WHERE id = '${MASJID}'`);
    }
  });
});
