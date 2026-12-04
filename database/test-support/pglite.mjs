// Shared set-up for the database tests: an in-memory Postgres (PGlite) that
// looks like a Supabase project, with every migration applied.
//
// Nothing here is masjid data. All names, people and timings are made up.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export const MASJID = '11111111-1111-4111-8111-111111111111';
export const OTHER_MASJID = '22222222-2222-4222-8222-222222222222';

export const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
export const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000002';
export const EDITOR = 'aaaaaaaa-0000-4000-8000-000000000003';
export const INACTIVE_ADMIN = 'aaaaaaaa-0000-4000-8000-000000000004';
export const OTHER_MASJID_OWNER = 'aaaaaaaa-0000-4000-8000-000000000005';
/** Signed in, but has no admin profile at all. */
export const OUTSIDER = 'aaaaaaaa-0000-4000-8000-000000000006';

// What a Supabase project provides before our migrations run. Supabase lets
// anon and authenticated use new tables and functions by default, so a
// migration that forgets to take that away is caught here.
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
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
`;

const SEED = `
  INSERT INTO masjids (id, name, slug, is_active) VALUES
    ('${MASJID}', 'Test Masjid', 'test-masjid', true),
    ('${OTHER_MASJID}', 'Other Masjid', 'other-masjid', false);

  INSERT INTO admin_profiles (id, auth_user_id, masjid_id, email, role, is_active) VALUES
    (gen_random_uuid(), '${OWNER}', '${MASJID}', 'owner@masjid.test', 'owner', true),
    (gen_random_uuid(), '${ADMIN}', '${MASJID}', 'admin@masjid.test', 'admin', true),
    (gen_random_uuid(), '${EDITOR}', '${MASJID}', 'editor@masjid.test', 'editor', true),
    (gen_random_uuid(), '${INACTIVE_ADMIN}', '${MASJID}', 'former@masjid.test', 'admin', false),
    (gen_random_uuid(), '${OTHER_MASJID_OWNER}', '${OTHER_MASJID}', 'owner@other.test', 'owner', true);
`;

// Stand-in for the pg_net extension: records what would be sent to Expo.
export const NET_STUB = `
  CREATE SCHEMA net;
  CREATE TABLE net.sent (
    id BIGSERIAL PRIMARY KEY, url TEXT, body JSONB, headers JSONB, timeout_milliseconds INTEGER
  );
  CREATE TABLE net._http_response (
    id BIGINT, status_code INTEGER, content_type TEXT, headers JSONB, content TEXT,
    timed_out BOOLEAN, error_msg TEXT, created TIMESTAMPTZ DEFAULT now()
  );
  CREATE FUNCTION net.http_post(
    url TEXT, body JSONB DEFAULT '{}', params JSONB DEFAULT '{}', headers JSONB DEFAULT '{}',
    timeout_milliseconds INTEGER DEFAULT 5000
  ) RETURNS BIGINT LANGUAGE sql AS $$
    INSERT INTO net.sent (url, body, headers, timeout_milliseconds)
    VALUES ($1, $2, $4, $5) RETURNING id
  $$;
`;

// Stand-ins for Supabase Vault and the http extension: the sign-in service
// answers with whatever extensions.next_answer holds.
export const AUTH_STUB = `
  CREATE SCHEMA vault;
  CREATE TABLE vault.decrypted_secrets (name TEXT PRIMARY KEY, decrypted_secret TEXT);
  CREATE SCHEMA extensions;
  CREATE TYPE extensions.http_header AS (field VARCHAR, value VARCHAR);
  CREATE TYPE extensions.http_request AS (
    method VARCHAR, uri VARCHAR, headers extensions.http_header[], content_type VARCHAR,
    content VARCHAR
  );
  CREATE TYPE extensions.http_response AS (
    status INTEGER, content_type VARCHAR, headers extensions.http_header[], content VARCHAR
  );
  CREATE TABLE extensions.requests (
    id BIGSERIAL PRIMARY KEY, method TEXT, uri TEXT, headers JSONB, content JSONB
  );
  CREATE TABLE extensions.next_answer (status INTEGER, content TEXT);
  CREATE FUNCTION extensions.http_header(field VARCHAR, value VARCHAR)
    RETURNS extensions.http_header LANGUAGE sql AS $$ SELECT ROW($1, $2)::extensions.http_header $$;
  CREATE FUNCTION extensions.http_set_curlopt(curlopt VARCHAR, value VARCHAR)
    RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION extensions.http(request extensions.http_request)
    RETURNS extensions.http_response LANGUAGE plpgsql AS $$
  DECLARE
    v_answer RECORD;
  BEGIN
    INSERT INTO extensions.requests (method, uri, headers, content)
    VALUES (
      request.method, request.uri,
      (SELECT jsonb_object_agg(h.field, h.value) FROM unnest(request.headers) AS h),
      request.content::jsonb
    );
    SELECT * INTO v_answer FROM extensions.next_answer LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'connection refused';
    END IF;
    RETURN ROW(v_answer.status, 'application/json', NULL, v_answer.content)::extensions.http_response;
  END $$;
`;

export function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();
}

function literal(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`;
  return `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
}

/**
 * Starts a database with every migration applied and the test masjid seeded.
 * `before` is SQL to run ahead of the migrations (for example a stub).
 * `seed: false` leaves every table empty, as on a brand-new project.
 */
export async function boot({ before = '', seed = true } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  if (before) await db.exec(before);
  for (const file of migrationFiles()) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }
  if (seed) await db.exec(SEED);

  /** Runs `fn` the way the Data API would: as a role, with the caller's user id. */
  async function as(role, userId, fn) {
    await db.exec(`SET ROLE ${role}`);
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId ?? '']);
    try {
      return await fn();
    } finally {
      await db.exec('RESET ROLE');
      await db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
    }
  }

  /** Calls a function with named arguments as a signed-in user. */
  async function call(userId, name, args = {}) {
    const list = Object.entries(args)
      .map(([key, value]) => `${key} => ${literal(value)}`)
      .join(', ');
    return as('authenticated', userId, async () =>
      (await db.query(`SELECT ${name}(${list}) AS result`)).rows[0].result,
    );
  }

  /** The same call without signing in. */
  async function callAnon(name, args = {}) {
    const list = Object.entries(args)
      .map(([key, value]) => `${key} => ${literal(value)}`)
      .join(', ');
    return as('anon', null, async () =>
      (await db.query(`SELECT ${name}(${list}) AS result`)).rows[0].result,
    );
  }

  /** As the database owner: for arranging and inspecting, never for the action under test. */
  async function rows(sql, params = []) {
    return (await db.query(sql, params)).rows;
  }

  async function one(sql, params = []) {
    return (await rows(sql, params))[0];
  }

  /** Puts the database back to the freshly seeded state, so tests do not depend on each other. */
  async function reset() {
    await db.exec(`
      TRUNCATE masjids, admin_profiles, prayer_timings, juma_timings, prayer_periods,
        announcements, islamic_events, hijri_settings, hijri_date_overrides, ramadan_settings,
        ramadan_schedule, app_settings, notification_devices, change_audit_logs,
        content_versions, push_messages, push_batches, admin_write_log CASCADE;
      DO $$
      BEGIN
        IF to_regclass('net.sent') IS NOT NULL THEN
          TRUNCATE net.sent, net._http_response RESTART IDENTITY;
        END IF;
        IF to_regclass('extensions.requests') IS NOT NULL THEN
          TRUNCATE extensions.requests, extensions.next_answer, vault.decrypted_secrets
            RESTART IDENTITY;
        END IF;
      END $$;
    `);
    await db.exec(SEED);
  }

  return { db, as, call, callAnon, rows, one, reset };
}

/**
 * Asserts that a call is refused the way the Data API reports it: SQLSTATE
 * 'PT<status>' becomes that HTTP status, and the hint carries the short code.
 */
export async function refused(promise, status, code, message) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, `PT${status}`, `expected HTTP ${status}, got ${error.code}: ${error.message}`);
    if (code) assert.equal(error.hint, code, error.message);
    if (message instanceof RegExp) assert.match(error.message, message);
    else if (message) assert.equal(error.message, message);
    return true;
  });
}
