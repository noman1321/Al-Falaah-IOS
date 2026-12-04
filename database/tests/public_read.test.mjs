// Tests for 0004_public_read.sql: the content version and the read functions
// the worshipper app calls through Supabase's Data API as the "anon" role.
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
const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000002';

const MONDAY = '2026-11-30';
const FRIDAY = '2026-12-04';
const NEXT_FRIDAY = '2026-12-11';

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
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
`;

const SEED = `
  INSERT INTO masjids (id, name, slug, address, logo_storage_path, is_active) VALUES
    ('${MASJID}', 'Test Masjid', 'test-masjid', 'Test Road', 'private/logo.png', true),
    ('${INACTIVE_MASJID}', 'Inactive Masjid', 'inactive-masjid', NULL, NULL, false);

  INSERT INTO prayer_timings
    (id, masjid_id, prayer_date, prayer_name, azaan_time, jamaat_time, qaza_time, status, updated_by)
  VALUES
    (gen_random_uuid(), '${MASJID}', '${MONDAY}', 'fajr', '05:40', '06:00', '06:50', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '${MONDAY}', 'fajr', '05:55', '06:15', '06:50', 'draft', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '${MONDAY}', 'isha', NULL, '20:00', NULL, 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '2026-11-29', 'fajr', NULL, '06:01', NULL, 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '2026-12-20', 'fajr', NULL, '06:10', NULL, 'published', '${ADMIN}'),
    (gen_random_uuid(), '${INACTIVE_MASJID}', '${MONDAY}', 'fajr', NULL, '05:00', NULL, 'published', '${ADMIN}');

  INSERT INTO prayer_periods
    (id, masjid_id, period_date, period_name, start_time, status, updated_by) VALUES
    (gen_random_uuid(), '${MASJID}', '${MONDAY}', 'zawaal', '12:20', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '${MONDAY}', 'tulu', '06:55', 'draft', '${ADMIN}');

  -- Three published Juma entries: one long superseded, one in force when the
  -- test range starts, one that takes over inside the range. Plus a draft.
  INSERT INTO juma_timings
    (id, masjid_id, effective_date, slot_number, azaan_time, jamaat_time, status, updated_by)
  VALUES
    (gen_random_uuid(), '${MASJID}', '2026-06-05', 1, NULL, '13:00', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '2026-11-20', 1, '12:45', '13:15', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '2026-11-20', 2, NULL, '14:00', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '${NEXT_FRIDAY}', 1, NULL, '13:30', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '${NEXT_FRIDAY}', 2, NULL, '14:30', 'draft', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '2027-01-01', 1, NULL, '13:45', 'published', '${ADMIN}');

  INSERT INTO hijri_settings (masjid_id, adjustment_days, updated_by)
    VALUES ('${MASJID}', -1, '${ADMIN}');
  INSERT INTO hijri_date_overrides
    (id, masjid_id, gregorian_date, hijri_year, hijri_month, hijri_day, reason, updated_by) VALUES
    (gen_random_uuid(), '${MASJID}', '${MONDAY}', 1448, 6, 21, 'private note', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', '2027-03-01', 1448, 9, 22, NULL, '${ADMIN}');

  INSERT INTO islamic_events
    (id, masjid_id, title, category, gregorian_date, hijri_month, hijri_day, is_published,
     archived_at, created_by, updated_by)
  VALUES
    (gen_random_uuid(), '${MASJID}', 'In range', 'masjid', '2026-12-02', NULL, NULL, true, NULL, '${ADMIN}', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 'Out of range', 'masjid', '2027-05-01', NULL, NULL, true, NULL, '${ADMIN}', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 'Hijri event', 'islamic', NULL, 9, 27, true, NULL, '${ADMIN}', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 'Draft event', 'islamic', '2026-12-02', NULL, NULL, false, NULL, '${ADMIN}', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 'Archived event', 'islamic', '2026-12-02', NULL, NULL, true, now(), '${ADMIN}', '${ADMIN}');

  INSERT INTO announcements
    (id, masjid_id, title, body, category, is_published, publish_at, expires_at, archived_at,
     created_by, updated_by, created_at)
  VALUES
    (gen_random_uuid(), '${MASJID}', 'Older', 'b1', NULL, true, NULL, NULL, NULL, '${ADMIN}', '${ADMIN}', now() - interval '3 days'),
    (gen_random_uuid(), '${MASJID}', 'Newer', 'b2', 'notice', true, now() - interval '1 hour', now() + interval '1 day', NULL, '${ADMIN}', '${ADMIN}', now() - interval '5 days'),
    (gen_random_uuid(), '${MASJID}', 'Unpublished', 'b', NULL, false, NULL, NULL, NULL, '${ADMIN}', '${ADMIN}', now()),
    ('33333333-3333-4333-8333-333333333333', '${MASJID}', 'Scheduled', 'b', NULL, true, now() + interval '1 day', NULL, NULL, '${ADMIN}', '${ADMIN}', now()),
    (gen_random_uuid(), '${MASJID}', 'Expired', 'b', NULL, true, NULL, now() - interval '1 day', NULL, '${ADMIN}', '${ADMIN}', now()),
    (gen_random_uuid(), '${MASJID}', 'Archived', 'b', NULL, true, NULL, NULL, now(), '${ADMIN}', '${ADMIN}', now());

  INSERT INTO ramadan_settings (masjid_id, is_enabled, ramadan_year, updated_by)
    VALUES ('${MASJID}', true, 1448, '${ADMIN}');
  INSERT INTO ramadan_schedule
    (id, masjid_id, ramadan_day, gregorian_date, sehri_end_time, iftar_time, status, updated_by)
  VALUES
    (gen_random_uuid(), '${MASJID}', 1, '2026-02-18', '05:50', '18:30', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 2, '2027-02-09', '05:44', '18:36', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 1, '2027-02-08', '05:45', '18:35', 'published', '${ADMIN}'),
    (gen_random_uuid(), '${MASJID}', 3, '2027-02-10', '05:43', '18:37', 'draft', '${ADMIN}');

  INSERT INTO app_settings
    (masjid_id, latest_app_version, is_update_banner_enabled, update_banner_title, updated_by)
    VALUES ('${MASJID}', '1.0.0', true, 'Update available', '${ADMIN}');
`;

async function asAnon(fn) {
  await db.exec('SET ROLE anon');
  try {
    return await fn();
  } finally {
    await db.exec('RESET ROLE');
  }
}

async function rows(sql, params = []) {
  return (await db.query(sql, params)).rows;
}

async function one(sql, params = []) {
  return (await rows(sql, params))[0];
}

/** Calls a read function the way the app does: as the anonymous role. */
async function days(from, to, withTimings = true) {
  return asAnon(async () =>
    (await one(`SELECT public_days($1, $2, $3) AS doc`, [from, to, withTimings])).doc,
  );
}

async function snapshot(from, to) {
  return asAnon(async () => (await one(`SELECT public_snapshot($1, $2) AS doc`, [from, to])).doc);
}

async function version() {
  return asAnon(async () => (await one(`SELECT public_content_version() AS v`)).v);
}

async function counter() {
  return Number(
    (await one(`SELECT version FROM content_versions WHERE masjid_id = $1`, [MASJID])).version,
  );
}

before(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  for (const file of files) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await db.exec(SEED);
});

describe('content version', () => {
  test('every masjid has a counter and anonymous can read only the active one', async () => {
    assert.equal(Number((await one(`SELECT count(*) AS n FROM content_versions`)).n), 2);
    await asAnon(async () => {
      assert.deepEqual(await rows(`SELECT masjid_id FROM content_versions`), [{ masjid_id: MASJID }]);
    });
  });

  test('the version text is the counter plus a fingerprint of the live announcements', async () => {
    assert.match(await version(), new RegExp(`^${await counter()}-[0-9a-f]{8}$`));
  });

  test('saving or changing a draft does not change the version', async () => {
    const before = await version();
    await db.exec(`
      INSERT INTO prayer_timings (id, masjid_id, prayer_date, prayer_name, jamaat_time, status, updated_by)
        VALUES (gen_random_uuid(), '${MASJID}', '2026-12-01', 'asr', '16:45', 'draft', '${ADMIN}');
      UPDATE prayer_timings SET jamaat_time = '16:50'
        WHERE masjid_id = '${MASJID}' AND prayer_date = '2026-12-01' AND status = 'draft';
      UPDATE announcements SET body = 'changed' WHERE title = 'Unpublished';
      INSERT INTO islamic_events (id, masjid_id, title, gregorian_date, is_published, created_by, updated_by)
        VALUES (gen_random_uuid(), '${MASJID}', 'Another draft', '2026-12-03', false, '${ADMIN}', '${ADMIN}');
      DELETE FROM islamic_events WHERE title = 'Another draft';
    `);
    assert.equal(await version(), before);
  });

  const visibleChanges = [
    [
      'publishing a draft timing',
      `UPDATE prayer_timings SET status = 'published'
       WHERE masjid_id = '${MASJID}' AND prayer_date = '2026-12-01' AND status = 'draft'`,
    ],
    [
      'changing a published timing',
      `UPDATE prayer_timings SET jamaat_time = '16:55'
       WHERE masjid_id = '${MASJID}' AND prayer_date = '2026-12-01' AND status = 'published'`,
    ],
    [
      'removing a published timing',
      `DELETE FROM prayer_timings WHERE masjid_id = '${MASJID}' AND prayer_date = '2026-12-01'`,
    ],
    [
      'publishing a Juma entry',
      `UPDATE juma_timings SET status = 'published'
       WHERE masjid_id = '${MASJID}' AND effective_date = '${NEXT_FRIDAY}' AND slot_number = 2;
       UPDATE juma_timings SET status = 'draft'
       WHERE masjid_id = '${MASJID}' AND effective_date = '${NEXT_FRIDAY}' AND slot_number = 2`,
    ],
    [
      'changing a published prayer period',
      `UPDATE prayer_periods SET start_time = '12:21' WHERE status = 'published';
       UPDATE prayer_periods SET start_time = '12:20' WHERE status = 'published'`,
    ],
    [
      'unpublishing an event',
      `UPDATE islamic_events SET is_published = false WHERE title = 'Out of range';
       UPDATE islamic_events SET is_published = true WHERE title = 'Out of range'`,
    ],
    ['editing a published announcement', `UPDATE announcements SET body = 'b1' WHERE title = 'Older'`],
    ['changing the Hijri adjustment', `UPDATE hijri_settings SET adjustment_days = -1`],
    [
      'changing a Hijri override',
      `UPDATE hijri_date_overrides SET hijri_day = 21 WHERE gregorian_date = '${MONDAY}'`,
    ],
    ['changing Ramadan settings', `UPDATE ramadan_settings SET ramadan_year = 1448`],
    [
      'changing a published Ramadan day',
      `UPDATE ramadan_schedule SET iftar_time = '18:35' WHERE gregorian_date = '2027-02-08'`,
    ],
    ['changing app settings', `UPDATE app_settings SET latest_app_version = '1.0.0'`],
    ['changing the masjid profile', `UPDATE masjids SET address = 'Test Road' WHERE id = '${MASJID}'`],
  ];
  for (const [label, sql] of visibleChanges) {
    test(`${label} raises the counter`, async () => {
      const before = await counter();
      await db.exec(sql);
      assert.ok((await counter()) > before, 'the counter must go up');
    });
  }

  test('a change to another masjid does not touch this masjid', async () => {
    const before = await version();
    await db.exec(`UPDATE prayer_timings SET jamaat_time = '05:05' WHERE masjid_id = '${INACTIVE_MASJID}'`);
    assert.equal(await version(), before);
  });

  test('an announcement going live by the clock changes the version without an edit', async () => {
    const before = await version();
    const counterBefore = await counter();
    // Stand in for time passing: move the start time with the trigger switched off.
    await db.exec(`
      ALTER TABLE announcements DISABLE TRIGGER trg_content_version;
      UPDATE announcements SET publish_at = now() - interval '1 minute' WHERE title = 'Scheduled';
    `);
    try {
      assert.equal(await counter(), counterBefore);
      assert.notEqual(await version(), before);
    } finally {
      await db.exec(`
        UPDATE announcements SET publish_at = now() + interval '1 day' WHERE title = 'Scheduled';
        ALTER TABLE announcements ENABLE TRIGGER trg_content_version;
      `);
    }
    assert.equal(await version(), before);
  });

  test('anonymous cannot change the counter or call the trigger function', async () => {
    const before = await counter();
    await asAnon(async () => {
      await assert.rejects(db.exec(`UPDATE content_versions SET version = 999`), /permission denied/);
      await assert.rejects(db.exec(`DELETE FROM content_versions`), /permission denied/);
      await assert.rejects(
        db.exec(`INSERT INTO content_versions (masjid_id) VALUES ('${INACTIVE_MASJID}')`),
        /permission denied|duplicate key/,
      );
      await assert.rejects(db.exec(`SELECT bump_content_version()`), /permission denied|trigger/);
    });
    assert.equal(await counter(), before);
  });

  test('a masjid added later gets its own counter, and removing it removes the counter', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    await db.exec(`INSERT INTO masjids (id, name, slug, is_active) VALUES ('${id}', 'Later', 'later', false)`);
    assert.equal(Number((await one(`SELECT version FROM content_versions WHERE masjid_id = $1`, [id])).version), 1);
    await db.exec(`DELETE FROM masjids WHERE id = '${id}'`);
    assert.equal((await rows(`SELECT 1 FROM content_versions WHERE masjid_id = $1`, [id])).length, 0);
  });

  test('running the migration again keeps the counter', async () => {
    const before = await counter();
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0004_public_read.sql'), 'utf8'));
    assert.equal(await counter(), before);
  });
});

describe('public_days', () => {
  test('returns only published timings and periods inside the range', async () => {
    const doc = await days(MONDAY, '2026-12-13');
    assert.equal(doc.from, MONDAY);
    assert.equal(doc.to, '2026-12-13');
    assert.deepEqual(doc.prayers, [
      {
        prayer_date: MONDAY,
        prayer_name: 'fajr',
        azaan_time: '05:40:00',
        jamaat_time: '06:00:00',
        qaza_time: '06:50:00',
      },
      { prayer_date: MONDAY, prayer_name: 'isha', azaan_time: null, jamaat_time: '20:00:00', qaza_time: null },
    ]);
    assert.deepEqual(doc.periods, [
      {
        period_date: MONDAY,
        period_name: 'zawaal',
        start_time: '12:20:00',
        end_time: null,
        description: null,
      },
    ]);
  });

  test('returns the Juma entry in force at the start and those that begin inside the range', async () => {
    const doc = await days(MONDAY, '2026-12-13');
    assert.deepEqual(
      doc.juma.map((row) => [row.effective_date, row.slot_number, row.jamaat_time]),
      [
        ['2026-11-20', 1, '13:15:00'],
        ['2026-11-20', 2, '14:00:00'],
        [NEXT_FRIDAY, 1, '13:30:00'],
      ],
    );
    assert.deepEqual(doc.juma[0], {
      effective_date: '2026-11-20',
      slot_number: 1,
      azaan_time: '12:45:00',
      jamaat_time: '13:15:00',
    });
  });

  test('returns no Juma entry for a range that ends before the first one starts', async () => {
    const doc = await days('2026-05-01', '2026-05-31');
    assert.deepEqual(doc.juma, []);
  });

  test('returns the Hijri adjustment and only the overrides inside the range', async () => {
    const doc = await days(MONDAY, FRIDAY);
    assert.deepEqual(doc.hijri, {
      adjustment_days: -1,
      overrides: [{ gregorian_date: MONDAY, hijri_year: 1448, hijri_month: 6, hijri_day: 21 }],
    });
  });

  test('returns published events: dated ones in range, and every Hijri-dated one', async () => {
    const doc = await days(MONDAY, FRIDAY);
    assert.deepEqual(
      doc.events.map((event) => event.title),
      ['Hijri event', 'In range'],
    );
    assert.deepEqual(Object.keys(doc.events[0]).sort(), [
      'category',
      'description',
      'gregorian_date',
      'hijri_day',
      'hijri_month',
      'id',
      'recommended_acts',
      'title',
    ]);
    assert.equal(doc.events[1].gregorian_date, '2026-12-02');
    assert.equal(doc.events[1].category, 'masjid');
  });

  test('leaves the timings out when they are not asked for', async () => {
    const doc = await days('2026-12-01', '2026-12-31', false);
    assert.deepEqual(doc.prayers, []);
    assert.deepEqual(doc.periods, []);
    assert.deepEqual(doc.juma, []);
    assert.equal(doc.hijri.adjustment_days, -1);
    assert.deepEqual(
      doc.events.map((event) => event.title),
      ['Hijri event', 'In range'],
    );
  });

  test('refuses a range that is backwards, too long or missing', async () => {
    await assert.rejects(days(FRIDAY, MONDAY), /at most 62 days/);
    await assert.rejects(days('2026-01-01', '2026-12-31'), /at most 62 days/);
    await assert.rejects(days('2026-01-01', '2026-03-04'), /at most 62 days/);
    await assert.rejects(days(null, MONDAY), /at most 62 days/);
    assert.equal((await days('2026-01-01', '2026-03-03')).from, '2026-01-01');
  });

  test('gives the same published rows to a privileged caller', async () => {
    const asOwner = (await one(`SELECT public_days($1, $2) AS doc`, [MONDAY, '2026-12-13'])).doc;
    assert.deepEqual(asOwner, await days(MONDAY, '2026-12-13'));
  });
});

describe('public_snapshot', () => {
  test('returns the masjid profile without private columns', async () => {
    const doc = await snapshot(MONDAY, '2026-12-13');
    assert.equal(doc.masjid.id, MASJID);
    assert.equal(doc.masjid.name, 'Test Masjid');
    assert.equal(doc.masjid.timezone, 'Asia/Kolkata');
    assert.equal(doc.masjid.address, 'Test Road');
    assert.ok(!('logo_storage_path' in doc.masjid));
    assert.ok(!('slug' in doc.masjid));
    assert.ok(!JSON.stringify(doc).includes('private'));
    assert.ok(!JSON.stringify(doc).includes(ADMIN));
  });

  test('includes everything public_days returns', async () => {
    const doc = await snapshot(MONDAY, '2026-12-13');
    const range = await days(MONDAY, '2026-12-13');
    for (const key of Object.keys(range)) {
      assert.deepEqual(doc[key], range[key], key);
    }
  });

  test('returns app settings in the shape the app expects', async () => {
    const doc = await snapshot(MONDAY, '2026-12-13');
    assert.deepEqual(doc.app_settings, {
      minimum_supported_app_version: null,
      latest_app_version: '1.0.0',
      update_banner: { enabled: true, title: 'Update available', body: null, url: null },
      developer_contact: null,
    });
  });

  test('returns only live announcements, newest first', async () => {
    const doc = await snapshot(MONDAY, '2026-12-13');
    assert.deepEqual(
      doc.announcements.map((item) => [item.title, item.body, item.category]),
      [
        ['Newer', 'b2', 'notice'],
        ['Older', 'b1', null],
      ],
    );
    assert.ok(!Number.isNaN(Date.parse(doc.announcements[0].published_at)));
    assert.ok(!Number.isNaN(Date.parse(doc.announcements[0].expires_at)));
    assert.equal(doc.announcements[1].expires_at, null);
  });

  test('sends at most 30 announcements', async () => {
    await db.exec(`
      INSERT INTO announcements (id, masjid_id, title, body, is_published, created_by, updated_by, created_at)
      SELECT gen_random_uuid(), '${MASJID}', 'Bulk ' || n, 'b', true, '${ADMIN}', '${ADMIN}',
             now() - (n || ' hours')::interval
      FROM generate_series(100, 135) AS n;
    `);
    try {
      const doc = await snapshot(MONDAY, '2026-12-13');
      assert.equal(doc.announcements.length, 30);
      assert.equal(doc.announcements[0].title, 'Newer');
    } finally {
      await db.exec(`DELETE FROM announcements WHERE title LIKE 'Bulk %'`);
    }
  });

  test('returns the published Ramadan days of the current or coming Ramadan only', async () => {
    const doc = await snapshot(MONDAY, '2026-12-13');
    assert.equal(doc.ramadan.is_enabled, true);
    assert.equal(doc.ramadan.ramadan_year, 1448);
    assert.deepEqual(doc.ramadan.days, [
      { ramadan_day: 1, gregorian_date: '2027-02-08', sehri_end_time: '05:45:00', iftar_time: '18:35:00' },
      { ramadan_day: 2, gregorian_date: '2027-02-09', sehri_end_time: '05:44:00', iftar_time: '18:36:00' },
    ]);
  });

  test('keeps the whole month available on the last days of Ramadan', async () => {
    const doc = await snapshot('2027-03-09', '2027-03-22');
    assert.deepEqual(
      doc.ramadan.days.map((day) => day.gregorian_date),
      ['2027-02-08', '2027-02-09'],
    );
  });

  test('sends no Ramadan days while Ramadan mode is off', async () => {
    await db.exec(`UPDATE ramadan_settings SET is_enabled = false WHERE masjid_id = '${MASJID}'`);
    try {
      const doc = await snapshot(MONDAY, '2026-12-13');
      assert.deepEqual(doc.ramadan, { is_enabled: false, ramadan_year: 1448, days: [] });
    } finally {
      await db.exec(`UPDATE ramadan_settings SET is_enabled = true WHERE masjid_id = '${MASJID}'`);
    }
  });

  test('carries the same content version as the version check', async () => {
    const doc = await snapshot(MONDAY, '2026-12-13');
    assert.equal(doc.content_version, await version());
    assert.ok(!Number.isNaN(Date.parse(doc.server_time)));
  });

  test('refuses a range that is too long', async () => {
    await assert.rejects(snapshot('2026-01-01', '2026-12-31'), /at most 62 days/);
  });

  test('returns no masjid and no content when the masjid is switched off', async () => {
    await db.exec(`UPDATE masjids SET is_active = false WHERE id = '${MASJID}'`);
    try {
      const doc = await snapshot(MONDAY, '2026-12-13');
      assert.equal(doc.masjid, null);
      assert.equal(doc.app_settings, null);
      assert.deepEqual(doc.prayers, []);
      assert.deepEqual(doc.periods, []);
      assert.deepEqual(doc.juma, []);
      assert.deepEqual(doc.events, []);
      assert.deepEqual(doc.announcements, []);
      assert.deepEqual(doc.ramadan, { is_enabled: false, ramadan_year: null, days: [] });
      assert.match(doc.content_version, /^0-/);
    } finally {
      await db.exec(`UPDATE masjids SET is_active = true WHERE id = '${MASJID}'`);
    }
  });

  test('returns nothing rather than guess when two masjids are active', async () => {
    await db.exec(`UPDATE masjids SET is_active = true WHERE id = '${INACTIVE_MASJID}'`);
    try {
      const doc = await snapshot(MONDAY, '2026-12-13');
      assert.equal(doc.masjid, null);
      assert.deepEqual(doc.prayers, []);
    } finally {
      await db.exec(`UPDATE masjids SET is_active = false WHERE id = '${INACTIVE_MASJID}'`);
    }
  });
});

describe('function safety', () => {
  test('the read functions run with the rights of the caller', async () => {
    const result = await rows(
      `SELECT proname, prosecdef FROM pg_proc
       WHERE pronamespace = 'public'::regnamespace
         AND proname IN ('public_masjid_id', 'public_content_version', 'public_days',
                         'public_snapshot', 'bump_content_version')
       ORDER BY proname`,
    );
    assert.deepEqual(result, [
      { proname: 'bump_content_version', prosecdef: true },
      { proname: 'public_content_version', prosecdef: false },
      { proname: 'public_days', prosecdef: false },
      { proname: 'public_masjid_id', prosecdef: false },
      { proname: 'public_snapshot', prosecdef: false },
    ]);
  });

  test('every function has a fixed search path', async () => {
    const result = await rows(
      `SELECT proname, proconfig FROM pg_proc
       WHERE pronamespace = 'public'::regnamespace
         AND proname IN ('public_masjid_id', 'public_content_version', 'public_days',
                         'public_snapshot', 'bump_content_version')`,
    );
    assert.equal(result.length, 5);
    for (const row of result) {
      assert.deepEqual(row.proconfig, ['search_path=public, pg_temp'], row.proname);
    }
  });

  test('reading through the functions writes nothing', async () => {
    const before = await counter();
    await snapshot(MONDAY, '2026-12-13');
    await days(MONDAY, FRIDAY);
    await version();
    assert.equal(await counter(), before);
  });
});
