import type { EventCategory } from '@/domain/calendar/day-marks';
import type { DaySchedule, HijriDate } from '@/domain/prayer/types';
import type { RamadanDay } from '@/domain/ramadan/next-moment';
import type { LocalDate } from '@/domain/time/zoned';

export interface MasjidProfile {
  id: string;
  name: string;
  timezone: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  historyText: string | null;
  phone: string | null;
  email: string | null;
  websiteUrl: string | null;
  youtubeUrl: string | null;
  instagramUrl: string | null;
  logoUrl: string | null;
}

export interface UpdateBanner {
  enabled: boolean;
  title: string | null;
  body: string | null;
  url: string | null;
}

export interface AppSettings {
  minimumSupportedAppVersion: string | null;
  latestAppVersion: string | null;
  updateBanner: UpdateBanner;
  developerContact: string | null;
}

export interface PublicConfig {
  masjid: MasjidProfile;
  appSettings: AppSettings;
  ramadanEnabled: boolean;
  /** Changes whenever anything worshippers can see changes. */
  contentVersion: string | null;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  category: string | null;
  /** ISO 8601 timestamp. */
  publishAt: string;
  expiresAt: string | null;
}

export interface IslamicEvent {
  id: string;
  title: string;
  category: EventCategory;
  description: string | null;
  recommendedActs: string | null;
  /** The Gregorian date this event falls on. */
  date: LocalDate;
}

export interface RamadanInfo {
  isEnabled: boolean;
  ramadanYear: number | null;
  days: RamadanDay[];
}

/** One day of the Hijri/Gregorian month view. */
export interface CalendarDay {
  date: LocalDate;
  hijri: HijriDate | null;
  events: IslamicEvent[];
}

export interface CalendarMonth {
  /** `YYYY-MM`. */
  month: string;
  days: CalendarDay[];
}

/** Everything the public screens need, fetched together. */
export interface ContentSnapshot {
  config: PublicConfig;
  /** Published schedules from today onward. */
  days: DaySchedule[];
  announcements: Announcement[];
  events: IslamicEvent[];
  ramadan: RamadanInfo;
  /** ISO 8601 timestamp of when this content was last downloaded or confirmed unchanged. */
  fetchedAt: string;
}

/** Where the content on screen came from. */
export type ContentOrigin = 'network' | 'cache' | 'sample';
