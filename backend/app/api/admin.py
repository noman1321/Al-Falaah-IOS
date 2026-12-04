"""Administrator endpoints.

Every route depends on `get_admin` (directly or through `require`), which
verifies the token and loads the caller's role from the database. Every change
writes an audit record in the same transaction as the change itself.
"""

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Response

from app.api.deps import (
    get_admin,
    get_auth_admin_client,
    get_database,
    get_push_sender,
    require,
)
from app.db.engine import Database
from app.schemas.admin import (
    AdminAnnouncementListOut,
    AdminAnnouncementOut,
    AdminEventListOut,
    AdminEventOut,
    AdminHijriOut,
    AdminJumaEntryOut,
    AdminJumaListOut,
    AdminMeOut,
    AdminPeriodsDayOut,
    AdminRamadanOut,
    AdminScheduleDayOut,
    AdminUserCreateIn,
    AdminUserListOut,
    AdminUserOut,
    AdminUserUpdateIn,
    AnnouncementCreateIn,
    AnnouncementPublishIn,
    AnnouncementPublishOut,
    AnnouncementUpdateIn,
    AppSettingsUpdateIn,
    AuditLogListOut,
    ConfirmIn,
    EventCreateIn,
    EventUpdateIn,
    HijriOverrideIn,
    HijriSettingsIn,
    JumaDraftIn,
    MasjidUpdateIn,
    PeriodsDraftIn,
    PeriodsRangeDraftIn,
    PublishRangeIn,
    PublishResultOut,
    PublishScheduleIn,
    RamadanScheduleDraftIn,
    RamadanSettingsIn,
    RangeSaveResultOut,
    ScheduleDraftIn,
    ScheduleRangeDraftIn,
)
from app.schemas.public import PublicConfigOut
from app.services import (
    admin_content,
    admin_schedule,
    admin_settings,
    admin_users,
    audit,
    public_content,
)
from app.services.auth_admin import AuthAdminClient
from app.services.context import (
    AUDIT_READ,
    CONTENT_EDIT,
    CONTENT_PUBLISH,
    SETTINGS_MANAGE,
    USERS_MANAGE,
    AdminContext,
)
from app.services.push import PushMessage, PushSender, dispatch_push

router = APIRouter(prefix="/admin", tags=["admin"])

Db = Annotated[Database, Depends(get_database)]
Push = Annotated[PushSender, Depends(get_push_sender)]
AnyAdmin = Annotated[AdminContext, Depends(get_admin)]
Editor = Annotated[AdminContext, Depends(require(CONTENT_EDIT))]
Publisher = Annotated[AdminContext, Depends(require(CONTENT_PUBLISH))]
SettingsManager = Annotated[AdminContext, Depends(require(SETTINGS_MANAGE))]
AuditReader = Annotated[AdminContext, Depends(require(AUDIT_READ))]
UserManager = Annotated[AdminContext, Depends(require(USERS_MANAGE))]

TIMINGS_PUSH = PushMessage(
    title="Prayer timings updated",
    body="The masjid has updated its prayer timings. Open the app to see the latest.",
    data={"screen": "namaz"},
)


def _queue_push(
    tasks: BackgroundTasks,
    database: Database,
    sender: PushSender,
    admin: AdminContext,
    message: PushMessage,
) -> None:
    # Queued only after the transaction has committed, so a failed publish never notifies.
    tasks.add_task(dispatch_push, database, sender, admin.masjid_id, message)


# ---------------------------------------------------------------- identity


@router.get("/me", response_model=AdminMeOut)
def get_me(admin: AnyAdmin, database: Db) -> AdminMeOut:
    with database.transaction() as conn:
        masjid = public_content.get_masjid_row(conn, admin.masjid_id)
    return AdminMeOut(
        auth_user_id=admin.auth_user_id,
        email=admin.email,
        role=admin.role,
        masjid_id=admin.masjid_id,
        masjid_name=masjid.name,
        capabilities=sorted(admin.capabilities),
    )


# ---------------------------------------------------------------- prayer schedule
# Range routes are declared before the "{day}" routes so "range" is not read as a date.


@router.put("/schedule/range", response_model=RangeSaveResultOut)
def put_schedule_range(
    body: ScheduleRangeDraftIn, admin: Editor, database: Db
) -> RangeSaveResultOut:
    with database.transaction() as conn:
        saved = admin_schedule.save_schedule_range(
            conn, admin, body.from_date, body.to_date, body.prayers
        )
    return RangeSaveResultOut(saved_dates=saved)


@router.post("/schedule/range/publish", response_model=PublishResultOut)
def publish_schedule_range(
    body: PublishRangeIn, admin: Publisher, database: Db, sender: Push, tasks: BackgroundTasks
) -> PublishResultOut:
    with database.transaction() as conn:
        published = admin_schedule.publish_schedule_range(conn, admin, body.from_date, body.to_date)
    notify = bool(published) and body.notify_worshippers
    if notify:
        _queue_push(tasks, database, sender, admin, TIMINGS_PUSH)
    return PublishResultOut(
        changed=bool(published), published_dates=published, push_requested=notify
    )


@router.get("/schedule/{day}", response_model=AdminScheduleDayOut)
def get_schedule_day(day: date, admin: AnyAdmin, database: Db) -> AdminScheduleDayOut:
    with database.transaction() as conn:
        return admin_schedule.get_schedule_day(conn, admin, day)


@router.put("/schedule/{day}", response_model=AdminScheduleDayOut)
def put_schedule_day(
    day: date, body: ScheduleDraftIn, admin: Editor, database: Db
) -> AdminScheduleDayOut:
    with database.transaction() as conn:
        admin_schedule.save_schedule_draft(conn, admin, day, body.prayers)
        return admin_schedule.get_schedule_day(conn, admin, day)


@router.post("/schedule/{day}/publish", response_model=PublishResultOut)
def publish_schedule_day(
    day: date,
    body: PublishScheduleIn,
    admin: Publisher,
    database: Db,
    sender: Push,
    tasks: BackgroundTasks,
) -> PublishResultOut:
    with database.transaction() as conn:
        changed = admin_schedule.publish_schedule_day(conn, admin, day)
    notify = changed and body.notify_worshippers
    if notify:
        _queue_push(tasks, database, sender, admin, TIMINGS_PUSH)
    return PublishResultOut(
        changed=changed, published_dates=[day] if changed else [], push_requested=notify
    )


# ---------------------------------------------------------------- juma


@router.get("/juma", response_model=AdminJumaListOut)
def list_juma(admin: AnyAdmin, database: Db) -> AdminJumaListOut:
    with database.transaction() as conn:
        return admin_schedule.list_juma(conn, admin)


@router.put("/juma/{effective_date}", response_model=AdminJumaEntryOut)
def put_juma(
    effective_date: date, body: JumaDraftIn, admin: Editor, database: Db
) -> AdminJumaEntryOut:
    with database.transaction() as conn:
        admin_schedule.save_juma_draft(conn, admin, effective_date, body)
        return admin_schedule.get_juma_entry(conn, admin, effective_date)


@router.post("/juma/{effective_date}/publish", response_model=PublishResultOut)
def publish_juma(
    effective_date: date,
    body: PublishScheduleIn,
    admin: Publisher,
    database: Db,
    sender: Push,
    tasks: BackgroundTasks,
) -> PublishResultOut:
    with database.transaction() as conn:
        changed = admin_schedule.publish_juma(conn, admin, effective_date)
    notify = changed and body.notify_worshippers
    if notify:
        _queue_push(tasks, database, sender, admin, TIMINGS_PUSH)
    return PublishResultOut(
        changed=changed, published_dates=[effective_date] if changed else [], push_requested=notify
    )


@router.delete("/juma/{effective_date}", status_code=204)
def delete_juma(effective_date: date, admin: Publisher, database: Db) -> Response:
    with database.transaction() as conn:
        admin_schedule.delete_juma(conn, admin, effective_date)
    return Response(status_code=204)


# ---------------------------------------------------------------- prayer periods


@router.put("/prayer-periods/range", response_model=RangeSaveResultOut)
def put_periods_range(body: PeriodsRangeDraftIn, admin: Editor, database: Db) -> RangeSaveResultOut:
    with database.transaction() as conn:
        saved = admin_schedule.save_periods_range(
            conn, admin, body.from_date, body.to_date, body.periods
        )
    return RangeSaveResultOut(saved_dates=saved)


@router.post("/prayer-periods/range/publish", response_model=PublishResultOut)
def publish_periods_range(body: PublishRangeIn, admin: Publisher, database: Db) -> PublishResultOut:
    with database.transaction() as conn:
        published = admin_schedule.publish_periods_range(conn, admin, body.from_date, body.to_date)
    return PublishResultOut(changed=bool(published), published_dates=published)


@router.get("/prayer-periods/{day}", response_model=AdminPeriodsDayOut)
def get_periods_day(day: date, admin: AnyAdmin, database: Db) -> AdminPeriodsDayOut:
    with database.transaction() as conn:
        return admin_schedule.get_periods_day(conn, admin, day)


@router.put("/prayer-periods/{day}", response_model=AdminPeriodsDayOut)
def put_periods_day(
    day: date, body: PeriodsDraftIn, admin: Editor, database: Db
) -> AdminPeriodsDayOut:
    with database.transaction() as conn:
        admin_schedule.save_periods_draft(conn, admin, day, body.periods)
        return admin_schedule.get_periods_day(conn, admin, day)


@router.post("/prayer-periods/{day}/publish", response_model=PublishResultOut)
def publish_periods_day(
    day: date, body: ConfirmIn, admin: Publisher, database: Db
) -> PublishResultOut:
    with database.transaction() as conn:
        changed = admin_schedule.publish_periods_day(conn, admin, day)
    return PublishResultOut(changed=changed, published_dates=[day] if changed else [])


@router.delete("/prayer-periods/{day}", status_code=204)
def delete_periods_day(day: date, admin: Publisher, database: Db) -> Response:
    with database.transaction() as conn:
        admin_schedule.delete_periods_day(conn, admin, day)
    return Response(status_code=204)


# ---------------------------------------------------------------- hijri


@router.get("/hijri", response_model=AdminHijriOut)
def get_hijri(admin: AnyAdmin, database: Db) -> AdminHijriOut:
    with database.transaction() as conn:
        return admin_settings.get_hijri_admin(conn, admin)


@router.put("/hijri-settings", response_model=AdminHijriOut)
def put_hijri_settings(
    body: HijriSettingsIn, admin: SettingsManager, database: Db
) -> AdminHijriOut:
    with database.transaction() as conn:
        admin_settings.save_hijri_settings(conn, admin, body)
        return admin_settings.get_hijri_admin(conn, admin)


@router.put("/hijri-overrides/{gregorian_date}", response_model=AdminHijriOut)
def put_hijri_override(
    gregorian_date: date, body: HijriOverrideIn, admin: SettingsManager, database: Db
) -> AdminHijriOut:
    with database.transaction() as conn:
        admin_settings.save_hijri_override(conn, admin, gregorian_date, body)
        return admin_settings.get_hijri_admin(conn, admin)


@router.delete("/hijri-overrides/{gregorian_date}", status_code=204)
def delete_hijri_override(gregorian_date: date, admin: SettingsManager, database: Db) -> Response:
    with database.transaction() as conn:
        admin_settings.delete_hijri_override(conn, admin, gregorian_date)
    return Response(status_code=204)


# ---------------------------------------------------------------- events


@router.get("/events", response_model=AdminEventListOut)
def list_events(admin: AnyAdmin, database: Db) -> AdminEventListOut:
    with database.transaction() as conn:
        return admin_content.list_events(conn, admin)


@router.post("/events", response_model=AdminEventOut, status_code=201)
def create_event(body: EventCreateIn, admin: Editor, database: Db) -> AdminEventOut:
    with database.transaction() as conn:
        return admin_content.create_event(conn, admin, body)


@router.patch("/events/{event_id}", response_model=AdminEventOut)
def update_event(event_id: UUID, body: EventUpdateIn, admin: Editor, database: Db) -> AdminEventOut:
    with database.transaction() as conn:
        return admin_content.update_event(conn, admin, event_id, body)


@router.post("/events/{event_id}/publish", response_model=AdminEventOut)
def publish_event(event_id: UUID, body: ConfirmIn, admin: Publisher, database: Db) -> AdminEventOut:
    with database.transaction() as conn:
        return admin_content.set_event_published(conn, admin, event_id, published=True)


@router.post("/events/{event_id}/unpublish", response_model=AdminEventOut)
def unpublish_event(event_id: UUID, admin: Publisher, database: Db) -> AdminEventOut:
    with database.transaction() as conn:
        return admin_content.set_event_published(conn, admin, event_id, published=False)


@router.delete("/events/{event_id}", status_code=204)
def delete_event(event_id: UUID, admin: Editor, database: Db) -> Response:
    with database.transaction() as conn:
        admin_content.archive_event(conn, admin, event_id)
    return Response(status_code=204)


# ---------------------------------------------------------------- announcements


@router.get("/announcements", response_model=AdminAnnouncementListOut)
def list_announcements(
    admin: AnyAdmin,
    database: Db,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=10_000)] = 0,
) -> AdminAnnouncementListOut:
    with database.transaction() as conn:
        return admin_content.list_announcements(conn, admin, limit=limit, offset=offset)


@router.post("/announcements", response_model=AdminAnnouncementOut, status_code=201)
def create_announcement(
    body: AnnouncementCreateIn, admin: Editor, database: Db
) -> AdminAnnouncementOut:
    with database.transaction() as conn:
        return admin_content.create_announcement(conn, admin, body)


@router.patch("/announcements/{announcement_id}", response_model=AdminAnnouncementOut)
def update_announcement(
    announcement_id: UUID, body: AnnouncementUpdateIn, admin: Editor, database: Db
) -> AdminAnnouncementOut:
    with database.transaction() as conn:
        return admin_content.update_announcement(conn, admin, announcement_id, body)


@router.post("/announcements/{announcement_id}/publish", response_model=AnnouncementPublishOut)
def publish_announcement(
    announcement_id: UUID,
    body: AnnouncementPublishIn,
    admin: Publisher,
    database: Db,
    sender: Push,
    tasks: BackgroundTasks,
) -> AnnouncementPublishOut:
    with database.transaction() as conn:
        announcement, changed, push_now = admin_content.publish_announcement(
            conn, admin, announcement_id, send_push=body.send_push
        )
    if push_now:
        message = PushMessage(
            title=announcement.title,
            body=announcement.body[:240],
            data={"screen": "announcements", "announcement_id": str(announcement.id)},
        )
        _queue_push(tasks, database, sender, admin, message)
    return AnnouncementPublishOut(
        announcement=announcement, changed=changed, push_requested=push_now
    )


@router.post("/announcements/{announcement_id}/unpublish", response_model=AdminAnnouncementOut)
def unpublish_announcement(
    announcement_id: UUID, admin: Publisher, database: Db
) -> AdminAnnouncementOut:
    with database.transaction() as conn:
        return admin_content.unpublish_announcement(conn, admin, announcement_id)


@router.delete("/announcements/{announcement_id}", status_code=204)
def delete_announcement(announcement_id: UUID, admin: Editor, database: Db) -> Response:
    with database.transaction() as conn:
        admin_content.archive_announcement(conn, admin, announcement_id)
    return Response(status_code=204)


# ---------------------------------------------------------------- ramadan


@router.get("/ramadan", response_model=AdminRamadanOut)
def get_ramadan(admin: AnyAdmin, database: Db) -> AdminRamadanOut:
    with database.transaction() as conn:
        return admin_schedule.get_ramadan_admin(conn, admin)


@router.put("/ramadan/settings", response_model=AdminRamadanOut)
def put_ramadan_settings(
    body: RamadanSettingsIn, admin: SettingsManager, database: Db
) -> AdminRamadanOut:
    with database.transaction() as conn:
        admin_schedule.save_ramadan_settings(conn, admin, body)
        return admin_schedule.get_ramadan_admin(conn, admin)


@router.put("/ramadan/schedule", response_model=AdminRamadanOut)
def put_ramadan_schedule(
    body: RamadanScheduleDraftIn, admin: Editor, database: Db
) -> AdminRamadanOut:
    with database.transaction() as conn:
        admin_schedule.save_ramadan_draft(conn, admin, body)
        return admin_schedule.get_ramadan_admin(conn, admin)


@router.post("/ramadan/schedule/publish", response_model=PublishResultOut)
def publish_ramadan_schedule(body: ConfirmIn, admin: Publisher, database: Db) -> PublishResultOut:
    with database.transaction() as conn:
        published = admin_schedule.publish_ramadan(conn, admin)
    return PublishResultOut(changed=bool(published), published_dates=published)


# ---------------------------------------------------------------- masjid and app settings


@router.put("/masjid", response_model=PublicConfigOut)
def put_masjid(body: MasjidUpdateIn, admin: SettingsManager, database: Db) -> PublicConfigOut:
    with database.transaction() as conn:
        admin_settings.update_masjid(conn, admin, body)
        return public_content.get_public_config(conn, admin.masjid_id, admin.now)


@router.put("/app-settings", response_model=PublicConfigOut)
def put_app_settings(
    body: AppSettingsUpdateIn, admin: SettingsManager, database: Db
) -> PublicConfigOut:
    with database.transaction() as conn:
        admin_settings.update_app_settings(conn, admin, body)
        return public_content.get_public_config(conn, admin.masjid_id, admin.now)


# ---------------------------------------------------------------- users (owner only)


@router.get("/users", response_model=AdminUserListOut)
def list_users(admin: UserManager, database: Db) -> AdminUserListOut:
    with database.transaction() as conn:
        return admin_users.list_users(conn, admin)


@router.post("/users", response_model=AdminUserOut, status_code=201)
def create_user(
    body: AdminUserCreateIn,
    admin: UserManager,
    database: Db,
    auth_client: Annotated[AuthAdminClient, Depends(get_auth_admin_client)],
) -> AdminUserOut:
    with database.transaction() as conn:
        return admin_users.create_user(conn, admin, body, auth_client)


@router.patch("/users/{profile_id}", response_model=AdminUserOut)
def update_user(
    profile_id: UUID, body: AdminUserUpdateIn, admin: UserManager, database: Db
) -> AdminUserOut:
    with database.transaction() as conn:
        return admin_users.update_user(conn, admin, profile_id, body)


# ---------------------------------------------------------------- audit log


@router.get("/audit-logs", response_model=AuditLogListOut)
def list_audit_logs(
    admin: AuditReader,
    database: Db,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    entity_type: Annotated[str | None, Query(max_length=64)] = None,
) -> AuditLogListOut:
    with database.transaction() as conn:
        return audit.list_audit_logs(
            conn, admin.masjid_id, limit=limit, offset=offset, entity_type=entity_type
        )
