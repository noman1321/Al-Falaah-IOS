/**
 * Works out which local reminders should be pending on the iPhone.
 *
 * Reminders come only from committee-published timings. The single alert mode
 * controls all of them: Mute plans nothing; Notify Only and Azaan Audio plan
 * reminders at the same moments. In Azaan Audio the reminder at Azaan time
 * asks for the opening of the Azaan as its sound instead of the iPhone's
 * default sound. The full recording is handled separately, while the app is
 * open.
 */

import { buildDayRows } from '@/domain/prayer/day-rows';
import { PERIOD_LABELS, type DaySchedule, type PeriodName } from '@/domain/prayer/types';
import {
  MASJID_TIMEZONE,
  formatTime12h,
  zonedDateTimeToInstant,
  type LocalDate,
  type LocalTime,
} from '@/domain/time/zoned';

/** Every identifier this app schedules starts with this, so nothing else is ever cancelled. */
export const REMINDER_ID_PREFIX = 'alfalaah.reminder.';

/** Reminders are sent this long before the Azaan, the Jama'at and a forbidden period. */
export const REMINDER_LEAD_MINUTES = 5;

/**
 * iOS keeps at most 64 pending local notifications per app and silently drops
 * the rest. Staying under it leaves room and keeps the soonest reminders.
 */
export const MAX_PENDING_REMINDERS = 60;

/** The periods the BRD names as forbidden prayer periods. Ishraq and Tahajjud get no reminder. */
export const REMINDED_PERIODS: readonly PeriodName[] = ['tulu', 'zawaal', 'gurub'];

/** `renew` asks the user to open the app so later reminders can be scheduled. */
export type ReminderKind = 'azaan-soon' | 'azaan' | 'jamaat-soon' | 'period-soon' | 'renew';

export const RENEW_REMINDER_ID = `${REMINDER_ID_PREFIX}renew`;

/**
 * `azaan-clip` is the first seconds of the Azaan recording. iOS limits a
 * notification sound to 30 seconds, so it can never be the full Azaan.
 */
export type ReminderSound = 'default' | 'azaan-clip';

export interface PlannedReminder {
  /** Stable for a given date, prayer and kind, so re-planning does not duplicate. */
  id: string;
  kind: ReminderKind;
  fireAt: Date;
  title: string;
  body: string;
  sound: ReminderSound;
  /** Changes whenever the time, wording or sound changes, so the reminder is rescheduled. */
  signature: string;
  data: {
    kind: ReminderKind;
    screen: 'namaz' | 'azaan';
    date: LocalDate;
    /** The Azaan instant in epoch milliseconds, for `azaan` reminders. */
    azaanAt?: number;
  };
}

export type ReminderMode = 'notify_only' | 'auto_play' | 'mute';

export interface ReminderPlanInput {
  days: readonly DaySchedule[];
  now: Date;
  mode: ReminderMode;
  timeZone?: string;
  limit?: number;
}

function makeReminder(
  date: LocalDate,
  key: string,
  kind: ReminderKind,
  fireAt: Date,
  title: string,
  body: string,
  extra: Partial<PlannedReminder['data']> = {},
  sound: ReminderSound = 'default',
): PlannedReminder {
  const signature = `${fireAt.getTime()}|${title}|${body}`;
  return {
    id: `${REMINDER_ID_PREFIX}${date}.${key}.${kind}`,
    kind,
    fireAt,
    title,
    body,
    sound,
    // The default sound adds nothing, so reminders scheduled before sounds existed still match.
    signature: sound === 'default' ? signature : `${signature}|${sound}`,
    data: { kind, screen: kind === 'azaan' ? 'azaan' : 'namaz', date, ...extra },
  };
}

function minutesBefore(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() - minutes * 60_000);
}

/**
 * The reminders that should be pending right now: the soonest ones first, up
 * to `limit`. On Fridays the rows come from `buildDayRows`, so Juma reminders
 * replace Dhuhr reminders.
 */
export function planReminders({
  days,
  now,
  mode,
  timeZone = MASJID_TIMEZONE,
  limit = MAX_PENDING_REMINDERS,
}: ReminderPlanInput): PlannedReminder[] {
  if (mode === 'mute') {
    return [];
  }

  const reminders: PlannedReminder[] = [];
  const seenDates = new Set<LocalDate>();

  for (const day of days) {
    if (seenDates.has(day.date)) {
      continue;
    }
    seenDates.add(day.date);

    for (const row of buildDayRows(day.date, day)) {
      if (row.kind === 'juma-missing') {
        continue;
      }
      const azaanAt = row.azaanTime ? zonedDateTimeToInstant(day.date, row.azaanTime, timeZone) : null;
      const jamaatAt = row.jamaatTime ? zonedDateTimeToInstant(day.date, row.jamaatTime, timeZone) : null;
      const azaanText = formatTime12h(row.azaanTime);
      const jamaatText = formatTime12h(row.jamaatTime);

      if (azaanAt && azaanText) {
        const atAzaan = jamaatAt && jamaatText
          ? `It is time for ${row.label} Azaan. Jama'at at ${jamaatText}.`
          : `It is time for ${row.label} Azaan.`;
        reminders.push(
          makeReminder(
            day.date,
            row.key,
            'azaan-soon',
            minutesBefore(azaanAt, REMINDER_LEAD_MINUTES),
            `${row.label} Azaan in ${REMINDER_LEAD_MINUTES} minutes`,
            `Azaan at ${azaanText}.`,
          ),
          makeReminder(
            day.date,
            row.key,
            'azaan',
            azaanAt,
            `${row.label} Azaan`,
            // The sound is only the opening of the Azaan, so say how to hear all of it.
            mode === 'auto_play' ? `${atAzaan} Tap to hear the full Azaan.` : atAzaan,
            { azaanAt: azaanAt.getTime() },
            mode === 'auto_play' ? 'azaan-clip' : 'default',
          ),
        );
      }

      if (jamaatAt && jamaatText) {
        const fireAt = minutesBefore(jamaatAt, REMINDER_LEAD_MINUTES);
        // The Azaan notification already gives the Jama'at time; a second alert
        // at the same moment or earlier would only be noise.
        const coveredByAzaan = azaanAt !== null && fireAt.getTime() <= azaanAt.getTime();
        if (!coveredByAzaan) {
          reminders.push(
            makeReminder(
              day.date,
              row.key,
              'jamaat-soon',
              fireAt,
              `${row.label} Jama'at in ${REMINDER_LEAD_MINUTES} minutes`,
              `Jama'at at ${jamaatText}.`,
            ),
          );
        }
      }
    }

    for (const period of day.periods) {
      if (!REMINDED_PERIODS.includes(period.period)) {
        continue;
      }
      const startAt = zonedDateTimeToInstant(day.date, period.startTime, timeZone);
      const startText = formatTime12h(period.startTime);
      if (!startAt || !startText) {
        continue;
      }
      const endText = formatTime12h(period.endTime);
      reminders.push(
        makeReminder(
          day.date,
          period.period,
          'period-soon',
          minutesBefore(startAt, REMINDER_LEAD_MINUTES),
          `${PERIOD_LABELS[period.period]} in ${REMINDER_LEAD_MINUTES} minutes`,
          endText ? `${PERIOD_LABELS[period.period]} from ${startText} to ${endText}.` : `${PERIOD_LABELS[period.period]} at ${startText}.`,
        ),
      );
    }
  }

  const nowMs = now.getTime();
  const upcoming = reminders
    .filter((reminder) => reminder.fireAt.getTime() > nowMs)
    .sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime() || a.id.localeCompare(b.id));

  const max = Math.max(0, Math.floor(limit));
  if (upcoming.length <= max) {
    return upcoming;
  }
  if (max < 2) {
    return upcoming.slice(0, max);
  }

  // More reminders are published than iOS will hold. The last slot tells the
  // user to open the app, which is the only moment the next ones can be set.
  const kept = upcoming.slice(0, max - 1);
  const last = kept[kept.length - 1];
  if (!last) {
    return kept;
  }
  const fireAt = new Date(last.fireAt.getTime() + 60_000);
  const title = 'Open Al-Falaah to keep reminders going';
  const body = 'This iPhone can only hold a few days of reminders. Open the app to set the next ones.';
  kept.push({
    id: RENEW_REMINDER_ID,
    kind: 'renew',
    fireAt,
    title,
    body,
    sound: 'default',
    signature: `${fireAt.getTime()}|${title}|${body}`,
    data: { kind: 'renew', screen: 'namaz', date: last.data.date },
  });
  return kept;
}

export interface PendingReminder {
  id: string;
  signature: string | null;
}

export interface ReminderChanges {
  /** Pending reminders that are no longer wanted, or whose time or wording changed. */
  cancel: string[];
  /** Reminders that are wanted and not pending in the right form. */
  schedule: PlannedReminder[];
}

/**
 * Compares what is pending with what is planned. Only identifiers with this
 * app's reminder prefix are ever cancelled.
 */
export function diffReminders(pending: readonly PendingReminder[], planned: readonly PlannedReminder[]): ReminderChanges {
  const wanted = new Map(planned.map((reminder) => [reminder.id, reminder]));
  const upToDate = new Set<string>();
  const cancel: string[] = [];

  for (const item of pending) {
    if (!item.id.startsWith(REMINDER_ID_PREFIX)) {
      continue;
    }
    const match = wanted.get(item.id);
    if (match && match.signature === item.signature && !upToDate.has(item.id)) {
      upToDate.add(item.id);
    } else {
      cancel.push(item.id);
    }
  }

  return { cancel, schedule: planned.filter((reminder) => !upToDate.has(reminder.id)) };
}

export interface ReminderCoverage {
  count: number;
  /** The moment of the last planned reminder, or null when there are none. */
  until: Date | null;
}

export function describeCoverage(planned: readonly PlannedReminder[]): ReminderCoverage {
  const timed = planned.filter((reminder) => reminder.kind !== 'renew');
  const last = timed[timed.length - 1];
  return { count: timed.length, until: last ? last.fireAt : null };
}

export interface NextAzaan {
  date: LocalDate;
  label: string;
  time: LocalTime;
  at: Date;
}

/** The next published Azaan strictly after `now` (Juma replaces Dhuhr on Fridays). */
export function getNextAzaan(
  days: readonly DaySchedule[],
  now: Date,
  timeZone: string = MASJID_TIMEZONE,
): NextAzaan | null {
  const nowMs = now.getTime();
  let best: NextAzaan | null = null;
  const seenDates = new Set<LocalDate>();
  for (const day of days) {
    if (seenDates.has(day.date)) {
      continue;
    }
    seenDates.add(day.date);
    for (const row of buildDayRows(day.date, day)) {
      if (row.kind === 'juma-missing' || !row.azaanTime) {
        continue;
      }
      const at = zonedDateTimeToInstant(day.date, row.azaanTime, timeZone);
      if (at && at.getTime() > nowMs && (!best || at.getTime() < best.at.getTime())) {
        best = { date: day.date, label: row.label, time: row.azaanTime, at };
      }
    }
  }
  return best;
}
