from datetime import date, datetime, time
from typing import Any, Literal, Self
from uuid import UUID

from pydantic import ConfigDict, Field, model_validator

from app.schemas.common import (
    EmailAddress,
    EventCategory,
    HttpsUrl,
    InputModel,
    LocalTime,
    LongText,
    OutputModel,
    PeriodName,
    PrayerName,
    Role,
    ShortText,
)
from app.schemas.public import HijriOut

PRAYER_ORDER: tuple[str, ...] = ("fajr", "dhuhr", "asr", "maghrib", "isha")


# ---------------------------------------------------------------- identity


class AdminMeOut(OutputModel):
    auth_user_id: UUID
    email: str
    role: Role
    masjid_id: UUID
    masjid_name: str
    capabilities: list[str]


# ---------------------------------------------------------------- shared


class ConfirmIn(InputModel):
    """Publishing is high-impact, so the client must send an explicit confirmation."""

    confirm: Literal[True]


class PublishScheduleIn(ConfirmIn):
    # When true, devices that allow push are told that timings changed.
    notify_worshippers: bool = False


class RangeBase(InputModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, populate_by_name=True)

    from_date: date = Field(alias="from")
    to_date: date = Field(alias="to")

    @model_validator(mode="after")
    def _ordered(self) -> Self:
        if self.to_date < self.from_date:
            raise ValueError("The end date must be on or after the start date.")
        return self


class PublishRangeIn(RangeBase):
    confirm: Literal[True]
    notify_worshippers: bool = False


class PublishResultOut(OutputModel):
    changed: bool
    published_dates: list[date]
    push_requested: bool = False


# ---------------------------------------------------------------- prayers


class PrayerTimingIn(InputModel):
    prayer_name: PrayerName
    azaan_time: LocalTime | None = None
    jamaat_time: LocalTime | None = None
    qaza_time: LocalTime | None = None

    @model_validator(mode="after")
    def _azaan_before_jamaat(self) -> Self:
        if self.azaan_time and self.jamaat_time and self.azaan_time > self.jamaat_time:
            raise ValueError(f"{self.prayer_name}: Azaan time cannot be after Jama'at time.")
        return self


def _validate_prayer_list(prayers: list[PrayerTimingIn]) -> None:
    names = [entry.prayer_name for entry in prayers]
    if len(set(names)) != len(names):
        raise ValueError("Each prayer may appear only once.")
    ordered = sorted(prayers, key=lambda entry: PRAYER_ORDER.index(entry.prayer_name))
    previous: PrayerTimingIn | None = None
    for entry in ordered:
        if entry.jamaat_time is None:
            continue
        if previous and previous.jamaat_time and entry.jamaat_time <= previous.jamaat_time:
            raise ValueError(
                f"{entry.prayer_name} Jama'at must be later than {previous.prayer_name} Jama'at."
            )
        previous = entry


class ScheduleDraftIn(InputModel):
    prayers: list[PrayerTimingIn] = Field(min_length=1, max_length=5)

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        _validate_prayer_list(self.prayers)
        return self


class ScheduleRangeDraftIn(RangeBase):
    prayers: list[PrayerTimingIn] = Field(min_length=1, max_length=5)

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        _validate_prayer_list(self.prayers)
        return self


class AdminPrayerTimingOut(OutputModel):
    prayer_name: PrayerName
    azaan_time: time | None
    jamaat_time: time | None
    qaza_time: time | None
    updated_at: datetime
    published_at: datetime | None


class AdminScheduleDayOut(OutputModel):
    date: date
    is_friday: bool
    draft: list[AdminPrayerTimingOut]
    published: list[AdminPrayerTimingOut]
    has_unpublished_changes: bool
    last_published_at: datetime | None
    # Things the committee should look at before publishing. Not errors.
    warnings: list[str]


class RangeSaveResultOut(OutputModel):
    saved_dates: list[date]


# ---------------------------------------------------------------- juma


class JumaSlotIn(InputModel):
    slot_number: Literal[1, 2]
    azaan_time: LocalTime | None = None
    jamaat_time: LocalTime

    @model_validator(mode="after")
    def _azaan_before_jamaat(self) -> Self:
        if self.azaan_time and self.azaan_time > self.jamaat_time:
            raise ValueError(f"Juma {self.slot_number}: Azaan time cannot be after Jama'at time.")
        return self


class JumaDraftIn(InputModel):
    slots: list[JumaSlotIn] = Field(min_length=1, max_length=2)

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        by_slot = {slot.slot_number: slot for slot in self.slots}
        if len(by_slot) != len(self.slots):
            raise ValueError("Each Juma slot may appear only once.")
        if 1 not in by_slot:
            raise ValueError("Juma slot 1 is required. Slot 2 is optional.")
        second = by_slot.get(2)
        if second and second.jamaat_time <= by_slot[1].jamaat_time:
            raise ValueError("Juma 2 Jama'at must be later than Juma 1 Jama'at.")
        return self


class AdminJumaSlotOut(OutputModel):
    slot_number: int
    azaan_time: time | None
    jamaat_time: time
    updated_at: datetime
    published_at: datetime | None


class AdminJumaEntryOut(OutputModel):
    effective_date: date
    draft: list[AdminJumaSlotOut]
    published: list[AdminJumaSlotOut]
    has_unpublished_changes: bool


class AdminJumaListOut(OutputModel):
    items: list[AdminJumaEntryOut]
    # The published effective date that applies to today's or the next Friday.
    in_force_effective_date: date | None


# ---------------------------------------------------------------- periods


class PeriodIn(InputModel):
    period_name: PeriodName
    start_time: LocalTime
    end_time: LocalTime | None = None
    description: str | None = Field(default=None, max_length=500)


def _validate_period_list(periods: list[PeriodIn]) -> None:
    names = [entry.period_name for entry in periods]
    if len(set(names)) != len(names):
        raise ValueError("Each period may appear only once.")


class PeriodsDraftIn(InputModel):
    periods: list[PeriodIn] = Field(min_length=1, max_length=5)

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        _validate_period_list(self.periods)
        return self


class PeriodsRangeDraftIn(RangeBase):
    periods: list[PeriodIn] = Field(min_length=1, max_length=5)

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        _validate_period_list(self.periods)
        return self


class AdminPeriodOut(OutputModel):
    period_name: PeriodName
    start_time: time
    end_time: time | None
    description: str | None
    updated_at: datetime
    published_at: datetime | None


class AdminPeriodsDayOut(OutputModel):
    date: date
    draft: list[AdminPeriodOut]
    published: list[AdminPeriodOut]
    has_unpublished_changes: bool


# ---------------------------------------------------------------- hijri


class HijriSettingsIn(InputModel):
    adjustment_days: int = Field(ge=-2, le=2)


class HijriOverrideIn(InputModel):
    hijri_year: int = Field(ge=1343, le=1500)
    hijri_month: int = Field(ge=1, le=12)
    hijri_day: int = Field(ge=1, le=30)
    reason: str | None = Field(default=None, max_length=500)


class HijriOverrideOut(OutputModel):
    gregorian_date: date
    hijri_year: int
    hijri_month: int
    hijri_day: int
    reason: str | None
    updated_at: datetime


class AdminHijriOut(OutputModel):
    adjustment_days: int
    today: date
    today_hijri: HijriOut | None
    overrides: list[HijriOverrideOut]


# ---------------------------------------------------------------- events


class EventCreateIn(InputModel):
    title: ShortText
    # "islamic": a date in the Islamic calendar. "masjid": something this masjid is holding.
    category: EventCategory = "islamic"
    description: str | None = Field(default=None, max_length=5000)
    recommended_acts: str | None = Field(default=None, max_length=5000)
    # Give either a Gregorian date, or a Hijri month and day (repeats every Hijri year).
    gregorian_date: date | None = None
    hijri_month: int | None = Field(default=None, ge=1, le=12)
    hijri_day: int | None = Field(default=None, ge=1, le=30)

    @model_validator(mode="after")
    def _one_date_kind(self) -> Self:
        has_hijri = self.hijri_month is not None and self.hijri_day is not None
        partial_hijri = (self.hijri_month is None) != (self.hijri_day is None)
        if partial_hijri:
            raise ValueError("Give both the Hijri month and the Hijri day.")
        if has_hijri == (self.gregorian_date is not None):
            raise ValueError("Give either a Gregorian date or a Hijri month and day, not both.")
        return self


class EventUpdateIn(InputModel):
    title: ShortText | None = None
    category: EventCategory | None = None
    description: str | None = Field(default=None, max_length=5000)
    recommended_acts: str | None = Field(default=None, max_length=5000)
    gregorian_date: date | None = None
    hijri_month: int | None = Field(default=None, ge=1, le=12)
    hijri_day: int | None = Field(default=None, ge=1, le=30)


class AdminEventOut(OutputModel):
    id: UUID
    title: str
    category: EventCategory
    description: str | None
    recommended_acts: str | None
    gregorian_date: date | None
    hijri_month: int | None
    hijri_day: int | None
    is_published: bool
    updated_at: datetime


class AdminEventListOut(OutputModel):
    items: list[AdminEventOut]


# ---------------------------------------------------------------- announcements


class AnnouncementCreateIn(InputModel):
    title: ShortText
    body: LongText
    category: str | None = Field(default=None, max_length=50)
    # Optional. When set, the announcement appears from this moment once published.
    publish_at: datetime | None = None
    expires_at: datetime | None = None

    @model_validator(mode="after")
    def _window(self) -> Self:
        _validate_window(self.publish_at, self.expires_at)
        return self


class AnnouncementUpdateIn(InputModel):
    title: ShortText | None = None
    body: LongText | None = None
    category: str | None = Field(default=None, max_length=50)
    publish_at: datetime | None = None
    expires_at: datetime | None = None


def _validate_window(publish_at: datetime | None, expires_at: datetime | None) -> None:
    for value in (publish_at, expires_at):
        if value is not None and value.tzinfo is None:
            raise ValueError("Date and time values must include a timezone offset.")
    if publish_at and expires_at and expires_at <= publish_at:
        raise ValueError("The expiry time must be after the publish time.")


class AnnouncementPublishIn(ConfirmIn):
    send_push: bool = False


class AdminAnnouncementOut(OutputModel):
    id: UUID
    title: str
    body: str
    category: str | None
    publish_at: datetime | None
    expires_at: datetime | None
    is_published: bool
    send_push: bool
    push_sent_at: datetime | None
    created_at: datetime
    updated_at: datetime


class AdminAnnouncementListOut(OutputModel):
    items: list[AdminAnnouncementOut]
    total: int
    limit: int
    offset: int


class AnnouncementPublishOut(OutputModel):
    announcement: AdminAnnouncementOut
    changed: bool
    push_requested: bool


# ---------------------------------------------------------------- ramadan


class RamadanSettingsIn(InputModel):
    is_enabled: bool
    ramadan_year: int | None = Field(default=None, ge=1343, le=1500)


class RamadanDayIn(InputModel):
    ramadan_day: int = Field(ge=1, le=30)
    gregorian_date: date
    sehri_end_time: LocalTime
    iftar_time: LocalTime

    @model_validator(mode="after")
    def _sehri_before_iftar(self) -> Self:
        if self.sehri_end_time >= self.iftar_time:
            raise ValueError(f"Day {self.ramadan_day}: Sehri end must be earlier than Iftar.")
        return self


class RamadanScheduleDraftIn(InputModel):
    days: list[RamadanDayIn] = Field(min_length=1, max_length=30)

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        if len({day.ramadan_day for day in self.days}) != len(self.days):
            raise ValueError("Each Ramadan day may appear only once.")
        if len({day.gregorian_date for day in self.days}) != len(self.days):
            raise ValueError("Each date may appear only once.")
        ordered = sorted(self.days, key=lambda day: day.ramadan_day)
        for earlier, later in zip(ordered, ordered[1:], strict=False):
            if later.gregorian_date <= earlier.gregorian_date:
                raise ValueError("Ramadan days must be in date order.")
        return self


class AdminRamadanDayOut(OutputModel):
    ramadan_day: int
    gregorian_date: date
    sehri_end_time: time
    iftar_time: time
    updated_at: datetime
    published_at: datetime | None


class AdminRamadanOut(OutputModel):
    is_enabled: bool
    ramadan_year: int | None
    draft: list[AdminRamadanDayOut]
    published: list[AdminRamadanDayOut]
    has_unpublished_changes: bool


# ---------------------------------------------------------------- masjid and app


class MasjidUpdateIn(InputModel):
    name: ShortText
    address: str | None = Field(default=None, max_length=1000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    history_text: str | None = Field(default=None, max_length=20000)
    # One number, or several separated by a slash, comma or semicolon.
    phone: str | None = Field(default=None, max_length=50, pattern=r"^[0-9+()\-\s/,;]{5,50}$")
    email: EmailAddress | None = None
    website_url: HttpsUrl | None = None
    youtube_url: HttpsUrl | None = None
    instagram_url: HttpsUrl | None = None

    @model_validator(mode="after")
    def _coordinates_together(self) -> Self:
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Give both latitude and longitude, or neither.")
        return self


_VERSION_PATTERN = r"^\d+(\.\d+){0,3}$"


class AppSettingsUpdateIn(InputModel):
    minimum_supported_app_version: str | None = Field(default=None, pattern=_VERSION_PATTERN)
    latest_app_version: str | None = Field(default=None, pattern=_VERSION_PATTERN)
    update_banner_title: str | None = Field(default=None, max_length=200)
    update_banner_body: str | None = Field(default=None, max_length=1000)
    update_banner_url: HttpsUrl | None = None
    is_update_banner_enabled: bool = False
    developer_contact: str | None = Field(default=None, max_length=254)

    @model_validator(mode="after")
    def _banner_needs_title(self) -> Self:
        if self.is_update_banner_enabled and not self.update_banner_title:
            raise ValueError("Add a banner title before turning the update banner on.")
        return self


# ---------------------------------------------------------------- users


class AdminUserCreateIn(InputModel):
    email: EmailAddress
    # A temporary password the owner shares privately. The new admin should change it.
    password: str = Field(min_length=12, max_length=72)
    role: Role


class AdminUserUpdateIn(InputModel):
    role: Role | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def _something_to_change(self) -> Self:
        if self.role is None and self.is_active is None:
            raise ValueError("Nothing to change.")
        return self


class AdminUserOut(OutputModel):
    id: UUID
    auth_user_id: UUID
    email: str
    role: Role
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AdminUserListOut(OutputModel):
    items: list[AdminUserOut]


# ---------------------------------------------------------------- audit


class AuditLogOut(OutputModel):
    id: UUID
    actor_auth_user_id: UUID
    actor_email: str | None
    actor_role: str
    entity_type: str
    entity_id: str
    action: str
    before_data: Any | None
    after_data: Any | None
    request_id: str | None
    created_at: datetime


class AuditLogListOut(OutputModel):
    items: list[AuditLogOut]
    total: int
    limit: int
    offset: int
