import type { DaySchedule } from '@/domain/prayer/types';

import {
  MAX_PENDING_REMINDERS,
  REMINDER_ID_PREFIX,
  RENEW_REMINDER_ID,
  describeCoverage,
  diffReminders,
  getNextAzaan,
  planReminders,
} from '../reminder-plan';

/** Test fixture only. These are not real masjid timings. */
function day(date: string, overrides: Partial<DaySchedule> = {}): DaySchedule {
  return {
    date,
    prayers: [
      { prayer: 'fajr', azaanTime: '05:30', jamaatTime: '06:00', qazaTime: '06:50' },
      { prayer: 'dhuhr', azaanTime: '13:00', jamaatTime: '13:30', qazaTime: null },
      { prayer: 'asr', azaanTime: '16:30', jamaatTime: '17:00', qazaTime: null },
      { prayer: 'maghrib', azaanTime: '18:05', jamaatTime: '18:08', qazaTime: null },
      { prayer: 'isha', azaanTime: '19:45', jamaatTime: '20:15', qazaTime: null },
    ],
    juma: [],
    periods: [],
    hijri: null,
    ...overrides,
  };
}

/** An instant given as Mumbai wall-clock time (UTC+05:30). */
function ist(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+05:30`);
}

const MONDAY = '2026-11-30';
const FRIDAY = '2026-12-04';

describe('planReminders', () => {
  it('plans nothing in Mute', () => {
    expect(planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'mute' })).toEqual([]);
  });

  it('plans reminders at the same moments for Notify Only and Azaan Audio', () => {
    const input = { days: [day(MONDAY)], now: ist(MONDAY, '00:00') };
    const notify = planReminders({ ...input, mode: 'notify_only' });
    const audio = planReminders({ ...input, mode: 'auto_play' });
    const moments = (plan: typeof notify) => plan.map((r) => [r.id, r.kind, r.fireAt.getTime(), r.title]);
    expect(moments(audio)).toEqual(moments(notify));
    expect(notify.length).toBeGreaterThan(0);
  });

  it('uses the default sound for every reminder in Notify Only', () => {
    const plan = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only' });
    expect(plan.every((reminder) => reminder.sound === 'default')).toBe(true);
  });

  it('uses the Azaan clip only for the reminder at Azaan time in Azaan Audio', () => {
    const plan = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'auto_play' });
    expect(plan.filter((reminder) => reminder.kind === 'azaan')).toHaveLength(5);
    for (const reminder of plan) {
      expect(reminder.sound).toBe(reminder.kind === 'azaan' ? 'azaan-clip' : 'default');
    }
    const fajr = plan.find((reminder) => reminder.id.endsWith('.fajr.azaan'));
    expect(fajr?.body).toBe("It is time for Fajr Azaan. Jama'at at 6:00 AM. Tap to hear the full Azaan.");
  });

  it('reschedules the Azaan-time reminders, and only those, when the mode changes', () => {
    const input = { days: [day(MONDAY)], now: ist(MONDAY, '00:00') };
    const notify = planReminders({ ...input, mode: 'notify_only' });
    const audio = planReminders({ ...input, mode: 'auto_play' });
    const pending = notify.map((reminder) => ({ id: reminder.id, signature: reminder.signature }));
    const changes = diffReminders(pending, audio);
    const azaanIds = audio.filter((reminder) => reminder.kind === 'azaan').map((reminder) => reminder.id);
    expect(changes.cancel).toEqual(azaanIds);
    expect(changes.schedule.map((reminder) => reminder.id)).toEqual(azaanIds);
  });

  it('reminds five minutes before the Azaan, at the Azaan and five minutes before the Jama\'at', () => {
    const plan = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only' });
    const fajr = plan.filter((reminder) => reminder.id.includes('.fajr.'));
    expect(fajr.map((reminder) => [reminder.kind, reminder.fireAt.toISOString()])).toEqual([
      ['azaan-soon', ist(MONDAY, '05:25').toISOString()],
      ['azaan', ist(MONDAY, '05:30').toISOString()],
      ['jamaat-soon', ist(MONDAY, '05:55').toISOString()],
    ]);
    expect(fajr[1]?.title).toBe('Fajr Azaan');
    expect(fajr[1]?.body).toBe("It is time for Fajr Azaan. Jama'at at 6:00 AM.");
    expect(fajr[1]?.data).toEqual({
      kind: 'azaan',
      screen: 'azaan',
      date: MONDAY,
      azaanAt: ist(MONDAY, '05:30').getTime(),
    });
    expect(fajr[2]?.title).toBe("Fajr Jama'at in 5 minutes");
  });

  it('skips the Jama\'at reminder when it would not come after the Azaan notification', () => {
    const plan = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only' });
    // Maghrib in the fixture: Azaan 18:05, Jama'at 18:08.
    expect(plan.filter((reminder) => reminder.id.includes('.maghrib.')).map((r) => r.kind)).toEqual([
      'azaan-soon',
      'azaan',
    ]);
  });

  it('uses the masjid timezone, not the timezone of the machine', () => {
    const plan = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only' });
    expect(plan[0]?.fireAt.toISOString()).toBe('2026-11-29T23:55:00.000Z');
  });

  it('never plans a reminder in the past', () => {
    const now = ist(MONDAY, '13:10');
    const plan = planReminders({ days: [day(MONDAY)], now, mode: 'notify_only' });
    expect(plan.every((reminder) => reminder.fireAt.getTime() > now.getTime())).toBe(true);
    expect(plan[0]?.id).toBe(`${REMINDER_ID_PREFIX}${MONDAY}.dhuhr.jamaat-soon`);
  });

  it('replaces Dhuhr with Juma on a Friday', () => {
    const friday = day(FRIDAY, {
      juma: [
        { slot: 1, azaanTime: '12:45', jamaatTime: '13:15' },
        { slot: 2, azaanTime: null, jamaatTime: '14:00' },
      ],
    });
    const plan = planReminders({ days: [friday], now: ist(FRIDAY, '00:00'), mode: 'notify_only' });
    expect(plan.some((reminder) => reminder.id.includes('.dhuhr.'))).toBe(false);
    expect(plan.filter((reminder) => reminder.id.includes('.juma-')).map((r) => [r.id, r.title])).toEqual([
      [`${REMINDER_ID_PREFIX}${FRIDAY}.juma-1.azaan-soon`, 'Juma 1 Azaan in 5 minutes'],
      [`${REMINDER_ID_PREFIX}${FRIDAY}.juma-1.azaan`, 'Juma 1 Azaan'],
      [`${REMINDER_ID_PREFIX}${FRIDAY}.juma-1.jamaat-soon`, "Juma 1 Jama'at in 5 minutes"],
      [`${REMINDER_ID_PREFIX}${FRIDAY}.juma-2.jamaat-soon`, "Juma 2 Jama'at in 5 minutes"],
    ]);
  });

  it('does not fall back to Dhuhr on a Friday with no published Juma', () => {
    const plan = planReminders({ days: [day(FRIDAY)], now: ist(FRIDAY, '00:00'), mode: 'notify_only' });
    expect(plan.some((reminder) => reminder.id.includes('.dhuhr.') || reminder.id.includes('.juma'))).toBe(false);
    expect(plan.some((reminder) => reminder.id.includes('.asr.'))).toBe(true);
  });

  it('plans nothing for timings the committee has not published', () => {
    const empty = day(MONDAY, {
      prayers: [{ prayer: 'fajr', azaanTime: null, jamaatTime: null, qazaTime: '06:50' }],
    });
    expect(planReminders({ days: [empty], now: ist(MONDAY, '00:00'), mode: 'notify_only' })).toEqual([]);
  });

  it('reminds before Tulu, Zawaal and Gurub but not Ishraq or Tahajjud', () => {
    const withPeriods = day(MONDAY, {
      prayers: [],
      periods: [
        { period: 'tahajjud', startTime: '03:00', endTime: '05:00', description: null },
        { period: 'tulu', startTime: '06:55', endTime: '07:15', description: null },
        { period: 'ishraq', startTime: '07:15', endTime: null, description: null },
        { period: 'zawaal', startTime: '12:20', endTime: null, description: null },
        { period: 'gurub', startTime: '17:50', endTime: '18:05', description: null },
      ],
    });
    const plan = planReminders({ days: [withPeriods], now: ist(MONDAY, '00:00'), mode: 'notify_only' });
    expect(plan.map((reminder) => [reminder.id, reminder.title, reminder.body])).toEqual([
      [`${REMINDER_ID_PREFIX}${MONDAY}.tulu.period-soon`, 'Tulu in 5 minutes', 'Tulu from 6:55 AM to 7:15 AM.'],
      [`${REMINDER_ID_PREFIX}${MONDAY}.zawaal.period-soon`, 'Zawaal in 5 minutes', 'Zawaal at 12:20 PM.'],
      [`${REMINDER_ID_PREFIX}${MONDAY}.gurub.period-soon`, 'Gurub in 5 minutes', 'Gurub from 5:50 PM to 6:05 PM.'],
    ]);
  });

  it('ignores a date that appears twice', () => {
    const once = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only' });
    const twice = planReminders({ days: [day(MONDAY), day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only' });
    expect(twice).toEqual(once);
  });

  it('keeps the soonest reminders and ends with a prompt to reopen the app when over the limit', () => {
    const days = Array.from({ length: 14 }, (_, index) => day(`2026-12-${String(index + 7).padStart(2, '0')}`));
    const plan = planReminders({ days, now: ist('2026-12-07', '00:00'), mode: 'notify_only' });
    expect(MAX_PENDING_REMINDERS).toBeLessThan(64);
    expect(plan).toHaveLength(MAX_PENDING_REMINDERS);
    const last = plan[plan.length - 1];
    const beforeLast = plan[plan.length - 2];
    expect(last?.id).toBe(RENEW_REMINDER_ID);
    expect(last?.kind).toBe('renew');
    expect(last?.fireAt.getTime()).toBe((beforeLast?.fireAt.getTime() ?? 0) + 60_000);
    expect(new Set(plan.map((reminder) => reminder.id)).size).toBe(plan.length);
    const times = plan.map((reminder) => reminder.fireAt.getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(plan[0]?.data.date).toBe('2026-12-07');
  });

  it('adds no reopen prompt when everything fits', () => {
    const plan = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only' });
    expect(plan.some((reminder) => reminder.kind === 'renew')).toBe(false);
  });

  it('respects a custom limit', () => {
    const plan = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only', limit: 3 });
    expect(plan.map((reminder) => reminder.kind)).toEqual(['azaan-soon', 'azaan', 'renew']);
    expect(planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only', limit: 0 })).toEqual([]);
  });
});

describe('diffReminders', () => {
  const planned = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only' });

  it('schedules everything when nothing is pending', () => {
    expect(diffReminders([], planned)).toEqual({ cancel: [], schedule: planned });
  });

  it('changes nothing when what is pending matches the plan', () => {
    const pending = planned.map((reminder) => ({ id: reminder.id, signature: reminder.signature }));
    expect(diffReminders(pending, planned)).toEqual({ cancel: [], schedule: [] });
  });

  it('reschedules a reminder whose published time changed', () => {
    const pending = planned.map((reminder) => ({ id: reminder.id, signature: reminder.signature }));
    const changedDay = day(MONDAY);
    changedDay.prayers[4] = { prayer: 'isha', azaanTime: '19:50', jamaatTime: '20:15', qazaTime: null };
    const next = planReminders({ days: [changedDay], now: ist(MONDAY, '00:00'), mode: 'notify_only' });
    const changes = diffReminders(pending, next);
    expect(changes.cancel).toEqual([
      `${REMINDER_ID_PREFIX}${MONDAY}.isha.azaan-soon`,
      `${REMINDER_ID_PREFIX}${MONDAY}.isha.azaan`,
    ]);
    expect(changes.schedule.map((reminder) => reminder.id)).toEqual(changes.cancel);
  });

  it('cancels reminders that are no longer planned, such as after choosing Mute', () => {
    const pending = planned.map((reminder) => ({ id: reminder.id, signature: reminder.signature }));
    const changes = diffReminders(pending, []);
    expect(changes.cancel).toEqual(planned.map((reminder) => reminder.id));
    expect(changes.schedule).toEqual([]);
  });

  it('never cancels a notification that is not one of this app\'s reminders', () => {
    const changes = diffReminders([{ id: 'something-else', signature: null }], []);
    expect(changes.cancel).toEqual([]);
  });

  it('reschedules a pending reminder that has no signature', () => {
    const first = planned[0];
    if (!first) {
      throw new Error('fixture produced no reminders');
    }
    const changes = diffReminders([{ id: first.id, signature: null }], [first]);
    expect(changes).toEqual({ cancel: [first.id], schedule: [first] });
  });
});

describe('describeCoverage', () => {
  it('reports the last timed reminder and ignores the reopen prompt', () => {
    const plan = planReminders({ days: [day(MONDAY)], now: ist(MONDAY, '00:00'), mode: 'notify_only', limit: 3 });
    expect(describeCoverage(plan)).toEqual({ count: 2, until: ist(MONDAY, '05:30') });
  });

  it('reports nothing for an empty plan', () => {
    expect(describeCoverage([])).toEqual({ count: 0, until: null });
  });
});

describe('getNextAzaan', () => {
  it('returns the next published Azaan strictly after now', () => {
    expect(getNextAzaan([day(MONDAY)], ist(MONDAY, '13:00'))).toEqual({
      date: MONDAY,
      label: 'Asr',
      time: '16:30',
      at: ist(MONDAY, '16:30'),
    });
  });

  it('uses Juma instead of Dhuhr on a Friday', () => {
    const friday = day(FRIDAY, { juma: [{ slot: 1, azaanTime: '12:45', jamaatTime: '13:15' }] });
    expect(getNextAzaan([friday], ist(FRIDAY, '10:00'))).toEqual({
      date: FRIDAY,
      label: 'Juma',
      time: '12:45',
      at: ist(FRIDAY, '12:45'),
    });
  });

  it('moves on to the next day after the last Azaan', () => {
    const next = getNextAzaan([day(MONDAY), day('2026-12-01')], ist(MONDAY, '22:00'));
    expect(next?.date).toBe('2026-12-01');
    expect(next?.label).toBe('Fajr');
  });

  it('returns null when nothing is published', () => {
    expect(getNextAzaan([], ist(MONDAY, '10:00'))).toBeNull();
  });
});
