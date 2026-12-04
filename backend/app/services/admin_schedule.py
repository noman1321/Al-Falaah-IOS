"""Administrator operations on the timetable: prayers, Juma, prayer periods, Ramadan."""

from datetime import date, datetime
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import Connection, Row, delete, select, update

from app.core.config import MASJID_TIMEZONE, MAX_ADMIN_RANGE_DAYS
from app.core.errors import bad_request, not_found
from app.db import tables as t
from app.schemas.admin import (
    AdminJumaEntryOut,
    AdminJumaListOut,
    AdminJumaSlotOut,
    AdminPeriodOut,
    AdminPeriodsDayOut,
    AdminPrayerTimingOut,
    AdminRamadanDayOut,
    AdminRamadanOut,
    AdminScheduleDayOut,
    JumaDraftIn,
    PeriodIn,
    PrayerTimingIn,
    RamadanScheduleDraftIn,
    RamadanSettingsIn,
)
from app.services import drafts
from app.services.audit import write_audit
from app.services.context import AdminContext
from app.services.public_content import FRIDAY, PERIOD_ORDER, PRAYER_ORDER, iter_dates

PRAYER_LABELS = {
    "fajr": "Fajr",
    "dhuhr": "Dhuhr",
    "asr": "Asr",
    "maghrib": "Maghrib",
    "isha": "Isha",
}


def masjid_today(now: datetime) -> date:
    return now.astimezone(ZoneInfo(MASJID_TIMEZONE)).date()


def check_range(start: date, end: date, max_days: int = MAX_ADMIN_RANGE_DAYS) -> None:
    if end < start:
        raise bad_request("invalid_range", "The end date must be on or after the start date.")
    if (end - start).days + 1 > max_days:
        raise bad_request(
            "range_too_large", f"Choose a range of at most {max_days} days.", {"max_days": max_days}
        )


def _last_published(rows: list[Row[Any]]) -> datetime | None:
    stamps = [row.published_at for row in rows if row.published_at is not None]
    return max(stamps) if stamps else None


# ---------------------------------------------------------------- prayers


def _juma_in_force(conn: Connection, admin: AdminContext, day: date) -> date | None:
    return conn.execute(
        select(t.juma_timings.c.effective_date)
        .where(
            t.juma_timings.c.masjid_id == admin.masjid_id,
            t.juma_timings.c.status == "published",
            t.juma_timings.c.effective_date <= day,
        )
        .order_by(t.juma_timings.c.effective_date.desc())
        .limit(1)
    ).scalar()


def get_schedule_day(conn: Connection, admin: AdminContext, day: date) -> AdminScheduleDayOut:
    draft_rows = drafts.rows_for_day(conn, admin.masjid_id, drafts.PRAYERS, "draft", day)
    published_rows = drafts.rows_for_day(conn, admin.masjid_id, drafts.PRAYERS, "published", day)
    is_friday = day.weekday() == FRIDAY

    # What worshippers would see if the drafts were published now.
    effective = {row.prayer_name: row for row in published_rows}
    effective.update({row.prayer_name: row for row in draft_rows})

    warnings: list[str] = []
    for name in t.PRAYER_NAMES:
        if is_friday and name == "dhuhr":
            continue
        row = effective.get(name)
        if row is None or row.jamaat_time is None:
            warnings.append(f"{PRAYER_LABELS[name]} has no Jama'at time.")
    if is_friday and _juma_in_force(conn, admin, day) is None:
        warnings.append("No Juma timing is published for this Friday.")

    def order(rows: list[Row[Any]]) -> list[AdminPrayerTimingOut]:
        ordered = sorted(rows, key=lambda row: PRAYER_ORDER[row.prayer_name])
        return [AdminPrayerTimingOut.model_validate(row) for row in ordered]

    return AdminScheduleDayOut(
        date=day,
        is_friday=is_friday,
        draft=order(draft_rows),
        published=order(published_rows),
        has_unpublished_changes=bool(draft_rows),
        last_published_at=_last_published(published_rows),
        warnings=warnings,
    )


def save_schedule_draft(
    conn: Connection, admin: AdminContext, day: date, prayers: list[PrayerTimingIn]
) -> None:
    entries = [entry.model_dump() for entry in prayers]
    before, after = drafts.save_draft(conn, admin, drafts.PRAYERS, day, entries)
    write_audit(
        conn,
        admin,
        entity_type=drafts.PRAYERS.entity_type,
        entity_id=day.isoformat(),
        action="update" if before else "create",
        before={"draft": before},
        after={"draft": after},
    )


def save_schedule_range(
    conn: Connection, admin: AdminContext, start: date, end: date, prayers: list[PrayerTimingIn]
) -> list[date]:
    check_range(start, end)
    days = list(iter_dates(start, end))
    for day in days:
        save_schedule_draft(conn, admin, day, prayers)
    return days


def _publish(conn: Connection, admin: AdminContext, spec: drafts.DraftSpec, day: date) -> bool:
    result = drafts.publish_day(conn, admin, spec, day)
    if result is None:
        return False
    before, after = result
    write_audit(
        conn,
        admin,
        entity_type=spec.entity_type,
        entity_id=day.isoformat(),
        action="publish",
        before={"published": before},
        after={"published": after},
    )
    return True


def publish_schedule_day(conn: Connection, admin: AdminContext, day: date) -> bool:
    return _publish(conn, admin, drafts.PRAYERS, day)


def publish_schedule_range(
    conn: Connection, admin: AdminContext, start: date, end: date
) -> list[date]:
    check_range(start, end)
    pending = drafts.rows_by_date(conn, admin.masjid_id, drafts.PRAYERS, "draft", start, end)
    return [day for day in sorted(pending) if _publish(conn, admin, drafts.PRAYERS, day)]


# ---------------------------------------------------------------- periods


def get_periods_day(conn: Connection, admin: AdminContext, day: date) -> AdminPeriodsDayOut:
    def load(status: str) -> list[AdminPeriodOut]:
        rows = drafts.rows_for_day(conn, admin.masjid_id, drafts.PERIODS, status, day)
        ordered = sorted(rows, key=lambda row: PERIOD_ORDER[row.period_name])
        return [AdminPeriodOut.model_validate(row) for row in ordered]

    draft = load("draft")
    return AdminPeriodsDayOut(
        date=day, draft=draft, published=load("published"), has_unpublished_changes=bool(draft)
    )


def save_periods_draft(
    conn: Connection, admin: AdminContext, day: date, periods: list[PeriodIn]
) -> None:
    entries = [entry.model_dump() for entry in periods]
    before, after = drafts.save_draft(conn, admin, drafts.PERIODS, day, entries)
    write_audit(
        conn,
        admin,
        entity_type=drafts.PERIODS.entity_type,
        entity_id=day.isoformat(),
        action="update" if before else "create",
        before={"draft": before},
        after={"draft": after},
    )


def save_periods_range(
    conn: Connection, admin: AdminContext, start: date, end: date, periods: list[PeriodIn]
) -> list[date]:
    check_range(start, end)
    days = list(iter_dates(start, end))
    for day in days:
        save_periods_draft(conn, admin, day, periods)
    return days


def publish_periods_day(conn: Connection, admin: AdminContext, day: date) -> bool:
    return _publish(conn, admin, drafts.PERIODS, day)


def publish_periods_range(
    conn: Connection, admin: AdminContext, start: date, end: date
) -> list[date]:
    check_range(start, end)
    pending = drafts.rows_by_date(conn, admin.masjid_id, drafts.PERIODS, "draft", start, end)
    return [day for day in sorted(pending) if _publish(conn, admin, drafts.PERIODS, day)]


def _delete(conn: Connection, admin: AdminContext, spec: drafts.DraftSpec, day: date) -> None:
    removed = drafts.delete_day(conn, admin, spec, day)
    if removed is None:
        raise not_found("There is nothing saved for that date.")
    write_audit(
        conn,
        admin,
        entity_type=spec.entity_type,
        entity_id=day.isoformat(),
        action="delete",
        before=removed,
        after=None,
    )


def delete_periods_day(conn: Connection, admin: AdminContext, day: date) -> None:
    _delete(conn, admin, drafts.PERIODS, day)


# ---------------------------------------------------------------- juma


def _juma_entry(
    effective_date: date, draft_rows: list[Row[Any]], published_rows: list[Row[Any]]
) -> AdminJumaEntryOut:
    def order(rows: list[Row[Any]]) -> list[AdminJumaSlotOut]:
        ordered = sorted(rows, key=lambda row: row.slot_number)
        return [AdminJumaSlotOut.model_validate(row) for row in ordered]

    return AdminJumaEntryOut(
        effective_date=effective_date,
        draft=order(draft_rows),
        published=order(published_rows),
        has_unpublished_changes=bool(draft_rows),
    )


def list_juma(conn: Connection, admin: AdminContext) -> AdminJumaListOut:
    draft = drafts.rows_by_date(conn, admin.masjid_id, drafts.JUMA, "draft")
    published = drafts.rows_by_date(conn, admin.masjid_id, drafts.JUMA, "published")
    effective_dates = sorted({*draft, *published}, reverse=True)

    today = masjid_today(admin.now)
    days_until_friday = (FRIDAY - today.weekday()) % 7
    next_friday = date.fromordinal(today.toordinal() + days_until_friday)
    in_force = [value for value in sorted(published) if value <= next_friday]

    return AdminJumaListOut(
        items=[
            _juma_entry(value, draft.get(value, []), published.get(value, []))
            for value in effective_dates
        ],
        in_force_effective_date=in_force[-1] if in_force else None,
    )


def get_juma_entry(
    conn: Connection, admin: AdminContext, effective_date: date
) -> AdminJumaEntryOut:
    return _juma_entry(
        effective_date,
        drafts.rows_for_day(conn, admin.masjid_id, drafts.JUMA, "draft", effective_date),
        drafts.rows_for_day(conn, admin.masjid_id, drafts.JUMA, "published", effective_date),
    )


def save_juma_draft(
    conn: Connection, admin: AdminContext, effective_date: date, body: JumaDraftIn
) -> None:
    entries = [slot.model_dump() for slot in body.slots]
    before, after = drafts.save_draft(conn, admin, drafts.JUMA, effective_date, entries)
    write_audit(
        conn,
        admin,
        entity_type=drafts.JUMA.entity_type,
        entity_id=effective_date.isoformat(),
        action="update" if before else "create",
        before={"draft": before},
        after={"draft": after},
    )


def publish_juma(conn: Connection, admin: AdminContext, effective_date: date) -> bool:
    return _publish(conn, admin, drafts.JUMA, effective_date)


def delete_juma(conn: Connection, admin: AdminContext, effective_date: date) -> None:
    _delete(conn, admin, drafts.JUMA, effective_date)


# ---------------------------------------------------------------- ramadan


def get_ramadan_admin(conn: Connection, admin: AdminContext) -> AdminRamadanOut:
    settings = conn.execute(
        select(t.ramadan_settings).where(t.ramadan_settings.c.masjid_id == admin.masjid_id)
    ).first()

    def load(status: str) -> list[AdminRamadanDayOut]:
        grouped = drafts.rows_by_date(conn, admin.masjid_id, drafts.RAMADAN, status)
        rows = [row for day in sorted(grouped) for row in grouped[day]]
        return [AdminRamadanDayOut.model_validate(row) for row in rows]

    draft = load("draft")
    return AdminRamadanOut(
        is_enabled=bool(settings.is_enabled) if settings else False,
        ramadan_year=settings.ramadan_year if settings else None,
        draft=draft,
        published=load("published"),
        has_unpublished_changes=bool(draft),
    )


def save_ramadan_settings(conn: Connection, admin: AdminContext, body: RamadanSettingsIn) -> None:
    table = t.ramadan_settings
    current = conn.execute(select(table).where(table.c.masjid_id == admin.masjid_id)).first()
    values = {
        "is_enabled": body.is_enabled,
        "ramadan_year": body.ramadan_year,
        "updated_by": admin.auth_user_id,
        "updated_at": admin.now,
    }
    if current is None:
        conn.execute(table.insert().values(masjid_id=admin.masjid_id, **values))
    else:
        conn.execute(table.update().where(table.c.masjid_id == admin.masjid_id).values(**values))
    write_audit(
        conn,
        admin,
        entity_type="ramadan_settings",
        entity_id=str(admin.masjid_id),
        action="update" if current else "create",
        before=current._mapping if current else None,
        after={"is_enabled": body.is_enabled, "ramadan_year": body.ramadan_year},
    )


def _ramadan_snapshot(conn: Connection, admin: AdminContext, status: str) -> list[dict[str, Any]]:
    grouped = drafts.rows_by_date(conn, admin.masjid_id, drafts.RAMADAN, status)
    return [
        {"gregorian_date": day, **item}
        for day in sorted(grouped)
        for item in drafts.snapshot(drafts.RAMADAN, grouped[day])
    ]


def save_ramadan_draft(conn: Connection, admin: AdminContext, body: RamadanScheduleDraftIn) -> None:
    """The Ramadan timetable is one document: saving replaces the whole draft."""
    table = t.ramadan_schedule
    before = _ramadan_snapshot(conn, admin, "draft")
    conn.execute(
        delete(table).where(table.c.masjid_id == admin.masjid_id, table.c.status == "draft")
    )
    for entry in body.days:
        conn.execute(
            table.insert().values(
                id=uuid4(),
                masjid_id=admin.masjid_id,
                status="draft",
                updated_by=admin.auth_user_id,
                created_at=admin.now,
                updated_at=admin.now,
                **entry.model_dump(),
            )
        )
    write_audit(
        conn,
        admin,
        entity_type=drafts.RAMADAN.entity_type,
        entity_id="schedule",
        action="update" if before else "create",
        before={"draft": before},
        after={"draft": _ramadan_snapshot(conn, admin, "draft")},
    )


def publish_ramadan(conn: Connection, admin: AdminContext) -> list[date]:
    """Replaces the whole published Ramadan timetable with the draft."""
    table = t.ramadan_schedule
    draft = _ramadan_snapshot(conn, admin, "draft")
    if not draft:
        return []
    before = _ramadan_snapshot(conn, admin, "published")
    conn.execute(
        delete(table).where(table.c.masjid_id == admin.masjid_id, table.c.status == "published")
    )
    conn.execute(
        update(table)
        .where(table.c.masjid_id == admin.masjid_id, table.c.status == "draft")
        .values(
            status="published",
            published_at=admin.now,
            updated_by=admin.auth_user_id,
            updated_at=admin.now,
        )
    )
    write_audit(
        conn,
        admin,
        entity_type=drafts.RAMADAN.entity_type,
        entity_id="schedule",
        action="publish",
        before={"published": before},
        after={"published": draft},
    )
    return [entry["gregorian_date"] for entry in draft]
