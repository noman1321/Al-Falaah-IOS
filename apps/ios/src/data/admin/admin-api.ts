/**
 * Typed client for the admin functions in the masjid's Supabase database
 * (`database/migrations/0006_admin.sql`). Every call carries the
 * administrator's own sign-in token. The database looks up that person's role
 * on each call and refuses what the role does not allow, so nothing here
 * decides what an admin may do.
 */

import { resolveHijriDate } from '@/domain/hijri/umm-al-qura';

import type { FetchLike } from '../api/http';
import { supabaseRpc, type SupabaseProject } from '../supabase/rest';
import type {
  AdminAnnouncementDto,
  AdminAnnouncementListDto,
  AdminEventDto,
  AdminEventListDto,
  AdminHijriDto,
  AdminJumaEntryDto,
  AdminJumaListDto,
  AdminMeDto,
  AdminPeriodsDayDto,
  AdminRamadanDto,
  AdminRole,
  AdminScheduleDayDto,
  AdminUserDto,
  AdminUserListDto,
  AnnouncementInput,
  AnnouncementPublishDto,
  AppSettingsUpdateInput,
  AuditLogListDto,
  EventInput,
  HijriOverrideDto,
  HijriOverrideInput,
  JumaSlotInput,
  MasjidUpdateInput,
  PeriodInput,
  PrayerTimingInput,
  PublishResultDto,
  RamadanDayInput,
  RangeSaveResultDto,
} from './admin-dto';

export interface AdminApi {
  getMe(): Promise<AdminMeDto>;

  getScheduleDay(day: string): Promise<AdminScheduleDayDto>;
  saveScheduleDay(day: string, prayers: PrayerTimingInput[]): Promise<AdminScheduleDayDto>;
  saveScheduleRange(from: string, to: string, prayers: PrayerTimingInput[]): Promise<RangeSaveResultDto>;
  publishScheduleDay(day: string, notifyWorshippers: boolean): Promise<PublishResultDto>;
  publishScheduleRange(from: string, to: string, notifyWorshippers: boolean): Promise<PublishResultDto>;

  listJuma(): Promise<AdminJumaListDto>;
  saveJuma(effectiveDate: string, slots: JumaSlotInput[]): Promise<AdminJumaEntryDto>;
  publishJuma(effectiveDate: string, notifyWorshippers: boolean): Promise<PublishResultDto>;
  deleteJuma(effectiveDate: string): Promise<void>;

  getPeriodsDay(day: string): Promise<AdminPeriodsDayDto>;
  savePeriodsDay(day: string, periods: PeriodInput[]): Promise<AdminPeriodsDayDto>;
  savePeriodsRange(from: string, to: string, periods: PeriodInput[]): Promise<RangeSaveResultDto>;
  publishPeriodsDay(day: string): Promise<PublishResultDto>;
  publishPeriodsRange(from: string, to: string): Promise<PublishResultDto>;
  deletePeriodsDay(day: string): Promise<void>;

  getHijri(): Promise<AdminHijriDto>;
  saveHijriAdjustment(adjustmentDays: number): Promise<AdminHijriDto>;
  saveHijriOverride(gregorianDate: string, override: HijriOverrideInput): Promise<AdminHijriDto>;
  deleteHijriOverride(gregorianDate: string): Promise<void>;

  listEvents(): Promise<AdminEventListDto>;
  createEvent(event: EventInput): Promise<AdminEventDto>;
  updateEvent(id: string, event: Partial<EventInput>): Promise<AdminEventDto>;
  publishEvent(id: string): Promise<AdminEventDto>;
  unpublishEvent(id: string): Promise<AdminEventDto>;
  deleteEvent(id: string): Promise<void>;

  listAnnouncements(limit: number, offset: number): Promise<AdminAnnouncementListDto>;
  createAnnouncement(announcement: AnnouncementInput): Promise<AdminAnnouncementDto>;
  updateAnnouncement(id: string, announcement: Partial<AnnouncementInput>): Promise<AdminAnnouncementDto>;
  publishAnnouncement(id: string, sendPush: boolean): Promise<AnnouncementPublishDto>;
  unpublishAnnouncement(id: string): Promise<AdminAnnouncementDto>;
  deleteAnnouncement(id: string): Promise<void>;

  getRamadan(): Promise<AdminRamadanDto>;
  saveRamadanSettings(isEnabled: boolean, ramadanYear: number | null): Promise<AdminRamadanDto>;
  saveRamadanSchedule(days: RamadanDayInput[]): Promise<AdminRamadanDto>;
  publishRamadanSchedule(): Promise<PublishResultDto>;

  updateMasjid(masjid: MasjidUpdateInput): Promise<void>;
  updateAppSettings(settings: AppSettingsUpdateInput): Promise<void>;

  listUsers(): Promise<AdminUserListDto>;
  createUser(email: string, password: string, role: AdminRole): Promise<AdminUserDto>;
  updateUser(id: string, change: { role?: AdminRole; is_active?: boolean }): Promise<AdminUserDto>;

  listAuditLogs(limit: number, offset: number): Promise<AuditLogListDto>;
}

/** What the database sends for the Hijri settings. The app works out today's Islamic date. */
interface HijriSettingsDoc {
  adjustment_days: number;
  today: string;
  overrides: HijriOverrideDto[];
}

function toAdminHijri(doc: HijriSettingsDoc): AdminHijriDto {
  const overrides = Array.isArray(doc.overrides) ? doc.overrides : [];
  const todayOverride = overrides.find((item) => item.gregorian_date === doc.today);
  const hijri = resolveHijriDate(
    doc.today,
    doc.adjustment_days,
    todayOverride
      ? { year: todayOverride.hijri_year, month: todayOverride.hijri_month, day: todayOverride.hijri_day }
      : null,
  );
  return {
    adjustment_days: doc.adjustment_days,
    today: doc.today,
    overrides,
    today_hijri: hijri
      ? {
          year: hijri.year,
          month: hijri.month,
          day: hijri.day,
          month_name: hijri.monthName,
          label: hijri.label,
          is_override: hijri.isOverride,
        }
      : null,
  };
}

export function createAdminApi(
  project: SupabaseProject,
  getAccessToken: () => Promise<string>,
  fetchImpl?: FetchLike,
): AdminApi {
  async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    // A fresh token for every call: the session manager renews it when needed,
    // and no request is sent if the admin is no longer signed in.
    const accessToken = await getAccessToken();
    return supabaseRpc<T>(project, fn, args, { accessToken, fetchImpl });
  }

  /** Publishing always sends this explicit confirmation; the database requires it. */
  const CONFIRM = { p_confirm: true } as const;

  return {
    getMe: () => call('admin_me'),

    getScheduleDay: (day) => call('admin_schedule_day', { p_day: day }),
    saveScheduleDay: (day, prayers) => call('admin_schedule_save', { p_day: day, p_prayers: prayers }),
    saveScheduleRange: (from, to, prayers) =>
      call('admin_schedule_save_range', { p_from: from, p_to: to, p_prayers: prayers }),
    publishScheduleDay: (day, notifyWorshippers) =>
      call('admin_schedule_publish', { p_day: day, ...CONFIRM, p_notify: notifyWorshippers }),
    publishScheduleRange: (from, to, notifyWorshippers) =>
      call('admin_schedule_publish_range', {
        p_from: from,
        p_to: to,
        ...CONFIRM,
        p_notify: notifyWorshippers,
      }),

    listJuma: () => call('admin_juma_list'),
    saveJuma: (effectiveDate, slots) =>
      call('admin_juma_save', { p_effective_date: effectiveDate, p_slots: slots }),
    publishJuma: (effectiveDate, notifyWorshippers) =>
      call('admin_juma_publish', {
        p_effective_date: effectiveDate,
        ...CONFIRM,
        p_notify: notifyWorshippers,
      }),
    deleteJuma: async (effectiveDate) => {
      await call('admin_juma_delete', { p_effective_date: effectiveDate });
    },

    getPeriodsDay: (day) => call('admin_periods_day', { p_day: day }),
    savePeriodsDay: (day, periods) => call('admin_periods_save', { p_day: day, p_periods: periods }),
    savePeriodsRange: (from, to, periods) =>
      call('admin_periods_save_range', { p_from: from, p_to: to, p_periods: periods }),
    publishPeriodsDay: (day) => call('admin_periods_publish', { p_day: day, ...CONFIRM }),
    publishPeriodsRange: (from, to) =>
      call('admin_periods_publish_range', { p_from: from, p_to: to, ...CONFIRM }),
    deletePeriodsDay: async (day) => {
      await call('admin_periods_delete', { p_day: day });
    },

    getHijri: async () => toAdminHijri(await call<HijriSettingsDoc>('admin_hijri')),
    saveHijriAdjustment: async (adjustmentDays) =>
      toAdminHijri(
        await call<HijriSettingsDoc>('admin_hijri_save_adjustment', { p_adjustment_days: adjustmentDays }),
      ),
    saveHijriOverride: async (gregorianDate, override) =>
      toAdminHijri(
        await call<HijriSettingsDoc>('admin_hijri_save_override', {
          p_gregorian_date: gregorianDate,
          p_override: override,
        }),
      ),
    deleteHijriOverride: async (gregorianDate) => {
      await call('admin_hijri_delete_override', { p_gregorian_date: gregorianDate });
    },

    listEvents: () => call('admin_events_list'),
    createEvent: (event) => call('admin_event_create', { p_event: event }),
    updateEvent: (eventId, event) => call('admin_event_update', { p_id: eventId, p_changes: event }),
    publishEvent: (eventId) =>
      call('admin_event_set_published', { p_id: eventId, p_published: true, ...CONFIRM }),
    unpublishEvent: (eventId) => call('admin_event_set_published', { p_id: eventId, p_published: false }),
    deleteEvent: async (eventId) => {
      await call('admin_event_delete', { p_id: eventId });
    },

    listAnnouncements: (limit, offset) => call('admin_announcements_list', { p_limit: limit, p_offset: offset }),
    createAnnouncement: (announcement) =>
      call('admin_announcement_create', { p_announcement: announcement }),
    updateAnnouncement: (announcementId, announcement) =>
      call('admin_announcement_update', { p_id: announcementId, p_changes: announcement }),
    publishAnnouncement: (announcementId, sendPush) =>
      call('admin_announcement_publish', { p_id: announcementId, ...CONFIRM, p_send_push: sendPush }),
    unpublishAnnouncement: (announcementId) =>
      call('admin_announcement_unpublish', { p_id: announcementId }),
    deleteAnnouncement: async (announcementId) => {
      await call('admin_announcement_delete', { p_id: announcementId });
    },

    getRamadan: () => call('admin_ramadan'),
    saveRamadanSettings: (isEnabled, ramadanYear) =>
      call('admin_ramadan_save_settings', { p_is_enabled: isEnabled, p_ramadan_year: ramadanYear }),
    saveRamadanSchedule: (days) => call('admin_ramadan_save_schedule', { p_days: days }),
    publishRamadanSchedule: () => call('admin_ramadan_publish', CONFIRM),

    updateMasjid: async (masjid) => {
      await call('admin_masjid_update', { p_masjid: masjid });
    },
    updateAppSettings: async (settings) => {
      await call('admin_app_settings_update', { p_settings: settings });
    },

    listUsers: () => call('admin_users_list'),
    createUser: (email, password, role) =>
      call('admin_user_create', { p_email: email, p_password: password, p_role: role }),
    updateUser: (profileId, change) => call('admin_user_update', { p_id: profileId, p_changes: change }),

    listAuditLogs: (limit, offset) => call('admin_audit_logs', { p_limit: limit, p_offset: offset }),
  };
}
