import { isFriday, parseLocalTime, type LocalDate, type LocalTime } from '@/domain/time/zoned';

import {
  PRAYER_LABELS,
  PRAYER_NAMES,
  type DaySchedule,
  type JumaSlot,
  type JumaSlotNumber,
  type PrayerName,
} from './types';

export interface PrayerRow {
  kind: 'prayer';
  key: PrayerName;
  prayer: PrayerName;
  label: string;
  azaanTime: LocalTime | null;
  jamaatTime: LocalTime | null;
  qazaTime: LocalTime | null;
}

export interface JumaRow {
  kind: 'juma';
  key: `juma-${JumaSlotNumber}`;
  slot: JumaSlotNumber;
  label: string;
  azaanTime: LocalTime | null;
  jamaatTime: LocalTime | null;
  qazaTime: null;
}

/** Shown on a Friday when the committee has not published a Juma timing. */
export interface JumaMissingRow {
  kind: 'juma-missing';
  key: 'juma-missing';
  label: string;
}

export type DayRow = PrayerRow | JumaRow | JumaMissingRow;

function getValidJumaSlots(juma: JumaSlot[]): JumaSlot[] {
  const bySlot = new Map<JumaSlotNumber, JumaSlot>();
  for (const slot of juma) {
    if ((slot.slot === 1 || slot.slot === 2) && parseLocalTime(slot.jamaatTime)) {
      bySlot.set(slot.slot, slot);
    }
  }
  return [...bySlot.values()].sort((a, b) => a.slot - b.slot);
}

function buildJumaRows(juma: JumaSlot[]): DayRow[] {
  const slots = getValidJumaSlots(juma);
  if (slots.length === 0) {
    return [{ kind: 'juma-missing', key: 'juma-missing', label: 'Juma' }];
  }
  const numbered = slots.length > 1;
  return slots.map((slot) => ({
    kind: 'juma',
    key: `juma-${slot.slot}`,
    slot: slot.slot,
    label: numbered ? `Juma ${slot.slot}` : 'Juma',
    azaanTime: slot.azaanTime,
    jamaatTime: slot.jamaatTime,
    qazaTime: null,
  }));
}

/**
 * The rows to display for one date, in order.
 *
 * Friday rule: Juma always replaces Dhuhr. A Friday never shows the Dhuhr
 * Azaan/Jama'at, even when a Dhuhr row was published for that date, and it
 * never falls back to Dhuhr when Juma is missing.
 */
export function buildDayRows(date: LocalDate, day: DaySchedule | null): DayRow[] {
  const friday = isFriday(date);
  const rows: DayRow[] = [];

  for (const prayer of PRAYER_NAMES) {
    if (prayer === 'dhuhr' && friday) {
      rows.push(...buildJumaRows(day?.juma ?? []));
      continue;
    }
    const timing = day?.prayers.find((entry) => entry.prayer === prayer);
    rows.push({
      kind: 'prayer',
      key: prayer,
      prayer,
      label: PRAYER_LABELS[prayer],
      azaanTime: timing?.azaanTime ?? null,
      jamaatTime: timing?.jamaatTime ?? null,
      qazaTime: timing?.qazaTime ?? null,
    });
  }

  return rows;
}

/** True when the date is a Friday with no usable published Juma timing. */
export function isJumaMissing(date: LocalDate, day: DaySchedule | null): boolean {
  return isFriday(date) && getValidJumaSlots(day?.juma ?? []).length === 0;
}

/** True when at least one row for the date has a published time. */
export function hasAnyPublishedTime(date: LocalDate, day: DaySchedule | null): boolean {
  return buildDayRows(date, day).some(
    (row) =>
      row.kind !== 'juma-missing' &&
      (row.azaanTime !== null || row.jamaatTime !== null || row.qazaTime !== null),
  );
}
