// What the admin functions do: drafts, publishing, validation and the audit
// log. Runs the real migrations on PGlite and calls the functions the way
// Supabase's Data API does.
//
// All timings, names and dates here are made-up test data, not masjid timings.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, beforeEach, describe, test } from 'node:test';

import { ADMIN, EDITOR, OWNER, boot, refused } from '../test-support/pglite.mjs';

const MONDAY = '2026-11-30';
const FRIDAY = '2026-12-04';
// A Friday that is in the past whenever the tests run.
const PAST_FRIDAY = '2025-01-03';

const PRAYERS = [
  { prayer_name: 'fajr', azaan_time: '05:40', jamaat_time: '06:00', qaza_time: '06:50' },
  { prayer_name: 'dhuhr', azaan_time: '13:00', jamaat_time: '13:30', qaza_time: null },
  { prayer_name: 'asr', azaan_time: '16:30', jamaat_time: '16:45', qaza_time: null },
  { prayer_name: 'maghrib', azaan_time: '18:05', jamaat_time: '18:08', qaza_time: null },
  { prayer_name: 'isha', azaan_time: '19:45', jamaat_time: '20:00', qaza_time: null },
];

const PERIODS = [
  { period_name: 'tulu', start_time: '06:55', end_time: '07:15' },
  { period_name: 'zawaal', start_time: '12:20', end_time: '12:30', description: 'Test' },
  { period_name: 'gurub', start_time: '17:50', end_time: '18:05' },
];

let T;

before(async () => {
  T = await boot();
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

async function publicDays(from, to = from) {
  return T.callAnon('public_days', { p_from: from, p_to: to, p_with_timings: true });
}

async function snapshot() {
  return T.callAnon('public_snapshot', { p_from: MONDAY, p_to: MONDAY });
}

async function publishPrayers(day, prayers = PRAYERS) {
  await T.call(ADMIN, 'admin_schedule_save', { p_day: day, p_prayers: prayers });
  return T.call(ADMIN, 'admin_schedule_publish', { p_day: day, p_confirm: true });
}

async function publishJuma(effectiveDate, slots) {
  await T.call(ADMIN, 'admin_juma_save', { p_effective_date: effectiveDate, p_slots: slots });
  return T.call(ADMIN, 'admin_juma_publish', { p_effective_date: effectiveDate, p_confirm: true });
}

const invalid = (promise, message) => refused(promise, 422, 'validation_error', message);

// ---------------------------------------------------------------- prayers

describe('prayer timings', () => {
  test('the day view shows the draft, what is published, and warnings', async () => {
    const empty = await T.call(ADMIN, 'admin_schedule_day', { p_day: MONDAY });
    assert.deepEqual(empty.draft, []);
    assert.deepEqual(empty.published, []);
    assert.equal(empty.date, MONDAY);
    assert.equal(empty.is_friday, false);
    assert.equal(empty.has_unpublished_changes, false);
    assert.equal(empty.warnings.length, 5);

    const partial = await T.call(ADMIN, 'admin_schedule_save', {
      p_day: MONDAY,
      p_prayers: PRAYERS.slice(0, 4),
    });
    assert.equal(partial.has_unpublished_changes, true);
    assert.deepEqual(partial.warnings, ["Isha has no Jama'at time."]);
    assert.equal(partial.last_published_at, null);
    assert.deepEqual(
      partial.draft.map((p) => p.prayer_name),
      ['fajr', 'dhuhr', 'asr', 'maghrib'],
    );

    await publishPrayers(MONDAY);
    const done = await T.call(ADMIN, 'admin_schedule_day', { p_day: MONDAY });
    assert.deepEqual(done.draft, []);
    assert.equal(done.published.length, 5);
    assert.deepEqual(done.warnings, []);
    assert.notEqual(done.last_published_at, null);
    assert.equal(done.has_unpublished_changes, false);
  });

  test('Friday warnings skip Dhuhr and flag a missing Juma timing', async () => {
    const day = await T.call(ADMIN, 'admin_schedule_save', {
      p_day: FRIDAY,
      p_prayers: PRAYERS.filter((p) => p.prayer_name !== 'dhuhr'),
    });
    assert.equal(day.is_friday, true);
    assert.deepEqual(day.warnings, ['No Juma timing is published for this Friday.']);

    await publishJuma(FRIDAY, [{ slot_number: 1, jamaat_time: '13:15' }]);
    const after = await T.call(ADMIN, 'admin_schedule_day', { p_day: FRIDAY });
    assert.deepEqual(after.warnings, []);
  });

  const INVALID_PRAYERS = {
    'azaan after jamaat': [
      [{ prayer_name: 'fajr', azaan_time: '06:10', jamaat_time: '06:00' }],
      "Fajr: Azaan time cannot be after Jama'at time.",
    ],
    'out of order': [
      [
        { prayer_name: 'asr', jamaat_time: '13:00' },
        { prayer_name: 'dhuhr', jamaat_time: '13:30' },
      ],
      "Asr Jama'at must be later than Dhuhr Jama'at.",
    ],
    duplicate: [
      [
        { prayer_name: 'fajr', jamaat_time: '06:00' },
        { prayer_name: 'fajr', jamaat_time: '06:00' },
      ],
      'Each prayer may appear only once.',
    ],
    'unknown prayer': [[{ prayer_name: 'juma', jamaat_time: '13:00' }], 'Unknown prayer: juma.'],
    'no prayer name': [[{ jamaat_time: '13:00' }], 'The prayer name is required.'],
    'bad time': [[{ prayer_name: 'fajr', jamaat_time: '25:00' }], /must be a time such as 13:15/],
    'time with an offset': [
      [{ prayer_name: 'fajr', jamaat_time: '06:00+05:30' }],
      /must be a time such as 13:15/,
    ],
    'time as a number': [[{ prayer_name: 'fajr', jamaat_time: 600 }], /must be a time/],
    'unknown field': [
      [{ prayer_name: 'fajr', jamaat_time: '06:00', status: 'published' }],
      'Unknown field: status.',
    ],
    empty: [[], /Give between 1 and 5 prayers/],
    'too many': [[...PRAYERS, { prayer_name: 'fajr', jamaat_time: '06:00' }], /Give between/],
    'not a list': [{ prayer_name: 'fajr' }, /Give between/],
    missing: [null, /Give between/],
    'an item that is not an object': [['fajr'], /Each prayer is missing/],
  };

  for (const [name, [prayers, message]] of Object.entries(INVALID_PRAYERS)) {
    test(`invalid timings are refused: ${name}`, async () => {
      await invalid(
        T.call(ADMIN, 'admin_schedule_save', { p_day: MONDAY, p_prayers: prayers }),
        message,
      );
      await invalid(
        T.call(ADMIN, 'admin_schedule_save_range', {
          p_from: MONDAY,
          p_to: MONDAY,
          p_prayers: prayers,
        }),
        message,
      );
      assert.deepEqual(await audit(), []);
      assert.equal((await T.one(`SELECT count(*)::int AS n FROM prayer_timings`)).n, 0);
    });
  }

  test('a date is required', async () => {
    await invalid(T.call(ADMIN, 'admin_schedule_save', { p_day: null, p_prayers: PRAYERS }));
    await invalid(T.call(ADMIN, 'admin_schedule_day', { p_day: null }));
    await invalid(T.call(ADMIN, 'admin_schedule_publish', { p_day: null, p_confirm: true }));
  });

  test('seconds are dropped and times come back as HH:mm:ss', async () => {
    const day = await T.call(ADMIN, 'admin_schedule_save', {
      p_day: MONDAY,
      p_prayers: [{ prayer_name: 'fajr', jamaat_time: '06:00:45' }],
    });
    assert.equal(day.draft[0].jamaat_time, '06:00:00');
    assert.equal(day.draft[0].azaan_time, null);
  });

  test('saving again changes only the prayers that are listed', async () => {
    await T.call(EDITOR, 'admin_schedule_save', { p_day: MONDAY, p_prayers: PRAYERS });
    const day = await T.call(EDITOR, 'admin_schedule_save', {
      p_day: MONDAY,
      p_prayers: [{ prayer_name: 'fajr', jamaat_time: '06:05' }],
    });
    assert.equal(day.draft.length, 5);
    assert.deepEqual(day.draft[0], {
      prayer_name: 'fajr',
      azaan_time: null,
      jamaat_time: '06:05:00',
      qaza_time: null,
      updated_at: day.draft[0].updated_at,
      published_at: null,
    });
    assert.equal(day.draft[1].jamaat_time, '13:30:00');
    assert.deepEqual(
      (await audit('prayer_schedule')).map((entry) => entry.action),
      ['update', 'create'],
    );
  });

  test('save and publish write audit records with the actor and the values', async () => {
    await T.call(EDITOR, 'admin_schedule_save', { p_day: MONDAY, p_prayers: PRAYERS });
    await T.call(ADMIN, 'admin_schedule_publish', { p_day: MONDAY, p_confirm: true });

    const [publish, save] = await audit('prayer_schedule');
    assert.deepEqual(
      [save.action, save.actor_role, save.entity_id],
      ['create', 'editor', MONDAY],
    );
    assert.equal(save.actor_email, 'editor@masjid.test');
    assert.equal(save.actor_auth_user_id, EDITOR);
    assert.ok(save.request_id);
    assert.deepEqual(save.before_data, { draft: [] });
    assert.equal(save.after_data.draft.length, 5);

    assert.deepEqual([publish.action, publish.actor_role], ['publish', 'admin']);
    assert.deepEqual(publish.before_data, { published: [] });
    assert.deepEqual(
      publish.after_data.published.find((p) => p.prayer_name === 'fajr'),
      {
        prayer_name: 'fajr',
        azaan_time: '05:40:00',
        jamaat_time: '06:00:00',
        qaza_time: '06:50:00',
      },
    );
  });

  test('repeating a publish is a safe no-op', async () => {
    await publishPrayers(MONDAY);
    const again = await T.call(ADMIN, 'admin_schedule_publish', {
      p_day: MONDAY,
      p_confirm: true,
      p_notify: true,
    });
    assert.deepEqual(again, { changed: false, published_dates: [], push_requested: false });
    assert.equal((await audit('prayer_schedule')).length, 2);
  });

  test('publishing changes what worshippers see, and the content version', async () => {
    await T.call(ADMIN, 'admin_schedule_save', { p_day: MONDAY, p_prayers: PRAYERS });
    const before = await T.callAnon('public_content_version');
    assert.deepEqual((await publicDays(MONDAY)).prayers, []);

    const result = await T.call(ADMIN, 'admin_schedule_publish', {
      p_day: MONDAY,
      p_confirm: true,
    });
    assert.deepEqual(result, {
      changed: true,
      published_dates: [MONDAY],
      push_requested: false,
    });
    assert.equal((await publicDays(MONDAY)).prayers.length, 5);
    assert.notEqual(await T.callAnon('public_content_version'), before);

    // A corrected time replaces the published one.
    await publishPrayers(MONDAY, [{ prayer_name: 'fajr', jamaat_time: '06:10' }]);
    const fajr = (await publicDays(MONDAY)).prayers.find((p) => p.prayer_name === 'fajr');
    assert.equal(fajr.jamaat_time, '06:10:00');
    assert.equal((await publicDays(MONDAY)).prayers.length, 5);
  });

  test('asking for a push where the push extension is missing still publishes', async () => {
    // This database was started without pg_net, like a plain PostgreSQL.
    await T.call(ADMIN, 'admin_schedule_save', { p_day: MONDAY, p_prayers: PRAYERS });
    const result = await T.call(ADMIN, 'admin_schedule_publish', {
      p_day: MONDAY,
      p_confirm: true,
      p_notify: true,
    });
    assert.equal(result.changed, true);
    assert.equal((await publicDays(MONDAY)).prayers.length, 5);
    assert.equal((await T.one(`SELECT count(*)::int AS n FROM push_messages`)).n, 0);
  });

  test('a range is saved and published per date, with one audit record each', async () => {
    const saved = await T.call(ADMIN, 'admin_schedule_save_range', {
      p_from: MONDAY,
      p_to: '2026-12-02',
      p_prayers: PRAYERS,
    });
    assert.deepEqual(saved.saved_dates, [MONDAY, '2026-12-01', '2026-12-02']);

    const published = await T.call(ADMIN, 'admin_schedule_publish_range', {
      p_from: MONDAY,
      p_to: '2026-12-31',
      p_confirm: true,
    });
    assert.deepEqual(published.published_dates, [MONDAY, '2026-12-01', '2026-12-02']);
    assert.equal(published.changed, true);

    const publishes = (await audit('prayer_schedule'))
      .filter((entry) => entry.action === 'publish')
      .map((entry) => entry.entity_id)
      .sort();
    assert.deepEqual(publishes, ['2026-11-30', '2026-12-01', '2026-12-02']);
    assert.equal((await publicDays(MONDAY, '2026-12-02')).prayers.length, 15);

    const again = await T.call(ADMIN, 'admin_schedule_publish_range', {
      p_from: MONDAY,
      p_to: '2026-12-31',
      p_confirm: true,
      p_notify: true,
    });
    assert.deepEqual(again, { changed: false, published_dates: [], push_requested: false });
  });

  test('ranges are bounded', async () => {
    await refused(
      T.call(ADMIN, 'admin_schedule_save_range', {
        p_from: '2026-01-01',
        p_to: '2026-12-31',
        p_prayers: PRAYERS,
      }),
      400,
      'range_too_large',
    );
    await refused(
      T.call(ADMIN, 'admin_schedule_save_range', {
        p_from: '2026-11-01',
        p_to: '2027-01-02',
        p_prayers: PRAYERS,
      }),
      400,
      'range_too_large',
    );
    await refused(
      T.call(ADMIN, 'admin_schedule_save_range', {
        p_from: FRIDAY,
        p_to: MONDAY,
        p_prayers: PRAYERS,
      }),
      400,
      'invalid_range',
    );
    await refused(
      T.call(ADMIN, 'admin_schedule_publish_range', {
        p_from: '2026-01-01',
        p_to: '2026-12-31',
        p_confirm: true,
      }),
      400,
      'range_too_large',
    );
    await invalid(
      T.call(ADMIN, 'admin_schedule_save_range', { p_from: null, p_to: MONDAY, p_prayers: PRAYERS }),
    );
    assert.equal((await T.one(`SELECT count(*)::int AS n FROM prayer_timings`)).n, 0);

    // Exactly 62 days is allowed.
    const widest = await T.call(ADMIN, 'admin_schedule_save_range', {
      p_from: '2026-11-01',
      p_to: '2027-01-01',
      p_prayers: PRAYERS.slice(0, 1),
    });
    assert.equal(widest.saved_dates.length, 62);
  });
});

// ---------------------------------------------------------------- juma

describe('Juma timings', () => {
  const SLOTS = [
    { slot_number: 1, azaan_time: '12:45', jamaat_time: '13:15' },
    { slot_number: 2, jamaat_time: '14:00' },
  ];

  test('draft, publish and list', async () => {
    const saved = await T.call(EDITOR, 'admin_juma_save', {
      p_effective_date: PAST_FRIDAY,
      p_slots: SLOTS,
    });
    assert.equal(saved.has_unpublished_changes, true);
    assert.equal(saved.effective_date, PAST_FRIDAY);
    assert.deepEqual((await publicDays(PAST_FRIDAY)).juma, []);

    let listing = await T.call(ADMIN, 'admin_juma_list');
    assert.equal(listing.in_force_effective_date, null);
    assert.deepEqual(
      listing.items.map((item) => item.effective_date),
      [PAST_FRIDAY],
    );

    const published = await T.call(ADMIN, 'admin_juma_publish', {
      p_effective_date: PAST_FRIDAY,
      p_confirm: true,
    });
    assert.deepEqual(published, {
      changed: true,
      published_dates: [PAST_FRIDAY],
      push_requested: false,
    });
    listing = await T.call(ADMIN, 'admin_juma_list');
    assert.equal(listing.in_force_effective_date, PAST_FRIDAY);
    assert.equal(listing.items[0].published.length, 2);
    assert.deepEqual(listing.items[0].draft, []);
    assert.deepEqual(
      (await publicDays(PAST_FRIDAY)).juma.map((slot) => [slot.slot_number, slot.jamaat_time]),
      [
        [1, '13:15:00'],
        [2, '14:00:00'],
      ],
    );

    // An entry for the far future is listed first but is not in force yet.
    await publishJuma('2099-01-02', [{ slot_number: 1, jamaat_time: '13:00' }]);
    listing = await T.call(ADMIN, 'admin_juma_list');
    assert.deepEqual(
      listing.items.map((item) => item.effective_date),
      ['2099-01-02', PAST_FRIDAY],
    );
    assert.equal(listing.in_force_effective_date, PAST_FRIDAY);

    const repeat = await T.call(ADMIN, 'admin_juma_publish', {
      p_effective_date: PAST_FRIDAY,
      p_confirm: true,
    });
    assert.equal(repeat.changed, false);
  });

  test('publishing replaces the whole entry', async () => {
    await publishJuma(PAST_FRIDAY, SLOTS);
    await publishJuma(PAST_FRIDAY, [{ slot_number: 1, jamaat_time: '13:20' }]);
    assert.deepEqual(
      (await publicDays(PAST_FRIDAY)).juma.map((slot) => [slot.slot_number, slot.jamaat_time]),
      [[1, '13:20:00']],
    );
    assert.deepEqual(
      (await audit('juma_schedule')).map((entry) => entry.action),
      ['publish', 'create', 'publish', 'create'],
    );
  });

  const INVALID_SLOTS = {
    'slot 2 only': [{ slot_number: 2, jamaat_time: '14:00' }],
    'slot 2 not later': [
      { slot_number: 1, jamaat_time: '13:15' },
      { slot_number: 2, jamaat_time: '13:15' },
    ],
    duplicate: [
      { slot_number: 1, jamaat_time: '13:15' },
      { slot_number: 1, jamaat_time: '14:00' },
    ],
    'slot 3': [{ slot_number: 3, jamaat_time: '13:15' }],
    'no jamaat': [{ slot_number: 1 }],
    'azaan late': [{ slot_number: 1, azaan_time: '13:30', jamaat_time: '13:15' }],
    'slot as text': [{ slot_number: '1', jamaat_time: '13:15' }],
    'unknown field': [{ slot_number: 1, jamaat_time: '13:15', status: 'published' }],
    empty: [],
  };

  for (const [name, slots] of Object.entries(INVALID_SLOTS)) {
    test(`invalid Juma input is refused: ${name}`, async () => {
      await invalid(T.call(ADMIN, 'admin_juma_save', { p_effective_date: FRIDAY, p_slots: slots }));
      assert.deepEqual(await audit(), []);
    });
  }

  test('deleting an entry removes it and is audited', async () => {
    await publishJuma(PAST_FRIDAY, [{ slot_number: 1, jamaat_time: '13:15' }]);
    await T.call(ADMIN, 'admin_juma_delete', { p_effective_date: PAST_FRIDAY });
    assert.deepEqual((await publicDays(PAST_FRIDAY)).juma, []);
    const entry = (await audit('juma_schedule'))[0];
    assert.equal(entry.action, 'delete');
    assert.equal(entry.before_data.published.length, 1);
    assert.equal(entry.after_data, null);
    await refused(
      T.call(ADMIN, 'admin_juma_delete', { p_effective_date: PAST_FRIDAY }),
      404,
      'not_found',
    );
  });
});

// ---------------------------------------------------------------- prayer periods

describe('prayer periods', () => {
  const publicPeriods = async (day) => (await publicDays(day)).periods;
  const names = (periods) => periods.map((p) => p.period_name).sort();

  test('draft, publish, replace and delete', async () => {
    const saved = await T.call(EDITOR, 'admin_periods_save', { p_day: MONDAY, p_periods: PERIODS });
    assert.equal(saved.has_unpublished_changes, true);
    assert.deepEqual(
      saved.draft.map((p) => p.period_name),
      ['tulu', 'zawaal', 'gurub'],
    );
    assert.deepEqual(await publicPeriods(MONDAY), []);

    await T.call(ADMIN, 'admin_periods_publish', { p_day: MONDAY, p_confirm: true });
    let published = await publicPeriods(MONDAY);
    assert.deepEqual(names(published), ['gurub', 'tulu', 'zawaal']);
    assert.equal(published.find((p) => p.period_name === 'zawaal').description, 'Test');

    // Saving a smaller set and publishing replaces the published set for that date.
    await T.call(ADMIN, 'admin_periods_save', { p_day: MONDAY, p_periods: PERIODS.slice(0, 1) });
    const view = await T.call(ADMIN, 'admin_periods_day', { p_day: MONDAY });
    assert.equal(view.draft.length, 1);
    assert.equal(view.published.length, 3);
    await T.call(ADMIN, 'admin_periods_publish', { p_day: MONDAY, p_confirm: true });
    published = await publicPeriods(MONDAY);
    assert.deepEqual(names(published), ['tulu']);

    await T.call(ADMIN, 'admin_periods_delete', { p_day: MONDAY });
    assert.deepEqual(await publicPeriods(MONDAY), []);
    // Publishing clears the draft, so the second save starts a new draft ("create").
    assert.deepEqual(
      (await audit('prayer_periods')).map((entry) => entry.action),
      ['delete', 'publish', 'create', 'publish', 'create'],
    );
    await refused(T.call(ADMIN, 'admin_periods_delete', { p_day: MONDAY }), 404, 'not_found');
  });

  test('a second save replaces the draft set', async () => {
    await T.call(EDITOR, 'admin_periods_save', { p_day: MONDAY, p_periods: PERIODS });
    const day = await T.call(EDITOR, 'admin_periods_save', {
      p_day: MONDAY,
      p_periods: [{ period_name: 'ishraq', start_time: '07:20' }],
    });
    assert.deepEqual(
      day.draft.map((p) => p.period_name),
      ['ishraq'],
    );
  });

  test('range save and publish', async () => {
    const saved = await T.call(ADMIN, 'admin_periods_save_range', {
      p_from: MONDAY,
      p_to: '2026-12-01',
      p_periods: PERIODS,
    });
    assert.deepEqual(saved.saved_dates, [MONDAY, '2026-12-01']);
    const published = await T.call(ADMIN, 'admin_periods_publish_range', {
      p_from: MONDAY,
      p_to: '2026-12-01',
      p_confirm: true,
    });
    assert.deepEqual(published.published_dates, [MONDAY, '2026-12-01']);
    assert.equal((await publicDays(MONDAY, '2026-12-01')).periods.length, 6);
    await refused(
      T.call(ADMIN, 'admin_periods_save_range', {
        p_from: '2026-01-01',
        p_to: '2026-12-31',
        p_periods: PERIODS,
      }),
      400,
      'range_too_large',
    );
  });

  test('invalid periods are refused', async () => {
    for (const periods of [
      [PERIODS[0], PERIODS[0]],
      [{ period_name: 'sunrise', start_time: '06:55' }],
      [{ period_name: 'tulu' }],
      [{ period_name: 'tulu', start_time: '6.55' }],
      [{ period_name: 'tulu', start_time: '06:55', note: 'x' }],
      [{ period_name: 'tulu', start_time: '06:55', description: 'x'.repeat(501) }],
      [],
    ]) {
      await invalid(T.call(ADMIN, 'admin_periods_save', { p_day: MONDAY, p_periods: periods }));
    }
    assert.deepEqual(await audit(), []);
  });

  test('publishing needs confirmation', async () => {
    await T.call(ADMIN, 'admin_periods_save', { p_day: MONDAY, p_periods: PERIODS });
    await invalid(T.call(ADMIN, 'admin_periods_publish', { p_day: MONDAY, p_confirm: false }));
    await invalid(
      T.call(ADMIN, 'admin_periods_publish_range', {
        p_from: MONDAY,
        p_to: MONDAY,
        p_confirm: null,
      }),
    );
    assert.deepEqual(await publicPeriods(MONDAY), []);
  });
});

// ---------------------------------------------------------------- ramadan

describe('Ramadan', () => {
  const day = (ramadanDay, date, sehri = '05:45', iftar = '18:35') => ({
    ramadan_day: ramadanDay,
    gregorian_date: date,
    sehri_end_time: sehri,
    iftar_time: iftar,
  });

  test('the timetable is replaced as a whole', async () => {
    await T.call(ADMIN, 'admin_ramadan_save_schedule', {
      p_days: [day(1, '2027-02-08'), day(2, '2027-02-09')],
    });
    await T.call(ADMIN, 'admin_ramadan_publish', { p_confirm: true });

    // The moon was sighted a day later, so every date shifts by one.
    const draft = await T.call(ADMIN, 'admin_ramadan_save_schedule', {
      p_days: [day(1, '2027-02-09'), day(2, '2027-02-10')],
    });
    assert.equal(draft.has_unpublished_changes, true);
    assert.deepEqual(
      draft.published.map((d) => d.gregorian_date),
      ['2027-02-08', '2027-02-09'],
    );

    const result = await T.call(ADMIN, 'admin_ramadan_publish', { p_confirm: true });
    assert.deepEqual(result.published_dates, ['2027-02-09', '2027-02-10']);
    const after = await T.call(ADMIN, 'admin_ramadan');
    assert.deepEqual(
      after.published.map((d) => [d.ramadan_day, d.gregorian_date]),
      [
        [1, '2027-02-09'],
        [2, '2027-02-10'],
      ],
    );
    assert.deepEqual(after.draft, []);

    const repeat = await T.call(ADMIN, 'admin_ramadan_publish', { p_confirm: true });
    assert.equal(repeat.changed, false);
    assert.deepEqual(
      (await audit('ramadan_schedule')).map((entry) => entry.action),
      ['publish', 'create', 'publish', 'create'],
    );
  });

  const INVALID_DAYS = {
    'sehri after iftar': [day(1, '2027-02-08', '19:00')],
    'duplicate day': [day(1, '2027-02-08'), day(1, '2027-02-09')],
    'duplicate date': [day(1, '2027-02-08'), day(2, '2027-02-08')],
    'dates out of order': [day(1, '2027-02-09'), day(2, '2027-02-08')],
    'day 31': [day(31, '2027-02-08')],
    'bad date': [day(1, '2027-02-30')],
    'no iftar': [{ ramadan_day: 1, gregorian_date: '2027-02-08', sehri_end_time: '05:45' }],
    empty: [],
  };

  for (const [name, days] of Object.entries(INVALID_DAYS)) {
    test(`an invalid timetable is refused: ${name}`, async () => {
      await invalid(T.call(ADMIN, 'admin_ramadan_save_schedule', { p_days: days }));
      assert.deepEqual(await audit(), []);
    });
  }

  test('Ramadan mode is switched on by an admin, and worshippers then see the timetable', async () => {
    await T.call(EDITOR, 'admin_ramadan_save_schedule', { p_days: [day(1, '2027-02-08')] });
    await T.call(ADMIN, 'admin_ramadan_publish', { p_confirm: true });
    assert.equal((await snapshot()).ramadan.is_enabled, false);

    const view = await T.call(ADMIN, 'admin_ramadan_save_settings', {
      p_is_enabled: true,
      p_ramadan_year: 1448,
    });
    assert.equal(view.is_enabled, true);
    assert.equal(view.ramadan_year, 1448);
    const ramadan = (await snapshot()).ramadan;
    assert.equal(ramadan.is_enabled, true);
    assert.equal(ramadan.days.length, 1);

    await invalid(T.call(ADMIN, 'admin_ramadan_save_settings', { p_is_enabled: null }));
    await invalid(
      T.call(ADMIN, 'admin_ramadan_save_settings', { p_is_enabled: true, p_ramadan_year: 1200 }),
    );
    await T.call(ADMIN, 'admin_ramadan_save_settings', { p_is_enabled: false });
    assert.deepEqual(
      (await audit('ramadan_settings')).map((entry) => entry.action),
      ['update', 'create'],
    );
  });
});

// ---------------------------------------------------------------- announcements

describe('announcements', () => {
  test('the whole life of an announcement is audited', async () => {
    const created = await T.call(ADMIN, 'admin_announcement_create', {
      p_announcement: { title: '  Test title  ', body: 'Test body', category: 'general' },
    });
    assert.equal(created.title, 'Test title');
    assert.equal(created.is_published, false);
    assert.deepEqual((await snapshot()).announcements, []);

    const updated = await T.call(ADMIN, 'admin_announcement_update', {
      p_id: created.id,
      p_changes: { body: 'Corrected body' },
    });
    assert.equal(updated.body, 'Corrected body');
    assert.equal(updated.title, 'Test title');

    const published = await T.call(ADMIN, 'admin_announcement_publish', {
      p_id: created.id,
      p_confirm: true,
    });
    assert.equal(published.changed, true);
    assert.equal(published.push_requested, false);
    assert.equal(published.announcement.is_published, true);
    assert.equal(published.announcement.push_sent_at, null);
    assert.deepEqual(
      (await snapshot()).announcements.map((item) => item.body),
      ['Corrected body'],
    );

    const unpublished = await T.call(ADMIN, 'admin_announcement_unpublish', { p_id: created.id });
    assert.equal(unpublished.is_published, false);
    assert.deepEqual((await snapshot()).announcements, []);

    await T.call(ADMIN, 'admin_announcement_delete', { p_id: created.id });
    await refused(
      T.call(ADMIN, 'admin_announcement_update', { p_id: created.id, p_changes: { body: 'x' } }),
      404,
      'not_found',
    );
    assert.deepEqual((await T.call(ADMIN, 'admin_announcements_list')).items, []);

    const entries = await audit('announcement');
    assert.deepEqual(
      entries.map((entry) => entry.action),
      ['delete', 'unpublish', 'publish', 'update', 'create'],
    );
    assert.equal(entries[3].before_data.body, 'Test body');
    assert.equal(entries[3].after_data.body, 'Corrected body');
    assert.ok(entries.every((entry) => entry.entity_id === created.id));
  });

  test('repeating a publish or an unpublish changes nothing', async () => {
    const created = await T.call(ADMIN, 'admin_announcement_create', {
      p_announcement: { title: 'Title', body: 'Body' },
    });
    await T.call(ADMIN, 'admin_announcement_publish', { p_id: created.id, p_confirm: true });
    const again = await T.call(ADMIN, 'admin_announcement_publish', {
      p_id: created.id,
      p_confirm: true,
    });
    assert.equal(again.changed, false);
    await T.call(ADMIN, 'admin_announcement_unpublish', { p_id: created.id });
    await T.call(ADMIN, 'admin_announcement_unpublish', { p_id: created.id });
    assert.deepEqual(
      (await audit('announcement')).map((entry) => entry.action),
      ['unpublish', 'publish', 'create'],
    );
  });

  const INVALID_ANNOUNCEMENTS = {
    'no title': { title: '', body: 'Body' },
    'blank title': { title: '   ', body: 'Body' },
    'no body': { title: 'Title', body: '' },
    'missing body': { title: 'Title' },
    'long title': { title: 'T'.repeat(201), body: 'Body' },
    'long body': { title: 'Title', body: 'B'.repeat(5001) },
    'time without an offset': { title: 'Title', body: 'Body', publish_at: '2026-12-01T10:00:00' },
    'expires before it is published': {
      title: 'Title',
      body: 'Body',
      publish_at: '2026-12-02T10:00:00Z',
      expires_at: '2026-12-01T10:00:00Z',
    },
    'cannot publish itself': { title: 'Title', body: 'Body', is_published: true },
    'cannot ask for a push': { title: 'Title', body: 'Body', send_push: true },
    'title is not text': { title: 5, body: 'Body' },
  };

  for (const [name, announcement] of Object.entries(INVALID_ANNOUNCEMENTS)) {
    test(`an invalid announcement is refused: ${name}`, async () => {
      await invalid(
        T.call(ADMIN, 'admin_announcement_create', { p_announcement: announcement }),
      );
      assert.equal((await T.one(`SELECT count(*)::int AS n FROM announcements`)).n, 0);
    });
  }

  test('an update keeps the time window consistent', async () => {
    const created = await T.call(ADMIN, 'admin_announcement_create', {
      p_announcement: { title: 'Title', body: 'Body', publish_at: '2026-12-02T10:00:00Z' },
    });
    assert.equal(new Date(created.publish_at).toISOString(), '2026-12-02T10:00:00.000Z');
    await invalid(
      T.call(ADMIN, 'admin_announcement_update', {
        p_id: created.id,
        p_changes: { expires_at: '2026-12-01T10:00:00Z' },
      }),
      'The expiry time must be after the publish time.',
    );
    await invalid(
      T.call(ADMIN, 'admin_announcement_update', { p_id: created.id, p_changes: { title: '' } }),
    );
    await invalid(
      T.call(ADMIN, 'admin_announcement_update', {
        p_id: created.id,
        p_changes: { is_published: true },
      }),
    );
    // Clearing the publish time is allowed.
    const cleared = await T.call(ADMIN, 'admin_announcement_update', {
      p_id: created.id,
      p_changes: { publish_at: null, expires_at: '2026-12-01T10:00:00+05:30' },
    });
    assert.equal(cleared.publish_at, null);
    assert.equal(new Date(cleared.expires_at).toISOString(), '2026-12-01T04:30:00.000Z');
  });

  test('an unknown announcement is not found', async () => {
    const id = randomUUID();
    await refused(
      T.call(ADMIN, 'admin_announcement_publish', { p_id: id, p_confirm: true }),
      404,
      'not_found',
    );
    await refused(T.call(ADMIN, 'admin_announcement_unpublish', { p_id: id }), 404, 'not_found');
    await refused(T.call(ADMIN, 'admin_announcement_delete', { p_id: id }), 404, 'not_found');
  });

  test('the list is paged, newest first', async () => {
    for (const title of ['First', 'Second', 'Third']) {
      await T.call(ADMIN, 'admin_announcement_create', {
        p_announcement: { title, body: 'Body' },
      });
    }
    const page = await T.call(ADMIN, 'admin_announcements_list', { p_limit: 2, p_offset: 0 });
    assert.equal(page.total, 3);
    assert.deepEqual(
      page.items.map((item) => item.title),
      ['Third', 'Second'],
    );
    const rest = await T.call(ADMIN, 'admin_announcements_list', { p_limit: 2, p_offset: 2 });
    assert.deepEqual(
      rest.items.map((item) => item.title),
      ['First'],
    );
    for (const args of [{ p_limit: 0 }, { p_limit: 51 }, { p_offset: -1 }, { p_limit: null }]) {
      await invalid(T.call(ADMIN, 'admin_announcements_list', args));
    }
  });
});

// ---------------------------------------------------------------- events

describe('events', () => {
  test('the whole life of an event is audited', async () => {
    const created = await T.call(ADMIN, 'admin_event_create', {
      p_event: { title: 'Test event', description: 'Test', gregorian_date: MONDAY },
    });
    assert.equal(created.is_published, false);
    assert.equal(created.gregorian_date, MONDAY);

    // Switching from a Gregorian date to a recurring Hijri date.
    const switched = await T.call(ADMIN, 'admin_event_update', {
      p_id: created.id,
      p_changes: { gregorian_date: null, hijri_month: 9, hijri_day: 27 },
    });
    assert.equal(switched.hijri_month, 9);
    assert.equal(switched.gregorian_date, null);

    await invalid(
      T.call(ADMIN, 'admin_event_set_published', { p_id: created.id, p_published: true }),
      'Publishing must be confirmed.',
    );
    const published = await T.call(ADMIN, 'admin_event_set_published', {
      p_id: created.id,
      p_published: true,
      p_confirm: true,
    });
    assert.equal(published.is_published, true);
    assert.deepEqual(
      (await publicDays(MONDAY)).events.map((event) => event.title),
      ['Test event'],
    );

    // Taking an event down needs no confirmation.
    const unpublished = await T.call(ADMIN, 'admin_event_set_published', {
      p_id: created.id,
      p_published: false,
    });
    assert.equal(unpublished.is_published, false);
    assert.deepEqual((await publicDays(MONDAY)).events, []);

    await T.call(ADMIN, 'admin_event_delete', { p_id: created.id });
    assert.deepEqual((await T.call(ADMIN, 'admin_events_list')).items, []);
    await refused(T.call(ADMIN, 'admin_event_delete', { p_id: created.id }), 404, 'not_found');

    assert.deepEqual(
      (await audit('islamic_event')).map((entry) => entry.action),
      ['delete', 'unpublish', 'publish', 'update', 'create'],
    );
  });

  const INVALID_EVENTS = {
    'no date': { title: 'Event' },
    'both kinds of date': { title: 'Event', gregorian_date: MONDAY, hijri_month: 9, hijri_day: 27 },
    'month only': { title: 'Event', hijri_month: 9 },
    'month 13': { title: 'Event', hijri_month: 13, hijri_day: 1 },
    'day 31': { title: 'Event', hijri_month: 9, hijri_day: 31 },
    'no title': { title: '', gregorian_date: MONDAY },
    'bad category': { title: 'Event', gregorian_date: MONDAY, category: 'party' },
    'bad date': { title: 'Event', gregorian_date: '30-11-2026' },
    'cannot publish itself': { title: 'Event', gregorian_date: MONDAY, is_published: true },
  };

  for (const [name, event] of Object.entries(INVALID_EVENTS)) {
    test(`an invalid event is refused: ${name}`, async () => {
      await invalid(T.call(ADMIN, 'admin_event_create', { p_event: event }));
      assert.equal((await T.one(`SELECT count(*)::int AS n FROM islamic_events`)).n, 0);
    });
  }

  test('the category defaults to Islamic and can be changed', async () => {
    const created = await T.call(ADMIN, 'admin_event_create', {
      p_event: { title: 'Event', gregorian_date: MONDAY },
    });
    assert.equal(created.category, 'islamic');

    const changed = await T.call(ADMIN, 'admin_event_update', {
      p_id: created.id,
      p_changes: { category: 'masjid' },
    });
    assert.equal(changed.category, 'masjid');

    for (const category of [null, 'party']) {
      await invalid(
        T.call(ADMIN, 'admin_event_update', { p_id: created.id, p_changes: { category } }),
      );
    }

    const masjidEvent = await T.call(ADMIN, 'admin_event_create', {
      p_event: { title: 'Masjid event', gregorian_date: MONDAY, category: 'masjid' },
    });
    assert.equal(masjidEvent.category, 'masjid');
  });

  test('an update cannot leave both kinds of date', async () => {
    const created = await T.call(ADMIN, 'admin_event_create', {
      p_event: { title: 'Event', gregorian_date: MONDAY },
    });
    await invalid(
      T.call(ADMIN, 'admin_event_update', {
        p_id: created.id,
        p_changes: { hijri_month: 9, hijri_day: 27 },
      }),
    );
    await invalid(
      T.call(ADMIN, 'admin_event_update', {
        p_id: created.id,
        p_changes: { gregorian_date: null },
      }),
    );
  });

  test('an unknown event is not found', async () => {
    const id = randomUUID();
    await refused(
      T.call(ADMIN, 'admin_event_update', { p_id: id, p_changes: { title: 'x' } }),
      404,
      'not_found',
    );
    await refused(
      T.call(ADMIN, 'admin_event_set_published', { p_id: id, p_published: false }),
      404,
      'not_found',
    );
  });
});

// ---------------------------------------------------------------- settings

describe('Hijri date settings', () => {
  test('the adjustment and overrides are validated and audited', async () => {
    for (const days of [3, -3, null]) {
      await invalid(T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: days }));
    }

    let view = await T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: 1 });
    assert.equal(view.adjustment_days, 1);
    assert.match(view.today, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(view.overrides, []);
    const today = view.today;

    for (const override of [
      { hijri_year: 1448, hijri_month: 13, hijri_day: 1 },
      { hijri_year: 1448, hijri_month: 6, hijri_day: 31 },
      { hijri_year: 1200, hijri_month: 6, hijri_day: 1 },
      { hijri_year: 1448, hijri_month: 6 },
      { hijri_year: 1448, hijri_month: 6, hijri_day: 1.5 },
      { hijri_year: 1448, hijri_month: 6, hijri_day: 19, note: 'x' },
    ]) {
      await invalid(
        T.call(ADMIN, 'admin_hijri_save_override', {
          p_gregorian_date: today,
          p_override: override,
        }),
      );
    }

    view = await T.call(ADMIN, 'admin_hijri_save_override', {
      p_gregorian_date: today,
      p_override: { hijri_year: 1448, hijri_month: 6, hijri_day: 19, reason: ' Moon sighting ' },
    });
    assert.deepEqual(
      view.overrides.map((o) => [o.gregorian_date, o.hijri_year, o.hijri_month, o.hijri_day, o.reason]),
      [[today, 1448, 6, 19, 'Moon sighting']],
    );
    const worshippers = (await publicDays(today)).hijri;
    assert.equal(worshippers.adjustment_days, 1);
    assert.deepEqual(worshippers.overrides, [
      { gregorian_date: today, hijri_year: 1448, hijri_month: 6, hijri_day: 19 },
    ]);

    // Saving the same date again corrects it.
    await T.call(ADMIN, 'admin_hijri_save_override', {
      p_gregorian_date: today,
      p_override: { hijri_year: 1448, hijri_month: 6, hijri_day: 20 },
    });
    assert.equal((await T.call(ADMIN, 'admin_hijri')).overrides[0].hijri_day, 20);

    await T.call(ADMIN, 'admin_hijri_delete_override', { p_gregorian_date: today });
    await refused(
      T.call(ADMIN, 'admin_hijri_delete_override', { p_gregorian_date: today }),
      404,
      'not_found',
    );
    assert.deepEqual(
      (await audit('hijri_override')).map((entry) => entry.action),
      ['delete', 'update', 'create'],
    );
    assert.deepEqual(
      (await audit('hijri_settings')).map((entry) => entry.action),
      ['create'],
    );
  });
});

describe('masjid details', () => {
  const PROFILE = {
    name: 'Test Masjid Renamed',
    address: 'Test address, Mumbai',
    latitude: 19.076,
    longitude: 72.8777,
    phone: '+91 22 5550 0100',
    email: 'Office@Example.Test',
    youtube_url: 'https://www.youtube.com/@example',
  };

  test('an update is validated and audited', async () => {
    await T.call(ADMIN, 'admin_masjid_update', { p_masjid: PROFILE });
    const masjid = (await snapshot()).masjid;
    assert.equal(masjid.name, 'Test Masjid Renamed');
    assert.equal(masjid.email, 'office@example.test');
    assert.equal(masjid.latitude, 19.076);
    assert.equal(masjid.instagram_url, null);
    assert.equal(masjid.timezone, 'Asia/Kolkata');

    const entry = (await audit('masjid'))[0];
    assert.equal(entry.action, 'update');
    assert.equal(entry.before_data.name, 'Test Masjid');
    assert.equal(entry.after_data.name, 'Test Masjid Renamed');

    await T.call(ADMIN, 'admin_masjid_update', {
      p_masjid: { ...PROFILE, phone: '80000 00001 / 90000 00002' },
    });
    assert.equal((await snapshot()).masjid.phone, '80000 00001 / 90000 00002');
  });

  const INVALID_PROFILES = {
    'no name': { name: '' },
    'bad latitude': { latitude: 91, longitude: 72 },
    'half coordinates': { latitude: 19.07 },
    'latitude as text': { latitude: '19.07', longitude: 72 },
    'http address': { website_url: 'http://insecure.example.test' },
    'script address': { website_url: 'javascript:alert(1)' },
    'bad email': { email: 'not-an-email' },
    'bad phone': { phone: 'call me' },
    'the timezone cannot be changed': { timezone: 'America/New_York' },
    'the masjid cannot be switched off': { is_active: false },
    'the slug cannot be changed': { slug: 'other' },
  };

  for (const [name, changes] of Object.entries(INVALID_PROFILES)) {
    test(`an invalid update is refused: ${name}`, async () => {
      await invalid(
        T.call(ADMIN, 'admin_masjid_update', { p_masjid: { name: 'Test Masjid', ...changes } }),
      );
      assert.deepEqual(await audit(), []);
      assert.equal((await snapshot()).masjid.name, 'Test Masjid');
    });
  }
});

describe('app settings', () => {
  test('the update banner', async () => {
    await invalid(
      T.call(ADMIN, 'admin_app_settings_update', { p_settings: { is_update_banner_enabled: true } }),
      'Add a banner title before turning the update banner on.',
    );
    await invalid(
      T.call(ADMIN, 'admin_app_settings_update', { p_settings: { latest_app_version: 'v2' } }),
    );
    await invalid(
      T.call(ADMIN, 'admin_app_settings_update', {
        p_settings: { update_banner_url: 'http://example.test' },
      }),
    );
    await invalid(T.call(ADMIN, 'admin_app_settings_update', { p_settings: { masjid_id: 'x' } }));

    const settings = {
      minimum_supported_app_version: '1.0.0',
      latest_app_version: '1.1.0',
      update_banner_title: 'Update available',
      update_banner_body: 'Test body',
      update_banner_url: 'https://apps.apple.com/app/id0000000000',
      is_update_banner_enabled: true,
      developer_contact: 'dev@example.test',
    };
    await T.call(ADMIN, 'admin_app_settings_update', { p_settings: settings });
    const published = (await snapshot()).app_settings;
    assert.equal(published.latest_app_version, '1.1.0');
    assert.equal(published.minimum_supported_app_version, '1.0.0');
    assert.deepEqual(published.update_banner, {
      enabled: true,
      title: 'Update available',
      body: 'Test body',
      url: 'https://apps.apple.com/app/id0000000000',
    });

    await T.call(ADMIN, 'admin_app_settings_update', {
      p_settings: { ...settings, is_update_banner_enabled: false },
    });
    const entries = await audit('app_settings');
    assert.deepEqual(
      entries.map((entry) => entry.action),
      ['update', 'create'],
    );
    assert.equal(entries[0].before_data.is_update_banner_enabled, true);
    assert.equal(entries[0].after_data.is_update_banner_enabled, false);
  });
});

// ---------------------------------------------------------------- audit log

describe('the audit log', () => {
  test('is paged, newest first, and can be filtered', async () => {
    for (const days of [1, 2, 0]) {
      await T.call(ADMIN, 'admin_hijri_save_adjustment', { p_adjustment_days: days });
    }
    await T.call(ADMIN, 'admin_ramadan_save_settings', { p_is_enabled: true });

    const page = await T.call(OWNER, 'admin_audit_logs', {
      p_limit: 2,
      p_offset: 0,
      p_entity_type: 'hijri_settings',
    });
    assert.equal(page.total, 3);
    assert.equal(page.limit, 2);
    assert.deepEqual(
      page.items.map((item) => item.after_data.adjustment_days),
      [0, 2],
    );
    assert.deepEqual(page.items[0].before_data, { adjustment_days: 2 });

    const rest = await T.call(OWNER, 'admin_audit_logs', {
      p_limit: 2,
      p_offset: 2,
      p_entity_type: 'hijri_settings',
    });
    assert.deepEqual(
      rest.items.map((item) => item.after_data.adjustment_days),
      [1],
    );
    assert.equal((await T.call(OWNER, 'admin_audit_logs')).total, 4);

    for (const args of [{ p_limit: 0 }, { p_limit: 101 }, { p_offset: -1 }]) {
      await invalid(T.call(OWNER, 'admin_audit_logs', args));
    }
  });

  test('cannot be changed: there is no function for it and no direct access', async () => {
    const functions = await T.rows(`
      SELECT p.proname AS name FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~* '(update|delete from)\\s+change_audit_logs'`);
    assert.deepEqual(functions, []);
    await T.as('authenticated', OWNER, async () => {
      await assert.rejects(T.db.query(`SELECT * FROM change_audit_logs`), /permission denied/);
      await assert.rejects(T.db.query(`DELETE FROM change_audit_logs`), /permission denied/);
    });
  });
});
