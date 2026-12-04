"""Administrator operations on Hijri settings, the masjid profile and app settings."""

from datetime import date, timedelta
from uuid import uuid4

from sqlalchemy import Connection, delete, select

from app.core.errors import not_found
from app.db import tables as t
from app.schemas.admin import (
    AdminHijriOut,
    AppSettingsUpdateIn,
    HijriOverrideIn,
    HijriOverrideOut,
    HijriSettingsIn,
    MasjidUpdateIn,
)
from app.services.admin_schedule import masjid_today
from app.services.audit import write_audit
from app.services.context import AdminContext
from app.services.public_content import HijriResolver, get_masjid_row

# ---------------------------------------------------------------- hijri


def get_hijri_admin(conn: Connection, admin: AdminContext) -> AdminHijriOut:
    today = masjid_today(admin.now)
    resolver = HijriResolver(conn, admin.masjid_id, today, today)
    o = t.hijri_date_overrides
    # Past overrides stay in the database; the editor lists recent and upcoming ones.
    rows = conn.execute(
        select(o)
        .where(o.c.masjid_id == admin.masjid_id, o.c.gregorian_date >= today - timedelta(days=60))
        .order_by(o.c.gregorian_date)
    ).all()
    return AdminHijriOut(
        adjustment_days=resolver.adjustment_days,
        today=today,
        today_hijri=resolver.resolve(today),
        overrides=[HijriOverrideOut.model_validate(row) for row in rows],
    )


def save_hijri_settings(conn: Connection, admin: AdminContext, body: HijriSettingsIn) -> None:
    table = t.hijri_settings
    current = conn.execute(select(table).where(table.c.masjid_id == admin.masjid_id)).first()
    values = {
        "adjustment_days": body.adjustment_days,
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
        entity_type="hijri_settings",
        entity_id=str(admin.masjid_id),
        action="update" if current else "create",
        before={"adjustment_days": current.adjustment_days} if current else None,
        after={"adjustment_days": body.adjustment_days},
    )


def save_hijri_override(
    conn: Connection, admin: AdminContext, gregorian_date: date, body: HijriOverrideIn
) -> None:
    o = t.hijri_date_overrides
    current = conn.execute(
        select(o).where(o.c.masjid_id == admin.masjid_id, o.c.gregorian_date == gregorian_date)
    ).first()
    values = {**body.model_dump(), "updated_by": admin.auth_user_id, "updated_at": admin.now}
    if current is None:
        conn.execute(
            o.insert().values(
                id=uuid4(),
                masjid_id=admin.masjid_id,
                gregorian_date=gregorian_date,
                created_at=admin.now,
                **values,
            )
        )
    else:
        conn.execute(o.update().where(o.c.id == current.id).values(**values))
    write_audit(
        conn,
        admin,
        entity_type="hijri_override",
        entity_id=gregorian_date.isoformat(),
        action="update" if current else "create",
        before=current._mapping if current else None,
        after=body.model_dump(),
    )


def delete_hijri_override(conn: Connection, admin: AdminContext, gregorian_date: date) -> None:
    o = t.hijri_date_overrides
    current = conn.execute(
        select(o).where(o.c.masjid_id == admin.masjid_id, o.c.gregorian_date == gregorian_date)
    ).first()
    if current is None:
        raise not_found("There is no override for that date.")
    conn.execute(delete(o).where(o.c.id == current.id))
    write_audit(
        conn,
        admin,
        entity_type="hijri_override",
        entity_id=gregorian_date.isoformat(),
        action="delete",
        before=current._mapping,
        after=None,
    )


# ---------------------------------------------------------------- masjid profile


def update_masjid(conn: Connection, admin: AdminContext, body: MasjidUpdateIn) -> None:
    before = get_masjid_row(conn, admin.masjid_id)
    values = body.model_dump()
    conn.execute(
        t.masjids.update()
        .where(t.masjids.c.id == admin.masjid_id)
        .values(**values, updated_at=admin.now)
    )
    write_audit(
        conn,
        admin,
        entity_type="masjid",
        entity_id=str(admin.masjid_id),
        action="update",
        before={key: getattr(before, key) for key in values},
        after=values,
    )


# ---------------------------------------------------------------- app settings


def update_app_settings(conn: Connection, admin: AdminContext, body: AppSettingsUpdateIn) -> None:
    table = t.app_settings
    current = conn.execute(select(table).where(table.c.masjid_id == admin.masjid_id)).first()
    values = body.model_dump()
    stamped = {**values, "updated_by": admin.auth_user_id, "updated_at": admin.now}
    if current is None:
        conn.execute(table.insert().values(masjid_id=admin.masjid_id, **stamped))
    else:
        conn.execute(table.update().where(table.c.masjid_id == admin.masjid_id).values(**stamped))
    write_audit(
        conn,
        admin,
        entity_type="app_settings",
        entity_id=str(admin.masjid_id),
        action="update" if current else "create",
        before={key: getattr(current, key) for key in values} if current else None,
        after=values,
    )
