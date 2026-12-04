/**
 * What the admin functions in the masjid's database take and return, exactly
 * as sent (snake_case). They mirror `database/migrations/0006_admin.sql`,
 * which refuses any field that is not listed here.
 *
 * Dates are `YYYY-MM-DD`. Times are sent as `HH:mm` and returned as
 * `HH:mm:ss`, always masjid wall-clock values with no timezone.
 */

import type { PeriodName, PrayerName } from '@/domain/prayer/types';

import type { HijriDto } from '../api/dto';

export type AdminRole = 'owner' | 'admin' | 'editor';

export type AdminCapability =
  | 'content.edit'
  | 'content.publish'
  | 'settings.manage'
  | 'audit.read'
  | 'users.manage';

export interface AdminMeDto {
  auth_user_id: string;
  email: string;
  role: AdminRole;
  masjid_id: string;
  masjid_name: string;
  capabilities: string[];
}

export interface PublishResultDto {
  changed: boolean;
  published_dates: string[];
  push_requested: boolean;
}

export interface RangeSaveResultDto {
  saved_dates: string[];
}

// ---------------------------------------------------------------- prayers

export interface PrayerTimingInput {
  prayer_name: PrayerName;
  azaan_time: string | null;
  jamaat_time: string | null;
  qaza_time: string | null;
}

export interface AdminPrayerTimingDto extends PrayerTimingInput {
  updated_at: string;
  published_at: string | null;
}

export interface AdminScheduleDayDto {
  date: string;
  is_friday: boolean;
  draft: AdminPrayerTimingDto[];
  published: AdminPrayerTimingDto[];
  has_unpublished_changes: boolean;
  last_published_at: string | null;
  warnings: string[];
}

// ---------------------------------------------------------------- juma

export interface JumaSlotInput {
  slot_number: 1 | 2;
  azaan_time: string | null;
  jamaat_time: string;
}

export interface AdminJumaSlotDto {
  slot_number: number;
  azaan_time: string | null;
  jamaat_time: string;
  updated_at: string;
  published_at: string | null;
}

export interface AdminJumaEntryDto {
  effective_date: string;
  draft: AdminJumaSlotDto[];
  published: AdminJumaSlotDto[];
  has_unpublished_changes: boolean;
}

export interface AdminJumaListDto {
  items: AdminJumaEntryDto[];
  in_force_effective_date: string | null;
}

// ---------------------------------------------------------------- periods

export interface PeriodInput {
  period_name: PeriodName;
  start_time: string;
  end_time: string | null;
  description: string | null;
}

export interface AdminPeriodDto extends PeriodInput {
  updated_at: string;
  published_at: string | null;
}

export interface AdminPeriodsDayDto {
  date: string;
  draft: AdminPeriodDto[];
  published: AdminPeriodDto[];
  has_unpublished_changes: boolean;
}

// ---------------------------------------------------------------- hijri

export interface HijriOverrideInput {
  hijri_year: number;
  hijri_month: number;
  hijri_day: number;
  reason: string | null;
}

export interface HijriOverrideDto extends HijriOverrideInput {
  gregorian_date: string;
  updated_at: string;
}

export interface AdminHijriDto {
  adjustment_days: number;
  /** Today's date at the masjid. */
  today: string;
  /** Worked out in the app from the adjustment and the overrides. */
  today_hijri: HijriDto | null;
  overrides: HijriOverrideDto[];
}

// ---------------------------------------------------------------- events

export interface EventInput {
  title: string;
  category: 'islamic' | 'masjid';
  description: string | null;
  recommended_acts: string | null;
  gregorian_date: string | null;
  hijri_month: number | null;
  hijri_day: number | null;
}

export interface AdminEventDto extends EventInput {
  id: string;
  is_published: boolean;
  updated_at: string;
}

export interface AdminEventListDto {
  items: AdminEventDto[];
}

// ---------------------------------------------------------------- announcements

export interface AnnouncementInput {
  title: string;
  body: string;
  category: string | null;
  /** ISO 8601 with offset, or null. */
  publish_at: string | null;
  expires_at: string | null;
}

export interface AdminAnnouncementDto extends AnnouncementInput {
  id: string;
  is_published: boolean;
  send_push: boolean;
  push_sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminAnnouncementListDto {
  items: AdminAnnouncementDto[];
  total: number;
  limit: number;
  offset: number;
}

export interface AnnouncementPublishDto {
  announcement: AdminAnnouncementDto;
  changed: boolean;
  push_requested: boolean;
}

// ---------------------------------------------------------------- ramadan

export interface RamadanDayInput {
  ramadan_day: number;
  gregorian_date: string;
  sehri_end_time: string;
  iftar_time: string;
}

export interface AdminRamadanDayDto extends RamadanDayInput {
  updated_at: string;
  published_at: string | null;
}

export interface AdminRamadanDto {
  is_enabled: boolean;
  ramadan_year: number | null;
  draft: AdminRamadanDayDto[];
  published: AdminRamadanDayDto[];
  has_unpublished_changes: boolean;
}

// ---------------------------------------------------------------- masjid and app

export interface MasjidUpdateInput {
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  history_text: string | null;
  phone: string | null;
  email: string | null;
  website_url: string | null;
  youtube_url: string | null;
  instagram_url: string | null;
}

export interface AppSettingsUpdateInput {
  minimum_supported_app_version: string | null;
  latest_app_version: string | null;
  update_banner_title: string | null;
  update_banner_body: string | null;
  update_banner_url: string | null;
  is_update_banner_enabled: boolean;
  developer_contact: string | null;
}

// ---------------------------------------------------------------- users

export interface AdminUserDto {
  id: string;
  auth_user_id: string;
  email: string;
  role: AdminRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminUserListDto {
  items: AdminUserDto[];
}

// ---------------------------------------------------------------- audit

export interface AuditLogDto {
  id: string;
  actor_auth_user_id: string;
  actor_email: string | null;
  actor_role: string;
  entity_type: string;
  entity_id: string;
  action: string;
  before_data: unknown;
  after_data: unknown;
  request_id: string | null;
  created_at: string;
}

export interface AuditLogListDto {
  items: AuditLogDto[];
  total: number;
  limit: number;
  offset: number;
}
