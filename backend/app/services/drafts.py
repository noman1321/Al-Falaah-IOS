"""Draft and publish mechanics shared by the timetable tables.

A draft and its published counterpart are separate rows that differ only in
`status`. Saving touches draft rows only, so worshippers keep seeing the last
published values until an administrator publishes.
"""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, Row, Table, delete, select, update

from app.db import tables as t
from app.services.context import AdminContext

Snapshot = list[dict[str, Any]]


@dataclass(frozen=True)
class DraftSpec:
    table: Table
    date_column: str
    # Distinguishes rows that share a date (prayer name, slot number). None: one row per date.
    key_column: str | None
    value_columns: tuple[str, ...]
    entity_type: str
    # True: saving replaces the whole draft set for the date. False: only listed keys change.
    replace_on_save: bool
    # True: after publishing, the published set is exactly the draft set.
    replace_on_publish: bool


PRAYERS = DraftSpec(
    table=t.prayer_timings,
    date_column="prayer_date",
    key_column="prayer_name",
    value_columns=("azaan_time", "jamaat_time", "qaza_time"),
    entity_type="prayer_schedule",
    replace_on_save=False,
    replace_on_publish=False,
)
PERIODS = DraftSpec(
    table=t.prayer_periods,
    date_column="period_date",
    key_column="period_name",
    value_columns=("start_time", "end_time", "description"),
    entity_type="prayer_periods",
    replace_on_save=True,
    replace_on_publish=True,
)
JUMA = DraftSpec(
    table=t.juma_timings,
    date_column="effective_date",
    key_column="slot_number",
    value_columns=("azaan_time", "jamaat_time"),
    entity_type="juma_schedule",
    replace_on_save=True,
    replace_on_publish=True,
)
RAMADAN = DraftSpec(
    table=t.ramadan_schedule,
    date_column="gregorian_date",
    key_column=None,
    value_columns=("ramadan_day", "sehri_end_time", "iftar_time"),
    entity_type="ramadan_schedule",
    replace_on_save=False,
    replace_on_publish=False,
)


def _key(spec: DraftSpec, source: Any) -> Any:
    if spec.key_column is None:
        return None
    if isinstance(source, dict):
        return source[spec.key_column]
    return getattr(source, spec.key_column)


def snapshot(spec: DraftSpec, rows: list[Row[Any]]) -> Snapshot:
    columns = (spec.key_column, *spec.value_columns) if spec.key_column else spec.value_columns
    ordered = sorted(rows, key=lambda row: str(_key(spec, row)))
    return [{column: getattr(row, column) for column in columns} for row in ordered]


def rows_by_date(
    conn: Connection,
    masjid_id: UUID,
    spec: DraftSpec,
    status: str,
    start: date | None = None,
    end: date | None = None,
) -> dict[date, list[Row[Any]]]:
    table = spec.table
    date_column = table.c[spec.date_column]
    query = select(table).where(table.c.masjid_id == masjid_id, table.c.status == status)
    if start is not None:
        query = query.where(date_column >= start)
    if end is not None:
        query = query.where(date_column <= end)
    grouped: dict[date, list[Row[Any]]] = defaultdict(list)
    for row in conn.execute(query.order_by(date_column)):
        grouped[getattr(row, spec.date_column)].append(row)
    return grouped


def rows_for_day(
    conn: Connection, masjid_id: UUID, spec: DraftSpec, status: str, day: date
) -> list[Row[Any]]:
    return rows_by_date(conn, masjid_id, spec, status, day, day).get(day, [])


def save_draft(
    conn: Connection, admin: AdminContext, spec: DraftSpec, day: date, entries: Snapshot
) -> tuple[Snapshot, Snapshot]:
    """Writes draft rows for one date. Returns the draft set before and after."""
    table = spec.table
    existing_rows = rows_for_day(conn, admin.masjid_id, spec, "draft", day)
    before = snapshot(spec, existing_rows)
    existing = {_key(spec, row): row for row in existing_rows}

    for entry in entries:
        key = _key(spec, entry)
        values = {column: entry[column] for column in spec.value_columns}
        current = existing.get(key)
        if current is not None:
            conn.execute(
                update(table)
                .where(table.c.id == current.id)
                .values(**values, updated_by=admin.auth_user_id, updated_at=admin.now)
            )
            continue
        new_row: dict[str, Any] = {
            "id": uuid4(),
            "masjid_id": admin.masjid_id,
            spec.date_column: day,
            "status": "draft",
            "updated_by": admin.auth_user_id,
            "created_at": admin.now,
            "updated_at": admin.now,
            **values,
        }
        if spec.key_column:
            new_row[spec.key_column] = key
        conn.execute(table.insert().values(**new_row))

    if spec.replace_on_save:
        kept = {_key(spec, entry) for entry in entries}
        for key, row in existing.items():
            if key not in kept:
                conn.execute(delete(table).where(table.c.id == row.id))

    after = snapshot(spec, rows_for_day(conn, admin.masjid_id, spec, "draft", day))
    return before, after


def publish_day(
    conn: Connection, admin: AdminContext, spec: DraftSpec, day: date
) -> tuple[Snapshot, Snapshot] | None:
    """Copies the draft rows of one date over the published rows and removes the drafts.

    Returns the published set before and after, or None when there was no draft,
    which makes a repeated publish request a harmless no-op.
    """
    table = spec.table
    drafts = rows_for_day(conn, admin.masjid_id, spec, "draft", day)
    if not drafts:
        return None
    published_rows = rows_for_day(conn, admin.masjid_id, spec, "published", day)
    before = snapshot(spec, published_rows)
    published = {_key(spec, row): row for row in published_rows}

    for draft in drafts:
        key = _key(spec, draft)
        values = {column: getattr(draft, column) for column in spec.value_columns}
        current = published.get(key)
        if current is not None:
            conn.execute(
                update(table)
                .where(table.c.id == current.id)
                .values(
                    **values,
                    published_at=admin.now,
                    updated_by=admin.auth_user_id,
                    updated_at=admin.now,
                )
            )
        else:
            new_row: dict[str, Any] = {
                "id": uuid4(),
                "masjid_id": admin.masjid_id,
                spec.date_column: day,
                "status": "published",
                "published_at": admin.now,
                "updated_by": admin.auth_user_id,
                "created_at": admin.now,
                "updated_at": admin.now,
                **values,
            }
            if spec.key_column:
                new_row[spec.key_column] = key
            conn.execute(table.insert().values(**new_row))

    if spec.replace_on_publish:
        kept = {_key(spec, draft) for draft in drafts}
        for key, row in published.items():
            if key not in kept:
                conn.execute(delete(table).where(table.c.id == row.id))

    conn.execute(delete(table).where(table.c.id.in_([draft.id for draft in drafts])))
    after = snapshot(spec, rows_for_day(conn, admin.masjid_id, spec, "published", day))
    return before, after


def delete_day(conn: Connection, admin: AdminContext, spec: DraftSpec, day: date) -> dict | None:
    """Removes both the draft and the published rows of one date."""
    table = spec.table
    drafts = rows_for_day(conn, admin.masjid_id, spec, "draft", day)
    published = rows_for_day(conn, admin.masjid_id, spec, "published", day)
    if not drafts and not published:
        return None
    conn.execute(
        delete(table).where(table.c.masjid_id == admin.masjid_id, table.c[spec.date_column] == day)
    )
    return {"draft": snapshot(spec, drafts), "published": snapshot(spec, published)}
