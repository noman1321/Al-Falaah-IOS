"""Public, read-only endpoints for the worshipper app. No sign-in. Published content only."""

import re
from datetime import date, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text

from app.api.deps import get_database, get_masjid_id, get_now, limit_device_writes
from app.core.config import APP_VERSION, MAX_PUBLIC_RANGE_DAYS
from app.core.errors import bad_request
from app.db.engine import Database
from app.schemas.public import (
    AnnouncementListOut,
    CalendarMonthOut,
    DayScheduleOut,
    DeviceRegistrationIn,
    DeviceRegistrationOut,
    EventListOut,
    HealthOut,
    PublicConfigOut,
    RamadanOut,
    ScheduleRangeOut,
)
from app.services import devices, public_content
from app.services.admin_schedule import check_range

router = APIRouter()

Db = Annotated[Database, Depends(get_database)]
MasjidId = Annotated[UUID, Depends(get_masjid_id)]
Now = Annotated[datetime, Depends(get_now)]

_MONTH_PATTERN = re.compile(r"^(\d{4})-(\d{2})$")


@router.get("/health", response_model=HealthOut, tags=["health"])
def health(database: Db) -> HealthOut:
    if not database.is_configured:
        return HealthOut(status="degraded", version=APP_VERSION, database="not_configured")
    try:
        with database.transaction() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        return HealthOut(status="degraded", version=APP_VERSION, database="unavailable")
    return HealthOut(status="ok", version=APP_VERSION, database="ok")


@router.get("/public/config", response_model=PublicConfigOut, tags=["public"])
def get_config(database: Db, masjid_id: MasjidId, now: Now) -> PublicConfigOut:
    with database.transaction() as conn:
        return public_content.get_public_config(conn, masjid_id, now)


@router.get("/public/schedule", response_model=DayScheduleOut, tags=["public"])
def get_schedule(
    database: Db,
    masjid_id: MasjidId,
    day: Annotated[date, Query(alias="date")],
) -> DayScheduleOut:
    with database.transaction() as conn:
        return public_content.get_days(conn, masjid_id, day, day)[0]


@router.get(
    "/public/schedule/range",
    response_model=ScheduleRangeOut,
    response_model_by_alias=True,
    tags=["public"],
)
def get_schedule_range(
    database: Db,
    masjid_id: MasjidId,
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
) -> ScheduleRangeOut:
    check_range(start, end, MAX_PUBLIC_RANGE_DAYS)
    with database.transaction() as conn:
        return ScheduleRangeOut(
            from_date=start,
            to_date=end,
            days=public_content.get_days(conn, masjid_id, start, end),
            content_version=public_content.get_content_version(conn, masjid_id),
        )


@router.get("/public/announcements", response_model=AnnouncementListOut, tags=["public"])
def get_announcements(
    database: Db,
    masjid_id: MasjidId,
    now: Now,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=10_000)] = 0,
) -> AnnouncementListOut:
    with database.transaction() as conn:
        return public_content.list_announcements(conn, masjid_id, now, limit=limit, offset=offset)


@router.get("/public/events", response_model=EventListOut, tags=["public"])
def get_events(
    database: Db,
    masjid_id: MasjidId,
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
) -> EventListOut:
    check_range(start, end, MAX_PUBLIC_RANGE_DAYS)
    with database.transaction() as conn:
        return EventListOut(items=public_content.list_events(conn, masjid_id, start, end))


@router.get("/public/ramadan", response_model=RamadanOut, tags=["public"])
def get_ramadan(database: Db, masjid_id: MasjidId) -> RamadanOut:
    with database.transaction() as conn:
        return public_content.get_ramadan(conn, masjid_id)


@router.get("/public/calendar", response_model=CalendarMonthOut, tags=["public"])
def get_calendar(
    database: Db,
    masjid_id: MasjidId,
    month: Annotated[str, Query(description="Month as YYYY-MM", min_length=7, max_length=7)],
) -> CalendarMonthOut:
    match = _MONTH_PATTERN.match(month)
    year, month_number = (int(match.group(1)), int(match.group(2))) if match else (0, 0)
    if not (1900 <= year <= 2200 and 1 <= month_number <= 12):
        raise bad_request("invalid_month", "Give the month as YYYY-MM, for example 2026-12.")
    with database.transaction() as conn:
        return public_content.get_calendar_month(conn, masjid_id, year, month_number)


@router.put(
    "/public/devices/{installation_id}",
    response_model=DeviceRegistrationOut,
    tags=["public"],
    dependencies=[Depends(limit_device_writes)],
)
def put_device(
    installation_id: UUID,
    body: DeviceRegistrationIn,
    database: Db,
    masjid_id: MasjidId,
    now: Now,
) -> DeviceRegistrationOut:
    with database.transaction() as conn:
        return devices.register_device(conn, masjid_id, installation_id, body, now)
