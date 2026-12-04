"""Owner-only management of administrator accounts."""

from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, Row, func, select

from app.core.errors import conflict, not_found
from app.db import tables as t
from app.schemas.admin import AdminUserCreateIn, AdminUserListOut, AdminUserOut, AdminUserUpdateIn
from app.services.audit import write_audit
from app.services.auth_admin import AuthAdminClient
from app.services.context import AdminContext

ADMIN_USER = "admin_user"


def _public_fields(row: Row[Any]) -> dict[str, Any]:
    return {"email": row.email, "role": row.role, "is_active": row.is_active}


def list_users(conn: Connection, admin: AdminContext) -> AdminUserListOut:
    p = t.admin_profiles
    rows = conn.execute(
        select(p).where(p.c.masjid_id == admin.masjid_id).order_by(p.c.created_at, p.c.id)
    ).all()
    return AdminUserListOut(items=[AdminUserOut.model_validate(row) for row in rows])


def create_user(
    conn: Connection, admin: AdminContext, body: AdminUserCreateIn, auth_client: AuthAdminClient
) -> AdminUserOut:
    p = t.admin_profiles
    existing = conn.execute(
        select(p.c.id).where(p.c.masjid_id == admin.masjid_id, func.lower(p.c.email) == body.email)
    ).first()
    if existing is not None:
        raise conflict("admin_exists", "An admin account with that email already exists.")

    auth_user_id = auth_client.create_user(body.email, body.password)
    new_id = uuid4()
    conn.execute(
        p.insert().values(
            id=new_id,
            auth_user_id=auth_user_id,
            masjid_id=admin.masjid_id,
            email=body.email,
            role=body.role,
            is_active=True,
            created_at=admin.now,
            updated_at=admin.now,
        )
    )
    row = conn.execute(select(p).where(p.c.id == new_id)).one()
    write_audit(
        conn,
        admin,
        entity_type=ADMIN_USER,
        entity_id=str(new_id),
        action="create",
        before=None,
        after=_public_fields(row),
    )
    return AdminUserOut.model_validate(row)


def _active_owner_count(conn: Connection, masjid_id: UUID) -> int:
    p = t.admin_profiles
    return conn.execute(
        select(func.count())
        .select_from(p)
        .where(p.c.masjid_id == masjid_id, p.c.role == "owner", p.c.is_active)
    ).scalar_one()


def update_user(
    conn: Connection, admin: AdminContext, profile_id: UUID, body: AdminUserUpdateIn
) -> AdminUserOut:
    p = t.admin_profiles
    before = conn.execute(
        select(p).where(p.c.id == profile_id, p.c.masjid_id == admin.masjid_id)
    ).first()
    if before is None:
        raise not_found("Admin account not found.")

    new_role = body.role if body.role is not None else before.role
    new_active = body.is_active if body.is_active is not None else before.is_active

    was_active_owner = before.role == "owner" and before.is_active
    stays_active_owner = new_role == "owner" and new_active
    if (
        was_active_owner
        and not stays_active_owner
        and _active_owner_count(conn, admin.masjid_id) <= 1
    ):
        raise conflict(
            "last_owner",
            "This is the only active owner. Make another account an owner first.",
        )

    if new_role == before.role and new_active == before.is_active:
        return AdminUserOut.model_validate(before)

    conn.execute(
        p.update()
        .where(p.c.id == profile_id)
        .values(role=new_role, is_active=new_active, updated_at=admin.now)
    )
    after = conn.execute(select(p).where(p.c.id == profile_id)).one()
    write_audit(
        conn,
        admin,
        entity_type=ADMIN_USER,
        entity_id=str(profile_id),
        action="update",
        before=_public_fields(before),
        after=_public_fields(after),
    )
    return AdminUserOut.model_validate(after)
