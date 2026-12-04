import type { LocalDate, LocalTime } from '@/domain/time/zoned';

export const PRAYER_NAMES = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
export type PrayerName = (typeof PRAYER_NAMES)[number];

export const PRAYER_LABELS: Record<PrayerName, string> = {
  fajr: 'Fajr',
  dhuhr: 'Dhuhr',
  asr: 'Asr',
  maghrib: 'Maghrib',
  isha: 'Isha',
};

export const PERIOD_NAMES = ['tahajjud', 'tulu', 'ishraq', 'zawaal', 'gurub'] as const;
export type PeriodName = (typeof PERIOD_NAMES)[number];

export const PERIOD_LABELS: Record<PeriodName, string> = {
  tahajjud: 'Tahajjud',
  tulu: 'Tulu',
  ishraq: 'Ishraq',
  zawaal: 'Zawaal',
  gurub: 'Gurub',
};

/** Committee-published timing for one prayer on one date. */
export interface PrayerTiming {
  prayer: PrayerName;
  azaanTime: LocalTime | null;
  jamaatTime: LocalTime | null;
  qazaTime: LocalTime | null;
}

export type JumaSlotNumber = 1 | 2;

export interface JumaSlot {
  slot: JumaSlotNumber;
  azaanTime: LocalTime | null;
  jamaatTime: LocalTime;
}

/** Committee-published prayer period for one date. */
export interface PrayerPeriod {
  period: PeriodName;
  startTime: LocalTime;
  endTime: LocalTime | null;
  description: string | null;
}

export interface HijriDate {
  year: number;
  month: number;
  day: number;
  monthName: string;
  /** Display label, for example `14 Jumada al-Thani 1448 AH`. */
  label: string;
  /** True when the committee set this date by hand. */
  isOverride: boolean;
}

/** Everything published for one masjid calendar date. */
export interface DaySchedule {
  date: LocalDate;
  prayers: PrayerTiming[];
  /** Juma entry in force for this date. Only used when the date is a Friday. */
  juma: JumaSlot[];
  /** The date from which the Juma entry above applies, when known. */
  jumaEffectiveDate?: LocalDate | null;
  periods: PrayerPeriod[];
  hijri: HijriDate | null;
}
