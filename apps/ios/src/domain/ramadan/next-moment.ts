import {
  MASJID_TIMEZONE,
  getLocalDate,
  zonedDateTimeToInstant,
  type LocalDate,
  type LocalTime,
} from '@/domain/time/zoned';

/** Committee-published Sehri and Iftar times for one day of Ramadan. */
export interface RamadanDay {
  /** 1 to 30. */
  ramadanDay: number;
  date: LocalDate;
  sehriEndTime: LocalTime;
  iftarTime: LocalTime;
}

export interface RamadanMoment {
  kind: 'sehri' | 'iftar';
  label: string;
  day: RamadanDay;
  time: LocalTime;
  at: Date;
}

/** The next Sehri end or Iftar strictly after `now`, or null when none is published. */
export function getNextRamadanMoment(
  days: readonly RamadanDay[],
  now: Date,
  timeZone: string = MASJID_TIMEZONE,
): RamadanMoment | null {
  const nowMs = now.getTime();
  const moments: RamadanMoment[] = [];

  for (const day of days) {
    const sehriAt = zonedDateTimeToInstant(day.date, day.sehriEndTime, timeZone);
    if (sehriAt) {
      moments.push({ kind: 'sehri', label: 'Sehri ends', day, time: day.sehriEndTime, at: sehriAt });
    }
    const iftarAt = zonedDateTimeToInstant(day.date, day.iftarTime, timeZone);
    if (iftarAt) {
      moments.push({ kind: 'iftar', label: 'Iftar', day, time: day.iftarTime, at: iftarAt });
    }
  }

  return (
    moments
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .find((moment) => moment.at.getTime() > nowMs) ?? null
  );
}

/** The published Ramadan entry for the masjid's current date, if any. */
export function getRamadanDayForToday(
  days: readonly RamadanDay[],
  now: Date,
  timeZone: string = MASJID_TIMEZONE,
): RamadanDay | null {
  const today = getLocalDate(now, timeZone);
  return days.find((day) => day.date === today) ?? null;
}
