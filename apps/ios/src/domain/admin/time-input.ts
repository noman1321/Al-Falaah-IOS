/**
 * Helpers for the admin time fields. Administrators type the hours and minutes
 * on the number pad and choose AM or PM; the field inserts the colon. The form
 * itself always holds the 24-hour `HH:mm` value that is sent to the backend.
 */

import { formatTime12h, parseLocalTime } from '@/domain/time/zoned';

/** Keeps at most four digits and inserts the colon: `0515` → `05:15`. */
export function formatTimeInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

export type ParsedTimeInput =
  | { kind: 'empty' }
  | { kind: 'valid'; time: string }
  | { kind: 'invalid' };

/** Reads a typed value. Accepts `5:15`, `05:15` and `0515`; returns `HH:mm`. */
export function parseTimeInput(text: string): ParsedTimeInput {
  const trimmed = text.trim();
  if (!trimmed) {
    return { kind: 'empty' };
  }
  const match = /^(\d{1,2}):?(\d{2})$/.exec(trimmed);
  if (!match) {
    return { kind: 'invalid' };
  }
  const time = `${(match[1] ?? '').padStart(2, '0')}:${match[2]}`;
  return parseLocalTime(time) ? { kind: 'valid', time } : { kind: 'invalid' };
}

/** A stored time (`HH:mm` or `HH:mm:ss`) as shown in a field: `HH:mm`, or empty. */
export function toTimeInput(time: string | null | undefined): string {
  return time && parseLocalTime(time) ? time.slice(0, 5) : '';
}

export type Meridiem = 'AM' | 'PM';

/** What a time field shows: the 12-hour text and the chosen half of the day. */
export interface TimeDraft {
  text: string;
  meridiem: Meridiem;
}

/**
 * Splits a form value into what the field shows: `17:59` → `05:59` PM.
 * A value that is not a complete time is shown as it is, with `fallback`.
 */
export function splitTimeInput(value: string, fallback: Meridiem = 'AM'): TimeDraft {
  const parsed = parseTimeInput(value);
  if (parsed.kind !== 'valid') {
    return { text: value, meridiem: fallback };
  }
  const hour = Number(parsed.time.slice(0, 2));
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return {
    text: `${String(hour12).padStart(2, '0')}${parsed.time.slice(2)}`,
    meridiem: hour < 12 ? 'AM' : 'PM',
  };
}

/**
 * The form value for what the field shows: `05:59` PM → `17:59`.
 * Hours 13 to 23 and 00 can only be a 24-hour time, so they are kept as typed
 * whatever AM/PM says. Text that is not a complete time is returned unchanged
 * so the form reports it instead of guessing.
 */
export function joinTimeInput(draft: TimeDraft): string {
  const parsed = parseTimeInput(draft.text);
  if (parsed.kind !== 'valid') {
    return draft.text.trim() ? draft.text : '';
  }
  const hour = Number(parsed.time.slice(0, 2));
  if (hour === 0 || hour > 12) {
    return parsed.time;
  }
  const hour24 = (hour % 12) + (draft.meridiem === 'PM' ? 12 : 0);
  return `${String(hour24).padStart(2, '0')}${parsed.time.slice(2)}`;
}

/** `05:15` → `5:15 AM`; empty text → empty; anything unreadable → null. */
export function previewTimeInput(text: string): string | null {
  const parsed = parseTimeInput(text);
  if (parsed.kind === 'empty') {
    return '';
  }
  return parsed.kind === 'valid' ? formatTime12h(parsed.time) : null;
}

/**
 * Reads an optional time field for a request body.
 * Returns `undefined` when the text is not a valid time, so the caller can
 * stop and show an error instead of sending a guess.
 */
export function readOptionalTime(text: string): string | null | undefined {
  const parsed = parseTimeInput(text);
  if (parsed.kind === 'empty') {
    return null;
  }
  return parsed.kind === 'valid' ? parsed.time : undefined;
}
