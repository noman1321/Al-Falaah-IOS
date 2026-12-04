// The iPhone app and the database must agree on names: which functions exist,
// what their arguments are called, which fields go in and which come back.
// This reads the app's own source (`apps/ios/src/data`) and checks it against
// the real migrations, so a renamed argument or field fails here rather than
// on a committee member's phone.
//
// All timings, names and dates here are made-up test data, not masjid timings.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ADMIN, AUTH_STUB, NET_STUB, OWNER, boot } from '../test-support/pglite.mjs';

const APP_DATA = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'ios', 'src', 'data');
const read = (...parts) => readFileSync(join(APP_DATA, ...parts), 'utf8');

/** Field names of every `export interface` in a TypeScript file, with `extends` followed. */
function readInterfaces(source) {
  const declared = new Map();
  const pattern = /export interface (\w+)(?: extends (\w+))? \{([^}]*)\}/g;
  for (const [, name, parent, body] of source.matchAll(pattern)) {
    const fields = [...body.matchAll(/^\s*(\w+)\??:/gm)].map((match) => match[1]);
    declared.set(name, { parent, fields });
  }
  const fieldsOf = (name) => {
    const entry = declared.get(name);
    assert.ok(entry, `the app has no interface called ${name}`);
    return [...(entry.parent ? fieldsOf(entry.parent) : []), ...entry.fields];
  };
  return (name) => fieldsOf(name).sort();
}

/** Every database function the app's client calls, with the argument names it sends. */
function readCalls(source, pattern) {
  const matches = [...source.matchAll(pattern)];
  const calls = new Map();
  matches.forEach((match, index) => {
    const end = index + 1 < matches.length ? matches[index + 1].index : source.length;
    const text = source.slice(match.index, end);
    const args = new Set([...text.matchAll(/\b(p_\w+)\s*:/g)].map((found) => found[1]));
    if (/\bCONFIRM\b/.test(text)) args.add('p_confirm');
    const known = calls.get(match[1]) ?? [];
    calls.set(match[1], [...known, [...args].sort()]);
  });
  return calls;
}

const fieldsOf = readInterfaces(read('admin', 'admin-dto.ts'));
const adminCalls = readCalls(read('admin', 'admin-api.ts'), /\bcall(?:<\w+>)?\(\s*'(\w+)'/g);
const deviceCalls = readCalls(read('supabase', 'device-api.ts'), /^\s*'(register_device)'/gm);

const keys = (value) => Object.keys(value).sort();

/** Asserts that what the database returned has exactly the fields the app's type lists. */
function sameShape(value, typeName, { appAdds = [] } = {}) {
  assert.ok(value && typeof value === 'object', `${typeName}: nothing came back`);
  const expected = fieldsOf(typeName).filter((field) => !appAdds.includes(field));
  assert.deepEqual(keys(value), expected, `${typeName} does not match what the database returns`);
}

/** Asserts that a sample has exactly the fields of the app's input type, then returns it. */
function sample(typeName, value) {
  assert.deepEqual(keys(value), fieldsOf(typeName), `the test sample for ${typeName} is out of date`);
  return value;
}

const MONDAY = '2026-11-30';
const PAST_FRIDAY = '2025-01-03';

let T;

before(async () => {
  T = await boot({ before: NET_STUB + AUTH_STUB });
});

beforeEach(async () => {
  await T.reset();
});

async function signatures(like) {
  const rows = await T.rows(
    `SELECT proname AS name, proargnames AS args, pronargs AS total, pronargdefaults AS optional
       FROM pg_proc
      WHERE pronamespace = 'public'::regnamespace AND proname LIKE $1`,
    [like],
  );
  return new Map(rows.map((row) => [row.name, row]));
}

function checkCalls(calls, known) {
  for (const [name, sentLists] of calls) {
    const fn = known.get(name);
    assert.ok(fn, `the app calls ${name}, which the database does not have`);
    const all = fn.args ?? [];
    const required = all.slice(0, fn.total - fn.optional);
    for (const sent of sentLists) {
      for (const arg of sent) {
        assert.ok(all.includes(arg), `the app sends ${arg} to ${name}, which takes ${all.join(', ')}`);
      }
      for (const arg of required) {
        assert.ok(sent.includes(arg), `the app does not send ${arg} to ${name}`);
      }
    }
  }
}

describe('function names and arguments', () => {
  test('every admin function the app calls exists, with those argument names', async () => {
    const known = await signatures('admin\\_%');
    assert.ok(adminCalls.size > 30, 'the admin client could not be read');
    checkCalls(adminCalls, known);
  });

  test('every admin function in the database is used by the app', async () => {
    const known = await signatures('admin\\_%');
    assert.deepEqual([...adminCalls.keys()].sort(), [...known.keys()].sort());
  });

  test('push sign-up sends the arguments register_device takes', async () => {
    const known = await signatures('register\\_device');
    assert.deepEqual([...deviceCalls.keys()], ['register_device']);
    checkCalls(deviceCalls, known);
    assert.deepEqual(deviceCalls.get('register_device'), [['p_installation_id', 'p_registration']]);
  });

  test('publishing always sends the confirmation the database requires', async () => {
    for (const [name, sentLists] of adminCalls) {
      if (!/publish/.test(name) || /unpublish/.test(name)) continue;
      const fn = (await signatures(name)).get(name);
      if (!(fn.args ?? []).includes('p_confirm')) continue;
      const publishing = sentLists.filter((sent) => sent.includes('p_confirm'));
      assert.ok(publishing.length > 0, `${name} is called without p_confirm`);
    }
  });
});

describe('what goes in and what comes back', () => {
  test('who is signed in', async () => {
    sameShape(await T.call(OWNER, 'admin_me'), 'AdminMeDto');
  });

  test('prayer timings', async () => {
    const prayers = [
      sample('PrayerTimingInput', {
        prayer_name: 'fajr',
        azaan_time: '05:40',
        jamaat_time: '06:00',
        qaza_time: '06:50',
      }),
    ];
    const saved = await T.call(ADMIN, 'admin_schedule_save', { p_day: MONDAY, p_prayers: prayers });
    sameShape(saved, 'AdminScheduleDayDto');
    sameShape(saved.draft[0], 'AdminPrayerTimingDto');

    const result = await T.call(ADMIN, 'admin_schedule_publish', {
      p_day: MONDAY,
      p_confirm: true,
      p_notify: false,
    });
    sameShape(result, 'PublishResultDto');

    const day = await T.call(ADMIN, 'admin_schedule_day', { p_day: MONDAY });
    sameShape(day, 'AdminScheduleDayDto');
    sameShape(day.published[0], 'AdminPrayerTimingDto');

    const range = { p_from: MONDAY, p_to: '2026-12-02' };
    sameShape(
      await T.call(ADMIN, 'admin_schedule_save_range', { ...range, p_prayers: prayers }),
      'RangeSaveResultDto',
    );
    sameShape(
      await T.call(ADMIN, 'admin_schedule_publish_range', { ...range, p_confirm: true, p_notify: false }),
      'PublishResultDto',
    );
  });

  test('Juma timings', async () => {
    const slots = [sample('JumaSlotInput', { slot_number: 1, azaan_time: '12:45', jamaat_time: '13:15' })];
    const entry = await T.call(ADMIN, 'admin_juma_save', { p_effective_date: PAST_FRIDAY, p_slots: slots });
    sameShape(entry, 'AdminJumaEntryDto');
    sameShape(entry.draft[0], 'AdminJumaSlotDto');
    sameShape(
      await T.call(ADMIN, 'admin_juma_publish', {
        p_effective_date: PAST_FRIDAY,
        p_confirm: true,
        p_notify: false,
      }),
      'PublishResultDto',
    );
    const list = await T.call(ADMIN, 'admin_juma_list');
    sameShape(list, 'AdminJumaListDto');
    sameShape(list.items[0], 'AdminJumaEntryDto');
    sameShape(list.items[0].published[0], 'AdminJumaSlotDto');
  });

  test('prayer periods', async () => {
    const periods = [
      sample('PeriodInput', {
        period_name: 'tulu',
        start_time: '06:55',
        end_time: '07:15',
        description: null,
      }),
    ];
    const day = await T.call(ADMIN, 'admin_periods_save', { p_day: MONDAY, p_periods: periods });
    sameShape(day, 'AdminPeriodsDayDto');
    sameShape(day.draft[0], 'AdminPeriodDto');
    sameShape(
      await T.call(ADMIN, 'admin_periods_publish', { p_day: MONDAY, p_confirm: true }),
      'PublishResultDto',
    );
    sameShape(await T.call(ADMIN, 'admin_periods_day', { p_day: MONDAY }), 'AdminPeriodsDayDto');

    const range = { p_from: MONDAY, p_to: '2026-12-02' };
    sameShape(
      await T.call(ADMIN, 'admin_periods_save_range', { ...range, p_periods: periods }),
      'RangeSaveResultDto',
    );
    sameShape(
      await T.call(ADMIN, 'admin_periods_publish_range', { ...range, p_confirm: true }),
      'PublishResultDto',
    );
  });

  test('Hijri date settings', async () => {
    // The app works out `today_hijri` itself; the database sends the rest.
    const appAdds = ['today_hijri'];
    sameShape(await T.call(ADMIN, 'admin_hijri'), 'AdminHijriDto', { appAdds });
    sameShape(
      await T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: 1 }),
      'AdminHijriDto',
      { appAdds },
    );
    const saved = await T.call(ADMIN, 'admin_hijri_save_override', {
      p_gregorian_date: MONDAY,
      p_override: sample('HijriOverrideInput', {
        hijri_year: 1448,
        hijri_month: 6,
        hijri_day: 20,
        reason: 'Test',
      }),
    });
    sameShape(saved, 'AdminHijriDto', { appAdds });
    sameShape(saved.overrides[0], 'HijriOverrideDto');
  });

  test('events', async () => {
    const event = sample('EventInput', {
      title: 'Test event',
      category: 'masjid',
      description: 'Test',
      recommended_acts: null,
      gregorian_date: MONDAY,
      hijri_month: null,
      hijri_day: null,
    });
    const created = await T.call(ADMIN, 'admin_event_create', { p_event: event });
    sameShape(created, 'AdminEventDto');
    sameShape(
      await T.call(ADMIN, 'admin_event_update', { p_id: created.id, p_changes: event }),
      'AdminEventDto',
    );
    sameShape(
      await T.call(ADMIN, 'admin_event_set_published', {
        p_id: created.id,
        p_published: true,
        p_confirm: true,
      }),
      'AdminEventDto',
    );
    // Taking an event down is sent without the confirmation, as the app does.
    const hidden = await T.call(ADMIN, 'admin_event_set_published', {
      p_id: created.id,
      p_published: false,
    });
    sameShape(hidden, 'AdminEventDto');
    assert.equal(hidden.is_published, false);

    const list = await T.call(ADMIN, 'admin_events_list');
    sameShape(list, 'AdminEventListDto');
    sameShape(list.items[0], 'AdminEventDto');
  });

  test('announcements', async () => {
    const announcement = sample('AnnouncementInput', {
      title: 'Test announcement',
      body: 'Test body',
      category: null,
      publish_at: null,
      expires_at: null,
    });
    const created = await T.call(ADMIN, 'admin_announcement_create', { p_announcement: announcement });
    sameShape(created, 'AdminAnnouncementDto');
    sameShape(
      await T.call(ADMIN, 'admin_announcement_update', { p_id: created.id, p_changes: announcement }),
      'AdminAnnouncementDto',
    );
    const published = await T.call(ADMIN, 'admin_announcement_publish', {
      p_id: created.id,
      p_confirm: true,
      p_send_push: false,
    });
    sameShape(published, 'AnnouncementPublishDto');
    sameShape(published.announcement, 'AdminAnnouncementDto');
    sameShape(
      await T.call(ADMIN, 'admin_announcement_unpublish', { p_id: created.id }),
      'AdminAnnouncementDto',
    );
    const list = await T.call(ADMIN, 'admin_announcements_list', { p_limit: 50, p_offset: 0 });
    sameShape(list, 'AdminAnnouncementListDto');
    sameShape(list.items[0], 'AdminAnnouncementDto');
  });

  test('Ramadan', async () => {
    const days = [
      sample('RamadanDayInput', {
        ramadan_day: 1,
        gregorian_date: '2027-02-08',
        sehri_end_time: '05:45',
        iftar_time: '18:35',
      }),
    ];
    const saved = await T.call(ADMIN, 'admin_ramadan_save_schedule', { p_days: days });
    sameShape(saved, 'AdminRamadanDto');
    sameShape(saved.draft[0], 'AdminRamadanDayDto');
    sameShape(await T.call(ADMIN, 'admin_ramadan_publish', { p_confirm: true }), 'PublishResultDto');
    sameShape(
      await T.call(ADMIN, 'admin_ramadan_save_settings', { p_is_enabled: true, p_ramadan_year: 1448 }),
      'AdminRamadanDto',
    );
    // Switching Ramadan mode off sends no year, as the app does.
    sameShape(
      await T.call(ADMIN, 'admin_ramadan_save_settings', { p_is_enabled: false, p_ramadan_year: null }),
      'AdminRamadanDto',
    );
    sameShape(await T.call(ADMIN, 'admin_ramadan'), 'AdminRamadanDto');
  });

  test('masjid details and app settings take every field the app sends', async () => {
    await T.call(ADMIN, 'admin_masjid_update', {
      p_masjid: sample('MasjidUpdateInput', {
        name: 'Test Masjid',
        address: 'Test address, Mumbai',
        latitude: 19.076,
        longitude: 72.8777,
        history_text: 'Test history',
        phone: '+91 22 5550 0100',
        email: 'office@example.test',
        website_url: 'https://example.test',
        youtube_url: 'https://www.youtube.com/@example',
        instagram_url: 'https://www.instagram.com/example',
      }),
    });
    // Every optional field cleared, which is what an empty form sends.
    await T.call(ADMIN, 'admin_masjid_update', {
      p_masjid: sample('MasjidUpdateInput', {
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
      }),
    });
    await T.call(ADMIN, 'admin_app_settings_update', {
      p_settings: sample('AppSettingsUpdateInput', {
        minimum_supported_app_version: '1.0.0',
        latest_app_version: '1.1.0',
        update_banner_title: 'Test title',
        update_banner_body: 'Test body',
        update_banner_url: 'https://example.test/update',
        is_update_banner_enabled: true,
        developer_contact: 'dev@example.test',
      }),
    });
    await T.call(ADMIN, 'admin_app_settings_update', {
      p_settings: sample('AppSettingsUpdateInput', {
        minimum_supported_app_version: null,
        latest_app_version: null,
        update_banner_title: null,
        update_banner_body: null,
        update_banner_url: null,
        is_update_banner_enabled: false,
        developer_contact: null,
      }),
    });
  });

  test('admin accounts', async () => {
    const list = await T.call(OWNER, 'admin_users_list');
    sameShape(list, 'AdminUserListDto');
    sameShape(list.items[0], 'AdminUserDto');

    await T.db.exec(`
      INSERT INTO vault.decrypted_secrets (name, decrypted_secret) VALUES
        ('alfalaah_project_url', 'https://project.test/'),
        ('alfalaah_service_key', 'test-secret-key-value');
      INSERT INTO extensions.next_answer (status, content)
      VALUES (200, '{"id":"bbbbbbbb-0000-4000-8000-000000000001"}');
    `);
    const created = await T.call(OWNER, 'admin_user_create', {
      p_email: 'new.admin@example.test',
      p_password: 'long-password-1',
      p_role: 'editor',
    });
    sameShape(created, 'AdminUserDto');
    sameShape(
      await T.call(OWNER, 'admin_user_update', { p_id: created.id, p_changes: { role: 'admin' } }),
      'AdminUserDto',
    );
    sameShape(
      await T.call(OWNER, 'admin_user_update', { p_id: created.id, p_changes: { is_active: false } }),
      'AdminUserDto',
    );
  });

  test('the audit log', async () => {
    await T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: 1 });
    const page = await T.call(OWNER, 'admin_audit_logs', { p_limit: 50, p_offset: 0 });
    sameShape(page, 'AuditLogListDto');
    sameShape(page.items[0], 'AuditLogDto');
  });

  test('push sign-up takes exactly what the app sends', async () => {
    const dto = read('api', 'dto.ts');
    const registration = {
      push_token: 'ExponentPushToken[contract-test]',
      app_version: '1.0.0',
      notification_permission_status: 'granted',
      push_enabled: true,
    };
    assert.deepEqual(keys(registration), readInterfaces(dto)('DeviceRegistrationDto'));
    const answer = await T.callAnon('register_device', {
      p_installation_id: 'cccccccc-0000-4000-8000-000000000001',
      p_registration: registration,
    });
    assert.equal(answer.push_enabled, true);
  });
});
