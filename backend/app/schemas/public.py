from datetime import date, datetime, time
from typing import Literal
from uuid import UUID

from pydantic import ConfigDict, Field

from app.schemas.common import EventCategory, InputModel, OutputModel, PeriodName, PrayerName


class HealthOut(OutputModel):
    status: Literal["ok", "degraded"]
    version: str
    database: Literal["ok", "unavailable", "not_configured"]


class MasjidOut(OutputModel):
    id: UUID
    name: str
    timezone: str
    address: str | None
    latitude: float | None
    longitude: float | None
    history_text: str | None
    phone: str | None
    email: str | None
    website_url: str | None
    youtube_url: str | None
    instagram_url: str | None
    updated_at: datetime


class UpdateBannerOut(OutputModel):
    enabled: bool
    title: str | None
    body: str | None
    url: str | None


class AppSettingsOut(OutputModel):
    minimum_supported_app_version: str | None
    latest_app_version: str | None
    update_banner: UpdateBannerOut
    developer_contact: str | None


class PublicConfigOut(OutputModel):
    masjid: MasjidOut
    app_settings: AppSettingsOut
    ramadan_enabled: bool
    content_version: str
    server_time: datetime


class PrayerTimingOut(OutputModel):
    prayer_name: PrayerName
    azaan_time: time | None
    jamaat_time: time | None
    qaza_time: time | None


class JumaSlotOut(OutputModel):
    slot_number: int
    azaan_time: time | None
    jamaat_time: time


class PeriodOut(OutputModel):
    period_name: PeriodName
    start_time: time
    end_time: time | None
    description: str | None


class HijriOut(OutputModel):
    year: int
    month: int
    day: int
    month_name: str
    label: str
    is_override: bool


class DayScheduleOut(OutputModel):
    date: date
    is_friday: bool
    # True on every Friday. The app then shows Juma in place of Dhuhr, and shows
    # "Juma timing not published" when `juma` is empty. It never falls back to Dhuhr.
    juma_replaces_dhuhr: bool
    prayers: list[PrayerTimingOut]
    juma: list[JumaSlotOut]
    juma_effective_date: date | None
    periods: list[PeriodOut]
    hijri: HijriOut | None
    updated_at: datetime | None


class ScheduleRangeOut(OutputModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    from_date: date = Field(serialization_alias="from")
    to_date: date = Field(serialization_alias="to")
    days: list[DayScheduleOut]
    content_version: str


class AnnouncementOut(OutputModel):
    id: UUID
    title: str
    body: str
    category: str | None
    published_at: datetime
    expires_at: datetime | None


class AnnouncementListOut(OutputModel):
    items: list[AnnouncementOut]
    total: int
    limit: int
    offset: int


class EventOut(OutputModel):
    id: UUID
    title: str
    category: EventCategory
    description: str | None
    recommended_acts: str | None
    date: date
    hijri_month: int | None
    hijri_day: int | None


class EventListOut(OutputModel):
    items: list[EventOut]


class RamadanDayOut(OutputModel):
    ramadan_day: int
    gregorian_date: date
    sehri_end_time: time
    iftar_time: time


class RamadanOut(OutputModel):
    is_enabled: bool
    ramadan_year: int | None
    days: list[RamadanDayOut]


class CalendarDayOut(OutputModel):
    date: date
    hijri: HijriOut | None
    events: list[EventOut]


class CalendarMonthOut(OutputModel):
    month: str
    days: list[CalendarDayOut]


PermissionStatus = Literal["granted", "provisional", "denied", "undetermined"]


class DeviceRegistrationIn(InputModel):
    push_token: str | None = Field(default=None, min_length=10, max_length=255)
    app_version: str | None = Field(default=None, max_length=32)
    notification_permission_status: PermissionStatus
    # False when the worshipper's alert mode is Mute.
    push_enabled: bool


class DeviceRegistrationOut(OutputModel):
    installation_id: UUID
    push_enabled: bool
