"""Administrator operations on announcements and Islamic/masjid events."""

from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, Row, func, select

from app.core.errors import bad_request, not_found, permission_denied
from app.db import tables as t
from app.schemas.admin import (
    AdminAnnouncementListOut,
    AdminAnnouncementOut,
    AdminEventListOut,
    AdminEventOut,
    AnnouncementCreateIn,
    AnnouncementUpdateIn,
    EventCreateIn,
    EventUpdateIn,
)
from app.services.audit import write_audit
from app.services.context import CONTENT_PUBLISH, AdminContext

ANNOUNCEMENT = "announcement"
EVENT = "islamic_event"


def _require_can_change_published(admin: AdminContext, row: Row[Any]) -> None:
    """Editing a published item changes what worshippers see, so it needs publish rights."""
    if row.is_published and not admin.can(CONTENT_PUBLISH):
        raise permission_denied(
            "This item is already published. Only an admin or owner can change it."
        )


# ---------------------------------------------------------------- announcements


def _announcement_row(conn: Connection, admin: AdminContext, announcement_id: UUID) -> Row[Any]:
    a = t.announcements
    row = conn.execute(
        select(a).where(
            a.c.id == announcement_id, a.c.masjid_id == admin.masjid_id, a.c.archived_at.is_(None)
        )
    ).first()
    if row is None:
        raise not_found("Announcement not found.")
    return row


def list_announcements(
    conn: Connection, admin: AdminContext, *, limit: int, offset: int
) -> AdminAnnouncementListOut:
    a = t.announcements
    conditions = (a.c.masjid_id == admin.masjid_id, a.c.archived_at.is_(None))
    total = conn.execute(select(func.count()).select_from(a).where(*conditions)).scalar_one()
    rows = conn.execute(
        select(a)
        .where(*conditions)
        .order_by(a.c.created_at.desc(), a.c.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return AdminAnnouncementListOut(
        items=[AdminAnnouncementOut.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def create_announcement(
    conn: Connection, admin: AdminContext, body: AnnouncementCreateIn
) -> AdminAnnouncementOut:
    new_id = uuid4()
    conn.execute(
        t.announcements.insert().values(
            id=new_id,
            masjid_id=admin.masjid_id,
            is_published=False,
            send_push=False,
            created_by=admin.auth_user_id,
            updated_by=admin.auth_user_id,
            created_at=admin.now,
            updated_at=admin.now,
            **body.model_dump(),
        )
    )
    row = _announcement_row(conn, admin, new_id)
    write_audit(
        conn,
        admin,
        entity_type=ANNOUNCEMENT,
        entity_id=str(new_id),
        action="create",
        before=None,
        after=row._mapping,
    )
    return AdminAnnouncementOut.model_validate(row)


def update_announcement(
    conn: Connection, admin: AdminContext, announcement_id: UUID, body: AnnouncementUpdateIn
) -> AdminAnnouncementOut:
    before = _announcement_row(conn, admin, announcement_id)
    _require_can_change_published(admin, before)
    changes = body.model_dump(exclude_unset=True)
    for required in ("title", "body"):
        if required in changes and changes[required] is None:
            raise bad_request("validation_error", f"The {required} cannot be empty.")
    publish_at = changes.get("publish_at", before.publish_at)
    expires_at = changes.get("expires_at", before.expires_at)
    for value in (changes.get("publish_at"), changes.get("expires_at")):
        if value is not None and value.tzinfo is None:
            raise bad_request(
                "validation_error", "Date and time values must include a timezone offset."
            )
    if publish_at and expires_at and expires_at <= publish_at:
        raise bad_request("validation_error", "The expiry time must be after the publish time.")
    if not changes:
        return AdminAnnouncementOut.model_validate(before)

    a = t.announcements
    conn.execute(
        a.update()
        .where(a.c.id == announcement_id)
        .values(**changes, updated_by=admin.auth_user_id, updated_at=admin.now)
    )
    after = _announcement_row(conn, admin, announcement_id)
    write_audit(
        conn,
        admin,
        entity_type=ANNOUNCEMENT,
        entity_id=str(announcement_id),
        action="update",
        before=before._mapping,
        after=after._mapping,
    )
    return AdminAnnouncementOut.model_validate(after)


def publish_announcement(
    conn: Connection, admin: AdminContext, announcement_id: UUID, *, send_push: bool
) -> tuple[AdminAnnouncementOut, bool, bool]:
    """Returns the announcement, whether anything changed, and whether to send a push now.

    A push is requested at most once per announcement, so a repeated publish
    request never notifies worshippers twice.
    """
    before = _announcement_row(conn, admin, announcement_id)
    wants_push = send_push and before.push_sent_at is None
    if before.is_published and not wants_push:
        return AdminAnnouncementOut.model_validate(before), False, False

    values: dict[str, Any] = {
        "is_published": True,
        "updated_by": admin.auth_user_id,
        "updated_at": admin.now,
    }
    if wants_push:
        values["send_push"] = True
        values["push_sent_at"] = admin.now
    a = t.announcements
    conn.execute(a.update().where(a.c.id == announcement_id).values(**values))
    after = _announcement_row(conn, admin, announcement_id)
    write_audit(
        conn,
        admin,
        entity_type=ANNOUNCEMENT,
        entity_id=str(announcement_id),
        action="publish",
        before=before._mapping,
        after=after._mapping,
    )
    return AdminAnnouncementOut.model_validate(after), True, wants_push


def unpublish_announcement(
    conn: Connection, admin: AdminContext, announcement_id: UUID
) -> AdminAnnouncementOut:
    before = _announcement_row(conn, admin, announcement_id)
    if not before.is_published:
        return AdminAnnouncementOut.model_validate(before)
    a = t.announcements
    conn.execute(
        a.update()
        .where(a.c.id == announcement_id)
        .values(is_published=False, updated_by=admin.auth_user_id, updated_at=admin.now)
    )
    after = _announcement_row(conn, admin, announcement_id)
    write_audit(
        conn,
        admin,
        entity_type=ANNOUNCEMENT,
        entity_id=str(announcement_id),
        action="unpublish",
        before=before._mapping,
        after=after._mapping,
    )
    return AdminAnnouncementOut.model_validate(after)


def archive_announcement(conn: Connection, admin: AdminContext, announcement_id: UUID) -> None:
    """Archived announcements disappear from the app but stay in the database for the record."""
    before = _announcement_row(conn, admin, announcement_id)
    _require_can_change_published(admin, before)
    a = t.announcements
    conn.execute(
        a.update()
        .where(a.c.id == announcement_id)
        .values(
            is_published=False,
            archived_at=admin.now,
            updated_by=admin.auth_user_id,
            updated_at=admin.now,
        )
    )
    write_audit(
        conn,
        admin,
        entity_type=ANNOUNCEMENT,
        entity_id=str(announcement_id),
        action="delete",
        before=before._mapping,
        after=None,
    )


# ---------------------------------------------------------------- events


def _event_row(conn: Connection, admin: AdminContext, event_id: UUID) -> Row[Any]:
    e = t.islamic_events
    row = conn.execute(
        select(e).where(
            e.c.id == event_id, e.c.masjid_id == admin.masjid_id, e.c.archived_at.is_(None)
        )
    ).first()
    if row is None:
        raise not_found("Event not found.")
    return row


def list_events(conn: Connection, admin: AdminContext) -> AdminEventListOut:
    e = t.islamic_events
    rows = conn.execute(
        select(e)
        .where(e.c.masjid_id == admin.masjid_id, e.c.archived_at.is_(None))
        .order_by(e.c.updated_at.desc(), e.c.id)
    ).all()
    return AdminEventListOut(items=[AdminEventOut.model_validate(row) for row in rows])


def create_event(conn: Connection, admin: AdminContext, body: EventCreateIn) -> AdminEventOut:
    new_id = uuid4()
    conn.execute(
        t.islamic_events.insert().values(
            id=new_id,
            masjid_id=admin.masjid_id,
            is_published=False,
            created_by=admin.auth_user_id,
            updated_by=admin.auth_user_id,
            created_at=admin.now,
            updated_at=admin.now,
            **body.model_dump(),
        )
    )
    row = _event_row(conn, admin, new_id)
    write_audit(
        conn,
        admin,
        entity_type=EVENT,
        entity_id=str(new_id),
        action="create",
        before=None,
        after=row._mapping,
    )
    return AdminEventOut.model_validate(row)


def update_event(
    conn: Connection, admin: AdminContext, event_id: UUID, body: EventUpdateIn
) -> AdminEventOut:
    before = _event_row(conn, admin, event_id)
    _require_can_change_published(admin, before)
    changes = body.model_dump(exclude_unset=True)
    if "title" in changes and changes["title"] is None:
        raise bad_request("validation_error", "The title cannot be empty.")
    if "category" in changes and changes["category"] is None:
        raise bad_request(
            "validation_error", "Choose whether this is an Islamic or a masjid event."
        )
    if not changes:
        return AdminEventOut.model_validate(before)

    merged = {**before._mapping, **changes}
    # Re-check the "one kind of date" rule on the merged result by reusing the create schema.
    try:
        EventCreateIn(
            title=merged["title"],
            category=merged["category"],
            description=merged["description"],
            recommended_acts=merged["recommended_acts"],
            gregorian_date=merged["gregorian_date"],
            hijri_month=merged["hijri_month"],
            hijri_day=merged["hijri_day"],
        )
    except ValueError as error:
        raise bad_request(
            "validation_error",
            "Give either a Gregorian date or a Hijri month and day, not both.",
        ) from error

    e = t.islamic_events
    conn.execute(
        e.update()
        .where(e.c.id == event_id)
        .values(**changes, updated_by=admin.auth_user_id, updated_at=admin.now)
    )
    after = _event_row(conn, admin, event_id)
    write_audit(
        conn,
        admin,
        entity_type=EVENT,
        entity_id=str(event_id),
        action="update",
        before=before._mapping,
        after=after._mapping,
    )
    return AdminEventOut.model_validate(after)


def set_event_published(
    conn: Connection, admin: AdminContext, event_id: UUID, *, published: bool
) -> AdminEventOut:
    before = _event_row(conn, admin, event_id)
    if before.is_published == published:
        return AdminEventOut.model_validate(before)
    e = t.islamic_events
    conn.execute(
        e.update()
        .where(e.c.id == event_id)
        .values(is_published=published, updated_by=admin.auth_user_id, updated_at=admin.now)
    )
    after = _event_row(conn, admin, event_id)
    write_audit(
        conn,
        admin,
        entity_type=EVENT,
        entity_id=str(event_id),
        action="publish" if published else "unpublish",
        before=before._mapping,
        after=after._mapping,
    )
    return AdminEventOut.model_validate(after)


def archive_event(conn: Connection, admin: AdminContext, event_id: UUID) -> None:
    before = _event_row(conn, admin, event_id)
    _require_can_change_published(admin, before)
    e = t.islamic_events
    conn.execute(
        e.update()
        .where(e.c.id == event_id)
        .values(
            is_published=False,
            archived_at=admin.now,
            updated_by=admin.auth_user_id,
            updated_at=admin.now,
        )
    )
    write_audit(
        conn,
        admin,
        entity_type=EVENT,
        entity_id=str(event_id),
        action="delete",
        before=before._mapping,
        after=None,
    )
