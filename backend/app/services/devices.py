"""Push registration for an app installation.

A row holds an anonymous installation identifier and a push token. It holds no
name, account, location or prayer activity.
"""

from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import Connection, and_, delete, or_, select, update

from app.db import tables as t
from app.schemas.public import DeviceRegistrationIn, DeviceRegistrationOut

_ALLOWED_PERMISSIONS = ("granted", "provisional")

# How long a device row is kept once it is no longer needed.
# A row with push off (muted, permission removed, or the token reported dead).
PUSH_OFF_RETENTION = timedelta(days=30)
# Any row whose app has not checked in. The app re-registers about every 30
# days when it is opened with push on, so an installation in use is not removed.
UNSEEN_RETENTION = timedelta(days=365)


def purge_stale_devices(conn: Connection, masjid_id: UUID, now: datetime) -> int:
    """Deletes device rows that are past their retention period. Returns how many."""
    devices = t.notification_devices
    result = conn.execute(
        delete(devices).where(
            devices.c.masjid_id == masjid_id,
            or_(
                and_(
                    devices.c.push_enabled.is_(False),
                    devices.c.updated_at < now - PUSH_OFF_RETENTION,
                ),
                devices.c.last_seen_at < now - UNSEEN_RETENTION,
            ),
        )
    )
    return result.rowcount


def register_device(
    conn: Connection,
    masjid_id: UUID,
    installation_id: UUID,
    body: DeviceRegistrationIn,
    now: datetime,
) -> DeviceRegistrationOut:
    devices = t.notification_devices
    # There is no background job: old rows are cleared whenever a device checks in.
    purge_stale_devices(conn, masjid_id, now)

    # Push is only on when the worshipper has not muted alerts, iOS permission
    # is granted, and there is a token to send to.
    push_enabled = (
        body.push_enabled
        and body.push_token is not None
        and body.notification_permission_status in _ALLOWED_PERMISSIONS
    )

    if body.push_token is not None:
        # A token belongs to one installation. After a reinstall the same token
        # can arrive under a new installation id, so release it from the old row.
        conn.execute(
            update(devices)
            .where(
                devices.c.push_token == body.push_token,
                devices.c.user_installation_id != installation_id,
            )
            .values(push_token=None, push_enabled=False, updated_at=now)
        )

    values = {
        "push_token": body.push_token,
        "app_version": body.app_version,
        "notification_permission_status": body.notification_permission_status,
        "push_enabled": push_enabled,
        "last_seen_at": now,
        "updated_at": now,
    }
    existing = conn.execute(
        select(devices.c.id).where(devices.c.user_installation_id == installation_id)
    ).first()
    if existing is None:
        conn.execute(
            devices.insert().values(
                id=uuid4(),
                masjid_id=masjid_id,
                user_installation_id=installation_id,
                platform="ios",
                created_at=now,
                **values,
            )
        )
    else:
        conn.execute(update(devices).where(devices.c.id == existing.id).values(**values))
    return DeviceRegistrationOut(installation_id=installation_id, push_enabled=push_enabled)
