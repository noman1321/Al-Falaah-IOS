"""Read-only queries behind the public endpoints. Only published content leaves here."""

from collections import defaultdict
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import Connection, Row, and_, func, or_, select

from app.core.errors import service_unavailable
from app.db import tables as t
from app.schemas.public import (
    AnnouncementListOut,
    AnnouncementOut,
    AppSettingsOut,
    CalendarDayOut,
    CalendarMonthOut,
    DayScheduleOut,
    EventOut,
    HijriOut,
    JumaSlotOut,
    MasjidOut,
    PeriodOut,
    PrayerTimingOut,
    PublicConfigOut,
    RamadanDayOut,
    RamadanOut,
    UpdateBannerOut,
)
from app.services.hijri import compute_hijri

PRAYER_ORDER = {name: index for index, name in enumerate(t.PRAYER_NAMES)}
PERIOD_ORDER = {name: index for index, name in enumerate(t.PERIOD_NAMES)}
FRIDAY = 4


def iter_dates(start: date, end: date) -> Iterator[date]:
    current = start
    while current <= end:
        yield current
        current += timedelta(days=1)


def get_masjid_row(conn: Connection, masjid_id: UUID) -> Row[Any]:
    row = conn.execute(
        select(t.masjids).where(t.masjids.c.id == masjid_id, t.masjids.c.is_active)
    ).first()
    if row is None:
        raise service_unavailable("masjid_not_configured", "The masjid has not been set up yet.")
    return row


def get_content_version(conn: Connection, masjid_id: UUID) -> str:
    """Changes whenever an administrator changes anything, because every change is audited."""
    latest = conn.execute(
        select(func.max(t.change_audit_logs.c.created_at)).where(
            t.change_audit_logs.c.masjid_id == masjid_id
        )
    ).scalar()
    if latest is None:
        return "0"
    if isinstance(latest, str):
        return latest
    return latest.isoformat()


def get_app_settings(conn: Connection, masjid_id: UUID) -> AppSettingsOut:
    row = conn.execute(
        select(t.app_settings).where(t.app_settings.c.masjid_id == masjid_id)
    ).first()
    if row is None:
        return AppSettingsOut(
            minimum_supported_app_version=None,
            latest_app_version=None,
            update_banner=UpdateBannerOut(enabled=False, title=None, body=None, url=None),
            developer_contact=None,
        )
    return AppSettingsOut(
        minimum_supported_app_version=row.minimum_supported_app_version,
        latest_app_version=row.latest_app_version,
        update_banner=UpdateBannerOut(
            enabled=row.is_update_banner_enabled,
            title=row.update_banner_title,
            body=row.update_banner_body,
            url=row.update_banner_url,
        ),
        developer_contact=row.developer_contact,
    )


def is_ramadan_enabled(conn: Connection, masjid_id: UUID) -> bool:
    enabled = conn.execute(
        select(t.ramadan_settings.c.is_enabled).where(t.ramadan_settings.c.masjid_id == masjid_id)
    ).scalar()
    return bool(enabled)


def get_public_config(conn: Connection, masjid_id: UUID, now: datetime) -> PublicConfigOut:
    masjid = get_masjid_row(conn, masjid_id)
    return PublicConfigOut(
        masjid=MasjidOut.model_validate(masjid),
        app_settings=get_app_settings(conn, masjid_id),
        ramadan_enabled=is_ramadan_enabled(conn, masjid_id),
        content_version=get_content_version(conn, masjid_id),
        server_time=now,
    )


# ---------------------------------------------------------------- hijri


class HijriResolver:
    """Resolves Hijri dates for a range using the masjid's adjustment and overrides."""

    def __init__(self, conn: Connection, masjid_id: UUID, start: date, end: date) -> None:
        adjustment = conn.execute(
            select(t.hijri_settings.c.adjustment_days).where(
                t.hijri_settings.c.masjid_id == masjid_id
            )
        ).scalar()
        self._adjustment = int(adjustment or 0)
        overrides = conn.execute(
            select(t.hijri_date_overrides).where(
                t.hijri_date_overrides.c.masjid_id == masjid_id,
                t.hijri_date_overrides.c.gregorian_date.between(start, end),
            )
        ).all()
        self._overrides = {row.gregorian_date: row._mapping for row in overrides}

    @property
    def adjustment_days(self) -> int:
        return self._adjustment

    def resolve(self, day: date) -> HijriOut | None:
        return compute_hijri(day, self._adjustment, self._overrides.get(day))


# ---------------------------------------------------------------- schedule


def get_days(conn: Connection, masjid_id: UUID, start: date, end: date) -> list[DayScheduleOut]:
    prayers_by_date: dict[date, list[Row[Any]]] = defaultdict(list)
    for row in conn.execute(
        select(t.prayer_timings).where(
            t.prayer_timings.c.masjid_id == masjid_id,
            t.prayer_timings.c.status == "published",
            t.prayer_timings.c.prayer_date.between(start, end),
        )
    ):
        prayers_by_date[row.prayer_date].append(row)

    periods_by_date: dict[date, list[Row[Any]]] = defaultdict(list)
    for row in conn.execute(
        select(t.prayer_periods).where(
            t.prayer_periods.c.masjid_id == masjid_id,
            t.prayer_periods.c.status == "published",
            t.prayer_periods.c.period_date.between(start, end),
        )
    ):
        periods_by_date[row.period_date].append(row)

    # A Juma entry applies from its effective date to every later Friday until a
    # newer published entry takes effect, so entries before the range matter too.
    juma_by_effective_date: dict[date, list[Row[Any]]] = defaultdict(list)
    for row in conn.execute(
        select(t.juma_timings).where(
            t.juma_timings.c.masjid_id == masjid_id,
            t.juma_timings.c.status == "published",
            t.juma_timings.c.effective_date <= end,
        )
    ):
        juma_by_effective_date[row.effective_date].append(row)
    effective_dates = sorted(juma_by_effective_date)

    hijri = HijriResolver(conn, masjid_id, start, end)

    days: list[DayScheduleOut] = []
    for day in iter_dates(start, end):
        is_friday = day.weekday() == FRIDAY
        prayer_rows = sorted(prayers_by_date[day], key=lambda r: PRAYER_ORDER[r.prayer_name])
        period_rows = sorted(periods_by_date[day], key=lambda r: PERIOD_ORDER[r.period_name])

        juma_rows: list[Row[Any]] = []
        juma_effective_date: date | None = None
        if is_friday:
            in_force = [value for value in effective_dates if value <= day]
            if in_force:
                juma_effective_date = in_force[-1]
                juma_rows = sorted(
                    juma_by_effective_date[juma_effective_date], key=lambda r: r.slot_number
                )

        updated = [row.updated_at for row in (*prayer_rows, *period_rows, *juma_rows)]
        days.append(
            DayScheduleOut(
                date=day,
                is_friday=is_friday,
                juma_replaces_dhuhr=is_friday,
                prayers=[PrayerTimingOut.model_validate(row) for row in prayer_rows],
                juma=[JumaSlotOut.model_validate(row) for row in juma_rows],
                juma_effective_date=juma_effective_date,
                periods=[PeriodOut.model_validate(row) for row in period_rows],
                hijri=hijri.resolve(day),
                updated_at=max(updated) if updated else None,
            )
        )
    return days


# ---------------------------------------------------------------- announcements


def list_announcements(
    conn: Connection, masjid_id: UUID, now: datetime, *, limit: int, offset: int
) -> AnnouncementListOut:
    a = t.announcements
    visible = and_(
        a.c.masjid_id == masjid_id,
        a.c.is_published,
        a.c.archived_at.is_(None),
        or_(a.c.publish_at.is_(None), a.c.publish_at <= now),
        or_(a.c.expires_at.is_(None), a.c.expires_at > now),
    )
    shown_from = func.coalesce(a.c.publish_at, a.c.created_at)
    total = conn.execute(select(func.count()).select_from(a).where(visible)).scalar_one()
    rows = conn.execute(
        select(a).where(visible).order_by(shown_from.desc(), a.c.id).limit(limit).offset(offset)
    ).all()
    return AnnouncementListOut(
        items=[
            AnnouncementOut(
                id=row.id,
                title=row.title,
                body=row.body,
                category=row.category,
                published_at=row.publish_at or row.created_at,
                expires_at=row.expires_at,
            )
            for row in rows
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


# ---------------------------------------------------------------- events


def get_events_by_date(
    conn: Connection, masjid_id: UUID, start: date, end: date, hijri: HijriResolver
) -> dict[date, list[EventOut]]:
    """Published events in the range. Hijri-dated events repeat every Hijri year."""
    e = t.islamic_events
    rows = conn.execute(
        select(e)
        .where(
            e.c.masjid_id == masjid_id,
            e.c.is_published,
            e.c.archived_at.is_(None),
            or_(e.c.gregorian_date.between(start, end), e.c.hijri_month.is_not(None)),
        )
        .order_by(e.c.title, e.c.id)
    ).all()

    dates_by_hijri: dict[tuple[int, int], list[date]] = defaultdict(list)
    if any(row.hijri_month is not None for row in rows):
        for day in iter_dates(start, end):
            resolved = hijri.resolve(day)
            if resolved is not None:
                dates_by_hijri[(resolved.month, resolved.day)].append(day)

    result: dict[date, list[EventOut]] = defaultdict(list)
    for row in rows:
        if row.gregorian_date is not None:
            occurrences = [row.gregorian_date]
        else:
            occurrences = dates_by_hijri.get((row.hijri_month, row.hijri_day), [])
        for day in occurrences:
            result[day].append(
                EventOut(
                    id=row.id,
                    title=row.title,
                    category=row.category,
                    description=row.description,
                    recommended_acts=row.recommended_acts,
                    date=day,
                    hijri_month=row.hijri_month,
                    hijri_day=row.hijri_day,
                )
            )
    return result


def list_events(conn: Connection, masjid_id: UUID, start: date, end: date) -> list[EventOut]:
    hijri = HijriResolver(conn, masjid_id, start, end)
    by_date = get_events_by_date(conn, masjid_id, start, end, hijri)
    return [event for day in sorted(by_date) for event in by_date[day]]


def get_calendar_month(
    conn: Connection, masjid_id: UUID, year: int, month: int
) -> CalendarMonthOut:
    start = date(year, month, 1)
    next_month = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
    end = next_month - timedelta(days=1)
    hijri = HijriResolver(conn, masjid_id, start, end)
    events = get_events_by_date(conn, masjid_id, start, end, hijri)
    return CalendarMonthOut(
        month=f"{year:04d}-{month:02d}",
        days=[
            CalendarDayOut(date=day, hijri=hijri.resolve(day), events=events.get(day, []))
            for day in iter_dates(start, end)
        ],
    )


# ---------------------------------------------------------------- ramadan


def get_ramadan(conn: Connection, masjid_id: UUID) -> RamadanOut:
    settings = conn.execute(
        select(t.ramadan_settings).where(t.ramadan_settings.c.masjid_id == masjid_id)
    ).first()
    if settings is None or not settings.is_enabled:
        return RamadanOut(
            is_enabled=False,
            ramadan_year=settings.ramadan_year if settings else None,
            days=[],
        )
    rows = conn.execute(
        select(t.ramadan_schedule)
        .where(
            t.ramadan_schedule.c.masjid_id == masjid_id,
            t.ramadan_schedule.c.status == "published",
        )
        .order_by(t.ramadan_schedule.c.gregorian_date)
    ).all()
    return RamadanOut(
        is_enabled=True,
        ramadan_year=settings.ramadan_year,
        days=[RamadanDayOut.model_validate(row) for row in rows],
    )
