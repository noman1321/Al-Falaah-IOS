// Device sign-up for notifications, and sending pushes when an admin
// publishes. Runs the real migrations on PGlite. The pg_net extension is
// replaced by a stand-in that records what would be sent to Expo, so no
// message leaves the machine.
//
// All tokens, timings and names here are made-up test data.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, beforeEach, describe, test } from 'node:test';

import {
  ADMIN,
  AUTH_STUB,
  MASJID,
  NET_STUB,
  OTHER_MASJID,
  OUTSIDER,
  boot,
  refused,
} from '../test-support/pglite.mjs';

const MONDAY = '2026-11-30';
const PRAYERS = [
  { prayer_name: 'fajr', azaan_time: '05:40', jamaat_time: '06:00', qaza_time: '06:50' },
  { prayer_name: 'dhuhr', azaan_time: '13:00', jamaat_time: '13:30', qaza_time: null },
];

let T;

before(async () => {
  T = await boot({ before: NET_STUB + AUTH_STUB });
});

beforeEach(async () => {
  await T.reset();
});

function registration(overrides = {}) {
  return {
    push_token: 'ExponentPushToken[test-device]',
    app_version: '1.0.0',
    notification_permission_status: 'granted',
    push_enabled: true,
    ...overrides,
  };
}

async function register(installation, overrides = {}) {
  return T.callAnon('register_device', {
    p_installation_id: installation,
    p_registration: registration(overrides),
  });
}

async function registerToken(token, overrides = {}) {
  const installation = randomUUID();
  await register(installation, { push_token: `ExponentPushToken[${token}]`, ...overrides });
  return installation;
}

async function devices() {
  const found = await T.rows(
    `SELECT user_installation_id AS installation, push_enabled, push_token FROM notification_devices`,
  );
  return Object.fromEntries(found.map((row) => [row.installation, row.push_enabled]));
}

/** Moves every device row back in time, as if that long had passed. */
async function timePasses(interval) {
  await T.db.exec(`
    UPDATE notification_devices SET
      created_at = created_at - INTERVAL '${interval}',
      updated_at = updated_at - INTERVAL '${interval}',
      last_seen_at = last_seen_at - INTERVAL '${interval}'`);
}

async function sent() {
  return T.rows(`SELECT * FROM net.sent ORDER BY id`);
}

async function publishTimings(jamaat, notify) {
  await T.call(ADMIN, 'admin_schedule_save', {
    p_day: MONDAY,
    p_prayers: [{ prayer_name: 'fajr', jamaat_time: jamaat }],
  });
  return T.call(ADMIN, 'admin_schedule_publish', {
    p_day: MONDAY,
    p_confirm: true,
    p_notify: notify,
  });
}

/** Expo's answer to the most recent request: one ticket per message, by token. */
async function expoAnswers(tickets, { status = 200, timedOut = false, content } = {}) {
  const batch = await T.one(`SELECT * FROM push_batches ORDER BY created_at DESC LIMIT 1`);
  const request = await T.one(`SELECT body FROM net.sent WHERE id = $1`, [batch.request_id]);
  const body =
    content ??
    JSON.stringify({
      data: request.body.map((message) => tickets[message.to] ?? { status: 'ok', id: 'x' }),
    });
  await T.db.query(
    `INSERT INTO net._http_response (id, status_code, content, timed_out) VALUES ($1, $2, $3, $4)`,
    [batch.request_id, status, body, timedOut],
  );
  return batch;
}

const GONE = { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } };

// ---------------------------------------------------------------- sign-up

describe('device sign-up', () => {
  test('a phone registers, and can mute itself', async () => {
    const installation = randomUUID();
    assert.deepEqual(await register(installation), {
      installation_id: installation,
      push_enabled: true,
    });
    const row = await T.one(`SELECT * FROM notification_devices`);
    assert.equal(row.masjid_id, MASJID);
    assert.equal(row.platform, 'ios');
    assert.equal(row.app_version, '1.0.0');
    assert.equal(row.push_token, 'ExponentPushToken[test-device]');
    assert.equal(row.notification_permission_status, 'granted');

    const muted = await register(installation, { push_enabled: false });
    assert.equal(muted.push_enabled, false);
    assert.deepEqual(await devices(), { [installation]: false });
  });

  test('a signed-in admin\'s phone registers the same way', async () => {
    const installation = randomUUID();
    const result = await T.call(OUTSIDER, 'register_device', {
      p_installation_id: installation,
      p_registration: registration(),
    });
    assert.equal(result.push_enabled, true);
  });

  test('push stays off without permission or without a token', async () => {
    assert.equal(
      (await register(randomUUID(), { notification_permission_status: 'denied' })).push_enabled,
      false,
    );
    assert.equal(
      (await register(randomUUID(), { notification_permission_status: 'undetermined' }))
        .push_enabled,
      false,
    );
    assert.equal((await register(randomUUID(), { push_token: null })).push_enabled, false);
    assert.equal(
      (
        await register(randomUUID(), {
          push_token: 'ExponentPushToken[provisional]',
          notification_permission_status: 'provisional',
        })
      ).push_enabled,
      true,
    );
  });

  test('nothing but the expected fields is accepted', async () => {
    const refusedFields = [
      { location: '19.07,72.87' },
      { name: 'Test' },
      { push_token: 'not-a-token' },
      { push_token: 'ExponentPushToken[has space]' },
      { push_token: `ExponentPushToken[${'x'.repeat(201)}]` },
      { push_token: 5 },
      { notification_permission_status: 'maybe' },
      { notification_permission_status: null },
      { push_enabled: 'yes' },
      { push_enabled: null },
      { app_version: 'x'.repeat(33) },
    ];
    for (const fields of refusedFields) {
      await refused(register(randomUUID(), fields), 422, 'validation_error');
    }
    await refused(
      T.callAnon('register_device', { p_installation_id: null, p_registration: registration() }),
      422,
      'validation_error',
    );
    await refused(
      T.callAnon('register_device', { p_installation_id: randomUUID(), p_registration: null }),
      422,
      'validation_error',
    );
    await assert.rejects(register('not-a-uuid'), /invalid input syntax for type uuid/);
    assert.deepEqual(await devices(), {});
  });

  test('worshippers cannot read the device list', async () => {
    await register(randomUUID());
    for (const role of ['anon', 'authenticated']) {
      await T.as(role, role === 'anon' ? null : OUTSIDER, async () => {
        await assert.rejects(T.db.query(`SELECT * FROM notification_devices`), /permission denied/);
        await assert.rejects(T.db.query(`SELECT * FROM push_messages`), /permission denied/);
        await assert.rejects(T.db.query(`SELECT * FROM push_batches`), /permission denied/);
      });
    }
  });

  test('a token belongs to one installation: a reinstall takes it over', async () => {
    const first = randomUUID();
    const second = randomUUID();
    await register(first);
    await register(second);
    const found = await T.rows(
      `SELECT user_installation_id AS installation, push_token, push_enabled
       FROM notification_devices ORDER BY created_at`,
    );
    assert.deepEqual(found, [
      { installation: first, push_token: null, push_enabled: false },
      { installation: second, push_token: 'ExponentPushToken[test-device]', push_enabled: true },
    ]);
  });

  test('it says so when no masjid has been set up', async () => {
    await T.db.exec(`UPDATE masjids SET is_active = false`);
    await refused(register(randomUUID()), 503, 'masjid_not_configured');
  });

  test('new sign-ups are limited per hour; known phones are never refused', async () => {
    const known = randomUUID();
    await register(known, { push_token: 'ExponentPushToken[known]' });
    await T.db.query(
      `INSERT INTO notification_devices (id, masjid_id, user_installation_id, push_enabled)
       SELECT gen_random_uuid(), $1, gen_random_uuid(), false FROM generate_series(1, 1999)`,
      [MASJID],
    );
    await refused(registerToken('one-too-many'), 429, 'rate_limited');
    // A phone that is already known can still switch its pushes off.
    const muted = await register(known, { push_token: 'ExponentPushToken[known]', push_enabled: false });
    assert.equal(muted.push_enabled, false);

    // An hour later new phones are accepted again.
    await timePasses('61 minutes');
    await registerToken('later');
    assert.equal((await T.one(`SELECT count(*)::int AS n FROM notification_devices`)).n, 2001);
  });

  test('the device list cannot grow without limit', async () => {
    await T.db.query(
      `INSERT INTO notification_devices
         (id, masjid_id, user_installation_id, push_enabled, created_at)
       SELECT gen_random_uuid(), $1, gen_random_uuid(), true, now() - INTERVAL '2 days'
       FROM generate_series(1, 50000)`,
      [MASJID],
    );
    await refused(registerToken('one-too-many'), 429, 'rate_limited');
  });

  test('rows are deleted after their retention period', async () => {
    const muted = randomUUID();
    const active = randomUUID();
    const returning = randomUUID();
    await register(muted, { push_token: 'ExponentPushToken[muted]' });
    await register(muted, { push_token: 'ExponentPushToken[muted]', push_enabled: false });
    await register(active, { push_token: 'ExponentPushToken[active]' });
    await register(returning, { push_token: 'ExponentPushToken[returning]' });

    // 29 days on: nothing is old enough to remove.
    await timePasses('29 days');
    await register(returning, { push_token: 'ExponentPushToken[returning]' });
    assert.deepEqual(Object.keys(await devices()).sort(), [muted, active, returning].sort());

    // Push has been off for more than 30 days: that row goes. Push-on rows stay.
    await timePasses('2 days');
    await register(returning, { push_token: 'ExponentPushToken[returning]' });
    assert.deepEqual(Object.keys(await devices()).sort(), [active, returning].sort());

    // A year without a check-in: the silent row goes, the one that kept checking in stays.
    await timePasses('364 days');
    await register(returning, { push_token: 'ExponentPushToken[returning]' });
    assert.deepEqual(Object.keys(await devices()), [returning]);
  });

  test('the hourly sweep applies the same retention', async () => {
    const muted = await registerToken('muted', { push_enabled: false });
    const active = await registerToken('active');
    await timePasses('31 days');
    await T.db.exec(`SELECT push_sweep()`);
    assert.deepEqual(Object.keys(await devices()), [active]);
    await timePasses('335 days');
    await T.db.exec(`SELECT push_sweep()`);
    assert.deepEqual(await devices(), {});
    assert.ok(muted);
  });

  test('a removed phone can register again', async () => {
    const installation = randomUUID();
    await register(installation, { push_enabled: false });
    await timePasses('40 days');
    const again = await register(installation);
    assert.equal(again.push_enabled, true);
    assert.deepEqual(await devices(), { [installation]: true });
  });
});

// ---------------------------------------------------------------- sending

describe('pushes when an admin publishes', () => {
  test('timings: only to phones that allow it, and only after a change', async () => {
    await registerToken('allowed');
    await registerToken('muted', { push_enabled: false });
    await registerToken('denied', { notification_permission_status: 'denied' });
    await T.db.query(
      `INSERT INTO notification_devices (id, masjid_id, user_installation_id, push_token, push_enabled)
       VALUES (gen_random_uuid(), $1, gen_random_uuid(), 'ExponentPushToken[other-masjid]', true)`,
      [OTHER_MASJID],
    );

    const silent = await publishTimings('06:00', false);
    assert.equal(silent.push_requested, false);
    assert.deepEqual(await sent(), []);

    const loud = await publishTimings('06:05', true);
    assert.equal(loud.push_requested, true);
    const requests = await sent();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://exp.host/--/api/v2/push/send');
    assert.equal(requests[0].timeout_milliseconds, 15000);
    assert.deepEqual(requests[0].headers, {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
    assert.deepEqual(requests[0].body, [
      {
        to: 'ExponentPushToken[allowed]',
        title: 'Prayer timings updated',
        body: 'The masjid has updated its prayer timings. Open the app to see the latest.',
        data: { screen: 'namaz' },
        sound: 'default',
      },
    ]);

    const message = await T.one(`SELECT * FROM push_messages`);
    assert.equal(message.device_count, 1);
    assert.equal(message.requested_by, ADMIN);
    assert.equal(message.title, 'Prayer timings updated');

    // Nothing left to publish, so a repeat must not notify again.
    const repeat = await T.call(ADMIN, 'admin_schedule_publish', {
      p_day: MONDAY,
      p_confirm: true,
      p_notify: true,
    });
    assert.equal(repeat.push_requested, false);
    assert.equal((await sent()).length, 1);
  });

  test('a range of dates and a Juma change send one push each', async () => {
    await registerToken('allowed');
    await T.call(ADMIN, 'admin_schedule_save_range', {
      p_from: MONDAY,
      p_to: '2026-12-02',
      p_prayers: PRAYERS,
    });
    const range = await T.call(ADMIN, 'admin_schedule_publish_range', {
      p_from: MONDAY,
      p_to: '2026-12-02',
      p_confirm: true,
      p_notify: true,
    });
    assert.equal(range.push_requested, true);
    assert.equal((await sent()).length, 1);

    await T.call(ADMIN, 'admin_juma_save', {
      p_effective_date: '2026-12-04',
      p_slots: [{ slot_number: 1, jamaat_time: '13:15' }],
    });
    const juma = await T.call(ADMIN, 'admin_juma_publish', {
      p_effective_date: '2026-12-04',
      p_confirm: true,
      p_notify: true,
    });
    assert.equal(juma.push_requested, true);
    assert.equal((await sent()).length, 2);
  });

  test('an announcement push is sent once', async () => {
    await registerToken('device-1');
    const created = await T.call(ADMIN, 'admin_announcement_create', {
      p_announcement: { title: 'Test title', body: 'Test body' },
    });
    const publish = { p_id: created.id, p_confirm: true, p_send_push: true };

    const first = await T.call(ADMIN, 'admin_announcement_publish', publish);
    assert.equal(first.changed, true);
    assert.equal(first.push_requested, true);
    assert.notEqual(first.announcement.push_sent_at, null);
    assert.equal(first.announcement.send_push, true);

    const second = await T.call(ADMIN, 'admin_announcement_publish', publish);
    assert.equal(second.changed, false);
    assert.equal(second.push_requested, false);

    // Taking it down and publishing it again does not notify a second time either.
    await T.call(ADMIN, 'admin_announcement_unpublish', { p_id: created.id });
    const third = await T.call(ADMIN, 'admin_announcement_publish', publish);
    assert.equal(third.changed, true);
    assert.equal(third.push_requested, false);

    const requests = await sent();
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].body, [
      {
        to: 'ExponentPushToken[device-1]',
        title: 'Test title',
        body: 'Test body',
        data: { screen: 'announcements', announcement_id: created.id },
        sound: 'default',
      },
    ]);
  });

  test('publishing without asking for a push sends nothing; it can be sent later', async () => {
    await registerToken('device-1');
    const created = await T.call(ADMIN, 'admin_announcement_create', {
      p_announcement: { title: 'Test title', body: 'B'.repeat(300) },
    });
    await T.call(ADMIN, 'admin_announcement_publish', { p_id: created.id, p_confirm: true });
    assert.deepEqual(await sent(), []);

    const later = await T.call(ADMIN, 'admin_announcement_publish', {
      p_id: created.id,
      p_confirm: true,
      p_send_push: true,
    });
    assert.equal(later.push_requested, true);
    const requests = await sent();
    assert.equal(requests.length, 1);
    // Long text is shortened for the notification.
    assert.equal(requests[0].body[0].body.length, 240);
  });

  test('many phones are sent in groups of 100', async () => {
    await T.db.query(
      `INSERT INTO notification_devices
         (id, masjid_id, user_installation_id, push_token, push_enabled, created_at)
       SELECT gen_random_uuid(), $1, gen_random_uuid(), 'ExponentPushToken[bulk-' || n || ']',
              true, now() - INTERVAL '2 days'
       FROM generate_series(1, 250) AS n`,
      [MASJID],
    );
    await publishTimings('06:00', true);
    const requests = await sent();
    assert.deepEqual(
      requests.map((request) => request.body.length),
      [100, 100, 50],
    );
    const tokens = requests.flatMap((request) => request.body.map((message) => message.to));
    assert.equal(new Set(tokens).size, 250);
    assert.equal((await T.one(`SELECT device_count FROM push_messages`)).device_count, 250);
    assert.equal((await T.one(`SELECT count(*)::int AS n FROM push_batches`)).n, 3);
  });

  test('the Expo access token is sent only when one has been stored', async () => {
    await registerToken('device-1');
    await T.db.exec(`
      INSERT INTO vault.decrypted_secrets VALUES ('alfalaah_expo_access_token', 'test-expo-token')`);
    await publishTimings('06:00', true);
    assert.equal((await sent())[0].headers.Authorization, 'Bearer test-expo-token');
  });

  test('a push that cannot be queued never undoes the publish', async () => {
    await registerToken('device-1');
    await T.db.exec(`
      ALTER FUNCTION net.http_post(TEXT, JSONB, JSONB, JSONB, INTEGER) RENAME TO http_post_ok;
      CREATE FUNCTION net.http_post(
        url TEXT, body JSONB DEFAULT '{}', params JSONB DEFAULT '{}', headers JSONB DEFAULT '{}',
        timeout_milliseconds INTEGER DEFAULT 5000
      ) RETURNS BIGINT LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'network is down'; END $$;
    `);
    try {
      const result = await publishTimings('06:00', true);
      assert.equal(result.changed, true);
      const days = await T.callAnon('public_days', {
        p_from: MONDAY,
        p_to: MONDAY,
        p_with_timings: true,
      });
      assert.equal(days.prayers.length, 1);
      assert.equal((await T.one(`SELECT count(*)::int AS n FROM push_messages`)).n, 0);
    } finally {
      await T.db.exec(`
        DROP FUNCTION net.http_post(TEXT, JSONB, JSONB, JSONB, INTEGER);
        ALTER FUNCTION net.http_post_ok(TEXT, JSONB, JSONB, JSONB, INTEGER) RENAME TO http_post;
      `);
    }
  });
});

// ---------------------------------------------------------------- Expo's answers

describe('reading Expo\'s answers', () => {
  test('a token Apple no longer knows is switched off and not used again', async () => {
    const gone = await registerToken('gone');
    const fine = await registerToken('fine');
    await T.db.exec(`UPDATE notification_devices SET updated_at = updated_at - INTERVAL '1 minute'`);
    await publishTimings('06:00', true);
    const batch = await expoAnswers({ 'ExponentPushToken[gone]': GONE });

    assert.equal((await T.one(`SELECT push_sweep() AS n`)).n, 1);
    const found = await T.rows(
      `SELECT user_installation_id AS installation, push_token, push_enabled
       FROM notification_devices`,
    );
    assert.deepEqual(
      found.find((row) => row.installation === gone),
      { installation: gone, push_token: null, push_enabled: false },
    );
    assert.equal(found.find((row) => row.installation === fine).push_enabled, true);
    const checked = await T.one(`SELECT * FROM push_batches WHERE id = $1`, [batch.id]);
    assert.equal(checked.outcome, 'sent');
    assert.notEqual(checked.checked_at, null);

    // The next push goes to the working phone only, and the sweep does not repeat itself.
    assert.equal((await T.one(`SELECT push_sweep() AS n`)).n, 0);
    await publishTimings('06:05', true);
    const requests = await sent();
    assert.deepEqual(
      requests[1].body.map((message) => message.to),
      ['ExponentPushToken[fine]'],
    );
  });

  test('answers are read before the next push without waiting for the hourly sweep', async () => {
    await registerToken('gone');
    await T.db.exec(`UPDATE notification_devices SET updated_at = updated_at - INTERVAL '1 minute'`);
    await publishTimings('06:00', true);
    await expoAnswers({ 'ExponentPushToken[gone]': GONE });
    await publishTimings('06:05', true);
    assert.equal((await sent()).length, 1);
  });

  test('a phone that checked in after the push keeps its new token', async () => {
    const installation = await registerToken('old');
    await T.db.exec(`UPDATE notification_devices SET updated_at = updated_at - INTERVAL '1 minute'`);
    await publishTimings('06:00', true);
    await expoAnswers({ 'ExponentPushToken[old]': GONE });
    await register(installation, { push_token: 'ExponentPushToken[new]' });

    assert.equal((await T.one(`SELECT push_sweep() AS n`)).n, 0);
    assert.deepEqual(await devices(), { [installation]: true });
  });

  test('other errors switch nothing off', async () => {
    const installation = await registerToken('busy');
    await T.db.exec(`UPDATE notification_devices SET updated_at = updated_at - INTERVAL '1 minute'`);
    await publishTimings('06:00', true);
    await expoAnswers({
      'ExponentPushToken[busy]': { status: 'error', details: { error: 'MessageRateExceeded' } },
    });
    assert.equal((await T.one(`SELECT push_sweep() AS n`)).n, 0);
    assert.deepEqual(await devices(), { [installation]: true });
  });

  const OUTCOMES = {
    'Expo answered with an error': [{ status: 500, content: 'oops' }, 'http_500'],
    'the request timed out': [{ status: null, timedOut: true, content: null }, 'timed_out'],
    'the request failed': [{ status: null, content: null }, 'http_error'],
    'the answer could not be read': [{ content: '<html>' }, 'unreadable'],
  };

  for (const [name, [answer, outcome]] of Object.entries(OUTCOMES)) {
    test(`when ${name}, it is recorded and no phone is switched off`, async () => {
      const installation = await registerToken('device-1');
      await T.db.exec(
        `UPDATE notification_devices SET updated_at = updated_at - INTERVAL '1 minute'`,
      );
      await publishTimings('06:00', true);
      await expoAnswers({}, answer);
      assert.equal((await T.one(`SELECT push_sweep() AS n`)).n, 0);
      assert.equal((await T.one(`SELECT outcome FROM push_batches`)).outcome, outcome);
      assert.deepEqual(await devices(), { [installation]: true });
    });
  }

  test('a request with no answer is given up on after five hours', async () => {
    await registerToken('device-1');
    await publishTimings('06:00', true);
    await T.db.exec(`SELECT push_sweep()`);
    assert.equal((await T.one(`SELECT checked_at FROM push_batches`)).checked_at, null);

    await T.db.exec(`UPDATE push_batches SET created_at = created_at - INTERVAL '6 hours'`);
    await T.db.exec(`SELECT push_sweep()`);
    assert.equal((await T.one(`SELECT outcome FROM push_batches`)).outcome, 'no_answer');
  });

  test('the record of a push is deleted after 30 days', async () => {
    await registerToken('device-1');
    await publishTimings('06:00', true);
    await T.db.exec(`UPDATE push_messages SET created_at = created_at - INTERVAL '29 days'`);
    await T.db.exec(`SELECT push_sweep()`);
    assert.equal((await T.one(`SELECT count(*)::int AS n FROM push_messages`)).n, 1);

    await T.db.exec(`UPDATE push_messages SET created_at = created_at - INTERVAL '2 days'`);
    await T.db.exec(`SELECT push_sweep()`);
    assert.equal((await T.one(`SELECT count(*)::int AS n FROM push_messages`)).n, 0);
    assert.equal((await T.one(`SELECT count(*)::int AS n FROM push_batches`)).n, 0);
  });

  test('the record of a push holds no message text and no token', async () => {
    await registerToken('device-1');
    const created = await T.call(ADMIN, 'admin_announcement_create', {
      p_announcement: { title: 'Test title', body: 'A private-looking body' },
    });
    await T.call(ADMIN, 'admin_announcement_publish', {
      p_id: created.id,
      p_confirm: true,
      p_send_push: true,
    });
    const stored = JSON.stringify([
      await T.rows(`SELECT * FROM push_messages`),
      await T.rows(`SELECT * FROM push_batches`),
    ]);
    assert.equal(stored.includes('A private-looking body'), false);
    assert.equal(stored.includes('ExponentPushToken'), false);
  });
});
