/**
 * Converts backend responses into the app's models.
 *
 * The mappers are deliberately strict: a row with an unknown prayer name or an
 * unreadable time is dropped rather than shown. Showing nothing for a prayer is
 * safer than showing a wrong time.
 */

import {
  PERIOD_NAMES,
  PRAYER_NAMES,
  type DaySchedule,
  type HijriDate,
  type JumaSlot,
  type PeriodName,
  type PrayerName,
  type PrayerPeriod,
  type PrayerTiming,
} from '@/domain/prayer/types';
import type { RamadanDay } from '@/domain/ramadan/next-moment';
import { isValidLocalDate, parseLocalTime, type LocalTime } from '@/domain/time/zoned';

import type {
  Announcement,
  CalendarMonth,
  IslamicEvent,
  PublicConfig,
  RamadanInfo,
} from '../models';
import type {
  AnnouncementDto,
  CalendarMonthDto,
  DayScheduleDto,
  EventDto,
  HijriDto,
  PublicConfigDto,
  RamadanDto,
} from './dto';

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** `13:15:00` or `13:15` to `13:15`. Null for anything that is not a valid time. */
export function toLocalTime(value: string | null | undefined): LocalTime | null {
  const parts = parseLocalTime(value);
  return parts ? `${pad(parts.hour)}:${pad(parts.minute)}` : null;
}

function isPrayerName(value: string): value is PrayerName {
  return (PRAYER_NAMES as readonly string[]).includes(value);
}

function isPeriodName(value: string): value is PeriodName {
  return (PERIOD_NAMES as readonly string[]).includes(value);
}

function isInstant(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function toHijri(dto: HijriDto | null | undefined): HijriDate | null {
  if (!dto || typeof dto.label !== 'string' || !dto.label) {
    return null;
  }
  return {
    year: dto.year,
    month: dto.month,
    day: dto.day,
    monthName: dto.month_name,
    label: dto.label,
    isOverride: Boolean(dto.is_override),
  };
}

export function toDaySchedule(dto: DayScheduleDto): DaySchedule | null {
  if (!isValidLocalDate(dto.date)) {
    return null;
  }

  const prayers: PrayerTiming[] = [];
  for (const row of dto.prayers ?? []) {
    if (!isPrayerName(row.prayer_name) || prayers.some((item) => item.prayer === row.prayer_name)) {
      continue;
    }
    prayers.push({
      prayer: row.prayer_name,
      azaanTime: toLocalTime(row.azaan_time),
      jamaatTime: toLocalTime(row.jamaat_time),
      qazaTime: toLocalTime(row.qaza_time),
    });
  }

  const juma: JumaSlot[] = [];
  for (const row of dto.juma ?? []) {
    const jamaatTime = toLocalTime(row.jamaat_time);
    const slot = row.slot_number;
    if ((slot !== 1 && slot !== 2) || !jamaatTime || juma.some((item) => item.slot === slot)) {
      continue;
    }
    juma.push({ slot, azaanTime: toLocalTime(row.azaan_time), jamaatTime });
  }
  juma.sort((a, b) => a.slot - b.slot);

  const periods: PrayerPeriod[] = [];
  for (const row of dto.periods ?? []) {
    const startTime = toLocalTime(row.start_time);
    if (!isPeriodName(row.period_name) || !startTime) {
      continue;
    }
    periods.push({
      period: row.period_name,
      startTime,
      endTime: toLocalTime(row.end_time),
      description: row.description || null,
    });
  }

  const jumaEffectiveDate =
    juma.length > 0 && dto.juma_effective_date && isValidLocalDate(dto.juma_effective_date)
      ? dto.juma_effective_date
      : null;

  return { date: dto.date, prayers, juma, jumaEffectiveDate, periods, hijri: toHijri(dto.hijri) };
}

export function toDaySchedules(dtos: DayScheduleDto[] | null | undefined): DaySchedule[] {
  const days = (dtos ?? []).flatMap((dto) => {
    const day = toDaySchedule(dto);
    return day ? [day] : [];
  });
  return days.sort((a, b) => a.date.localeCompare(b.date));
}

export function toPublicConfig(dto: PublicConfigDto): PublicConfig {
  const masjid = dto.masjid;
  const settings = dto.app_settings;
  return {
    masjid: {
      id: masjid.id,
      name: masjid.name,
      timezone: masjid.timezone,
      address: masjid.address || null,
      latitude: typeof masjid.latitude === 'number' ? masjid.latitude : null,
      longitude: typeof masjid.longitude === 'number' ? masjid.longitude : null,
      historyText: masjid.history_text || null,
      phone: masjid.phone || null,
      email: masjid.email || null,
      websiteUrl: masjid.website_url || null,
      youtubeUrl: masjid.youtube_url || null,
      instagramUrl: masjid.instagram_url || null,
      logoUrl: null,
    },
    appSettings: {
      minimumSupportedAppVersion: settings.minimum_supported_app_version || null,
      latestAppVersion: settings.latest_app_version || null,
      updateBanner: {
        enabled: Boolean(settings.update_banner?.enabled),
        title: settings.update_banner?.title || null,
        body: settings.update_banner?.body || null,
        url: settings.update_banner?.url || null,
      },
      developerContact: settings.developer_contact || null,
    },
    ramadanEnabled: Boolean(dto.ramadan_enabled),
    contentVersion: dto.content_version || null,
  };
}

export function toAnnouncements(dtos: AnnouncementDto[] | null | undefined): Announcement[] {
  return (dtos ?? []).flatMap((dto) =>
    isInstant(dto.published_at) && dto.title
      ? [
          {
            id: dto.id,
            title: dto.title,
            body: dto.body ?? '',
            category: dto.category || null,
            publishAt: dto.published_at,
            expiresAt: isInstant(dto.expires_at) ? dto.expires_at : null,
          },
        ]
      : [],
  );
}

export function toEvents(dtos: EventDto[] | null | undefined): IslamicEvent[] {
  return (dtos ?? []).flatMap((dto) =>
    isValidLocalDate(dto.date) && dto.title
      ? [
          {
            id: dto.id,
            title: dto.title,
            category: dto.category === 'masjid' ? ('masjid' as const) : ('islamic' as const),
            description: dto.description || null,
            recommendedActs: dto.recommended_acts || null,
            date: dto.date,
          },
        ]
      : [],
  );
}

export function toRamadanInfo(dto: RamadanDto): RamadanInfo {
  const days: RamadanDay[] = [];
  for (const row of dto.days ?? []) {
    const sehriEndTime = toLocalTime(row.sehri_end_time);
    const iftarTime = toLocalTime(row.iftar_time);
    if (!isValidLocalDate(row.gregorian_date) || !sehriEndTime || !iftarTime) {
      continue;
    }
    days.push({ ramadanDay: row.ramadan_day, date: row.gregorian_date, sehriEndTime, iftarTime });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  return {
    isEnabled: Boolean(dto.is_enabled),
    ramadanYear: typeof dto.ramadan_year === 'number' ? dto.ramadan_year : null,
    days,
  };
}

export function toCalendarMonth(dto: CalendarMonthDto): CalendarMonth {
  return {
    month: dto.month,
    days: (dto.days ?? []).flatMap((day) =>
      isValidLocalDate(day.date)
        ? [{ date: day.date, hijri: toHijri(day.hijri), events: toEvents(day.events) }]
        : [],
    ),
  };
}
