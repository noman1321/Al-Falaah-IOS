/**
 * Shapes of published content as it arrives (snake_case). Some come straight
 * from the database's read functions (masjid, app settings, Ramadan,
 * announcements); the per-day shapes are put together from published rows by
 * `supabase/assemble.ts`. Screens never use these directly; `mappers.ts`
 * converts them to the app's own models.
 */

export interface MasjidDto {
  id: string;
  name: string;
  timezone: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  history_text: string | null;
  phone: string | null;
  email: string | null;
  website_url: string | null;
  youtube_url: string | null;
  instagram_url: string | null;
  updated_at: string;
}

export interface AppSettingsDto {
  minimum_supported_app_version: string | null;
  latest_app_version: string | null;
  update_banner: {
    enabled: boolean;
    title: string | null;
    body: string | null;
    url: string | null;
  };
  developer_contact: string | null;
}

export interface PublicConfigDto {
  masjid: MasjidDto;
  app_settings: AppSettingsDto;
  ramadan_enabled: boolean;
  content_version: string;
  server_time: string;
}

export interface PrayerTimingDto {
  prayer_name: string;
  azaan_time: string | null;
  jamaat_time: string | null;
  qaza_time: string | null;
}

export interface JumaSlotDto {
  slot_number: number;
  azaan_time: string | null;
  jamaat_time: string;
}

export interface PeriodDto {
  period_name: string;
  start_time: string;
  end_time: string | null;
  description: string | null;
}

export interface HijriDto {
  year: number;
  month: number;
  day: number;
  month_name: string;
  label: string;
  is_override: boolean;
}

export interface DayScheduleDto {
  date: string;
  is_friday: boolean;
  juma_replaces_dhuhr: boolean;
  prayers: PrayerTimingDto[];
  juma: JumaSlotDto[];
  juma_effective_date: string | null;
  periods: PeriodDto[];
  hijri: HijriDto | null;
  updated_at: string | null;
}

export interface ScheduleRangeDto {
  from: string;
  to: string;
  days: DayScheduleDto[];
  content_version: string;
}

export interface AnnouncementDto {
  id: string;
  title: string;
  body: string;
  category: string | null;
  published_at: string;
  expires_at: string | null;
}

export interface AnnouncementListDto {
  items: AnnouncementDto[];
  total: number;
  limit: number;
  offset: number;
}

export interface EventDto {
  id: string;
  title: string;
  /** `islamic` or `masjid`. Missing from a backend older than this field. */
  category?: string | null;
  description: string | null;
  recommended_acts: string | null;
  date: string;
  hijri_month: number | null;
  hijri_day: number | null;
}

export interface EventListDto {
  items: EventDto[];
}

export interface RamadanDayDto {
  ramadan_day: number;
  gregorian_date: string;
  sehri_end_time: string;
  iftar_time: string;
}

export interface RamadanDto {
  is_enabled: boolean;
  ramadan_year: number | null;
  days: RamadanDayDto[];
}

export interface CalendarDayDto {
  date: string;
  hijri: HijriDto | null;
  events: EventDto[];
}

export interface CalendarMonthDto {
  month: string;
  days: CalendarDayDto[];
}

export interface DeviceRegistrationDto {
  push_token: string | null;
  app_version: string | null;
  notification_permission_status: 'granted' | 'provisional' | 'denied' | 'undetermined';
  push_enabled: boolean;
}
