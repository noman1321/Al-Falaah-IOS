from collections.abc import Mapping, Sequence
from datetime import date, datetime, time
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, func, select

from app.db import tables as t
from app.schemas.admin import AuditLogListOut, AuditLogOut
from app.services.context import AdminContext

# Never written to the audit log, whatever the entity.
_REDACTED_KEYS = frozenset({"password", "push_token"})
# Bookkeeping columns that add noise to before/after comparisons.
_SKIPPED_KEYS = frozenset(
    {"id", "masjid_id", "created_at", "updated_at", "updated_by", "created_by"}
)


def to_jsonable(value: Any) -> Any:
    if isinstance(value, Mapping):
        return {
            str(key): "[redacted]" if key in _REDACTED_KEYS else to_jsonable(item)
            for key, item in value.items()
            if key not in _SKIPPED_KEYS
        }
    if isinstance(value, Sequence) and not isinstance(value, str | bytes):
        return [to_jsonable(item) for item in value]
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, time):
        return value.strftime("%H:%M:%S")
    if isinstance(value, UUID):
        return str(value)
    return value


def write_audit(
    conn: Connection,
    admin: AdminContext,
    *,
    entity_type: str,
    entity_id: str,
    action: str,
    before: Any | None,
    after: Any | None,
) -> None:
    conn.execute(
        t.change_audit_logs.insert().values(
            id=uuid4(),
            masjid_id=admin.masjid_id,
            actor_auth_user_id=admin.auth_user_id,
            actor_role=admin.role,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            before_data=to_jsonable(before) if before is not None else None,
            after_data=to_jsonable(after) if after is not None else None,
            request_id=admin.request_id,
            created_at=admin.now,
        )
    )


def list_audit_logs(
    conn: Connection, masjid_id: UUID, *, limit: int, offset: int, entity_type: str | None
) -> AuditLogListOut:
    logs = t.change_audit_logs
    profiles = t.admin_profiles
    conditions = [logs.c.masjid_id == masjid_id]
    if entity_type:
        conditions.append(logs.c.entity_type == entity_type)

    total = conn.execute(select(func.count()).select_from(logs).where(*conditions)).scalar_one()
    rows = conn.execute(
        select(logs, profiles.c.email.label("actor_email"))
        .select_from(logs.outerjoin(profiles, profiles.c.auth_user_id == logs.c.actor_auth_user_id))
        .where(*conditions)
        .order_by(logs.c.created_at.desc(), logs.c.entity_id, logs.c.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return AuditLogListOut(
        items=[AuditLogOut.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )
