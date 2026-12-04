"""Database schema.

This metadata is the single definition of the tables. The SQL migration in
`database/migrations/0001_schema.sql` is generated from it, and the tests run
the same definitions on SQLite.

Draft and published values are separate rows (see the `status` column in each
unique constraint). Editing therefore never changes what worshippers see until
the committee publishes.
"""

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    Float,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    SmallInteger,
    String,
    Table,
    Text,
    Time,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB

from app.db.types import UtcDateTime

PRAYER_NAMES = ("fajr", "dhuhr", "asr", "maghrib", "isha")
PERIOD_NAMES = ("tulu", "zawaal", "gurub", "ishraq", "tahajjud")
ROLES = ("owner", "admin", "editor")
STATUSES = ("draft", "published")
AUDIT_ACTIONS = ("create", "update", "publish", "unpublish", "delete")
# An Islamic date in the calendar, or something the masjid itself is holding.
EVENT_CATEGORIES = ("islamic", "masjid")

metadata = MetaData(
    naming_convention={
        "ix": "ix_%(table_name)s_%(column_0_N_name)s",
        "uq": "uq_%(table_name)s_%(column_0_N_name)s",
        "ck": "ck_%(table_name)s_%(constraint_name)s",
        "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
        "pk": "pk_%(table_name)s",
    }
)

JsonType = JSON().with_variant(JSONB(), "postgresql")


def _in(column: str, values: tuple[str, ...]) -> str:
    quoted = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({quoted})"


def _id() -> Column:
    return Column("id", Uuid, primary_key=True)


def _masjid_fk(**kwargs: object) -> Column:
    return Column("masjid_id", Uuid, ForeignKey("masjids.id"), nullable=False, **kwargs)


def _created_at() -> Column:
    return Column("created_at", UtcDateTime(), nullable=False, server_default=func.now())


def _updated_at() -> Column:
    return Column("updated_at", UtcDateTime(), nullable=False, server_default=func.now())


def _status() -> Column:
    return Column("status", String(16), nullable=False)


masjids = Table(
    "masjids",
    metadata,
    _id(),
    Column("name", String(200), nullable=False),
    Column("slug", String(100), nullable=False, unique=True),
    Column("timezone", String(64), nullable=False, server_default="Asia/Kolkata"),
    Column("address", Text),
    Column("latitude", Float),
    Column("longitude", Float),
    Column("history_text", Text),
    Column("phone", String(50)),
    Column("email", String(254)),
    Column("website_url", String(500)),
    Column("youtube_url", String(500)),
    Column("instagram_url", String(500)),
    Column("logo_storage_path", String(500)),
    Column("is_active", Boolean, nullable=False, server_default="true"),
    _created_at(),
    _updated_at(),
)

admin_profiles = Table(
    "admin_profiles",
    metadata,
    _id(),
    Column("auth_user_id", Uuid, nullable=False, unique=True),
    _masjid_fk(),
    Column("email", String(254), nullable=False),
    Column("role", String(16), nullable=False),
    Column("is_active", Boolean, nullable=False, server_default="true"),
    _created_at(),
    _updated_at(),
    CheckConstraint(_in("role", ROLES), name="role"),
)

prayer_timings = Table(
    "prayer_timings",
    metadata,
    _id(),
    _masjid_fk(),
    Column("prayer_date", Date, nullable=False),
    Column("prayer_name", String(16), nullable=False),
    Column("azaan_time", Time),
    Column("jamaat_time", Time),
    Column("qaza_time", Time),
    _status(),
    Column("published_at", UtcDateTime()),
    Column("updated_by", Uuid, nullable=False),
    _created_at(),
    _updated_at(),
    UniqueConstraint("masjid_id", "prayer_date", "prayer_name", "status"),
    CheckConstraint(_in("prayer_name", PRAYER_NAMES), name="prayer_name"),
    CheckConstraint(_in("status", STATUSES), name="status"),
    Index("ix_prayer_timings_lookup", "masjid_id", "status", "prayer_date"),
)

juma_timings = Table(
    "juma_timings",
    metadata,
    _id(),
    _masjid_fk(),
    Column("effective_date", Date, nullable=False),
    Column("slot_number", SmallInteger, nullable=False),
    Column("azaan_time", Time),
    Column("jamaat_time", Time, nullable=False),
    _status(),
    Column("published_at", UtcDateTime()),
    Column("updated_by", Uuid, nullable=False),
    _created_at(),
    _updated_at(),
    UniqueConstraint("masjid_id", "effective_date", "slot_number", "status"),
    CheckConstraint("slot_number IN (1, 2)", name="slot_number"),
    CheckConstraint(_in("status", STATUSES), name="status"),
    Index("ix_juma_timings_lookup", "masjid_id", "status", "effective_date"),
)

prayer_periods = Table(
    "prayer_periods",
    metadata,
    _id(),
    _masjid_fk(),
    Column("period_date", Date, nullable=False),
    Column("period_name", String(16), nullable=False),
    Column("start_time", Time, nullable=False),
    Column("end_time", Time),
    Column("description", Text),
    _status(),
    Column("published_at", UtcDateTime()),
    Column("updated_by", Uuid, nullable=False),
    _created_at(),
    _updated_at(),
    UniqueConstraint("masjid_id", "period_date", "period_name", "status"),
    CheckConstraint(_in("period_name", PERIOD_NAMES), name="period_name"),
    CheckConstraint(_in("status", STATUSES), name="status"),
    Index("ix_prayer_periods_lookup", "masjid_id", "status", "period_date"),
)

announcements = Table(
    "announcements",
    metadata,
    _id(),
    _masjid_fk(),
    Column("title", String(200), nullable=False),
    Column("body", Text, nullable=False),
    Column("category", String(50)),
    Column("publish_at", UtcDateTime()),
    Column("expires_at", UtcDateTime()),
    Column("is_published", Boolean, nullable=False, server_default="false"),
    Column("send_push", Boolean, nullable=False, server_default="false"),
    Column("push_sent_at", UtcDateTime()),
    Column("archived_at", UtcDateTime()),
    Column("created_by", Uuid, nullable=False),
    Column("updated_by", Uuid, nullable=False),
    _created_at(),
    _updated_at(),
    Index("ix_announcements_lookup", "masjid_id", "is_published", "publish_at"),
)

islamic_events = Table(
    "islamic_events",
    metadata,
    _id(),
    _masjid_fk(),
    Column("title", String(200), nullable=False),
    Column("category", String(16), nullable=False, server_default="islamic"),
    Column("description", Text),
    Column("recommended_acts", Text),
    Column("hijri_month", SmallInteger),
    Column("hijri_day", SmallInteger),
    Column("gregorian_date", Date),
    Column("is_published", Boolean, nullable=False, server_default="false"),
    Column("archived_at", UtcDateTime()),
    Column("created_by", Uuid, nullable=False),
    Column("updated_by", Uuid, nullable=False),
    _created_at(),
    _updated_at(),
    CheckConstraint(
        "(gregorian_date IS NOT NULL AND hijri_month IS NULL AND hijri_day IS NULL)"
        " OR (gregorian_date IS NULL AND hijri_month IS NOT NULL AND hijri_day IS NOT NULL"
        " AND hijri_month BETWEEN 1 AND 12 AND hijri_day BETWEEN 1 AND 30)",
        name="date_kind",
    ),
    CheckConstraint(_in("category", EVENT_CATEGORIES), name="category"),
    Index("ix_islamic_events_lookup", "masjid_id", "is_published"),
)

hijri_settings = Table(
    "hijri_settings",
    metadata,
    Column("masjid_id", Uuid, ForeignKey("masjids.id"), primary_key=True),
    Column("adjustment_days", Integer, nullable=False, server_default="0"),
    Column("updated_by", Uuid, nullable=False),
    _updated_at(),
    CheckConstraint("adjustment_days BETWEEN -2 AND 2", name="adjustment_days"),
)

hijri_date_overrides = Table(
    "hijri_date_overrides",
    metadata,
    _id(),
    _masjid_fk(),
    Column("gregorian_date", Date, nullable=False),
    Column("hijri_year", Integer, nullable=False),
    Column("hijri_month", SmallInteger, nullable=False),
    Column("hijri_day", SmallInteger, nullable=False),
    Column("reason", Text),
    Column("updated_by", Uuid, nullable=False),
    _created_at(),
    _updated_at(),
    UniqueConstraint("masjid_id", "gregorian_date"),
    CheckConstraint("hijri_month BETWEEN 1 AND 12", name="hijri_month"),
    CheckConstraint("hijri_day BETWEEN 1 AND 30", name="hijri_day"),
)

ramadan_settings = Table(
    "ramadan_settings",
    metadata,
    Column("masjid_id", Uuid, ForeignKey("masjids.id"), primary_key=True),
    Column("is_enabled", Boolean, nullable=False, server_default="false"),
    Column("ramadan_year", Integer),
    Column("updated_by", Uuid, nullable=False),
    _updated_at(),
)

ramadan_schedule = Table(
    "ramadan_schedule",
    metadata,
    _id(),
    _masjid_fk(),
    Column("ramadan_day", SmallInteger, nullable=False),
    Column("gregorian_date", Date, nullable=False),
    Column("sehri_end_time", Time, nullable=False),
    Column("iftar_time", Time, nullable=False),
    _status(),
    Column("published_at", UtcDateTime()),
    Column("updated_by", Uuid, nullable=False),
    _created_at(),
    _updated_at(),
    UniqueConstraint("masjid_id", "gregorian_date", "status"),
    CheckConstraint("ramadan_day BETWEEN 1 AND 30", name="ramadan_day"),
    CheckConstraint(_in("status", STATUSES), name="status"),
)

app_settings = Table(
    "app_settings",
    metadata,
    Column("masjid_id", Uuid, ForeignKey("masjids.id"), primary_key=True),
    Column("minimum_supported_app_version", String(32)),
    Column("latest_app_version", String(32)),
    Column("update_banner_title", String(200)),
    Column("update_banner_body", Text),
    Column("update_banner_url", String(500)),
    Column("is_update_banner_enabled", Boolean, nullable=False, server_default="false"),
    Column("developer_contact", String(254)),
    Column("updated_by", Uuid, nullable=False),
    _updated_at(),
)

notification_devices = Table(
    "notification_devices",
    metadata,
    _id(),
    _masjid_fk(),
    Column("user_installation_id", Uuid, nullable=False, unique=True),
    Column("push_token", String(255), unique=True),
    Column("platform", String(16), nullable=False, server_default="ios"),
    Column("app_version", String(32)),
    Column("notification_permission_status", String(32)),
    Column("push_enabled", Boolean, nullable=False, server_default="false"),
    Column("last_seen_at", UtcDateTime(), nullable=False, server_default=func.now()),
    _created_at(),
    _updated_at(),
    CheckConstraint("platform = 'ios'", name="platform"),
)

change_audit_logs = Table(
    "change_audit_logs",
    metadata,
    _id(),
    _masjid_fk(),
    Column("actor_auth_user_id", Uuid, nullable=False),
    Column("actor_role", String(16), nullable=False),
    Column("entity_type", String(64), nullable=False),
    Column("entity_id", String(128), nullable=False),
    Column("action", String(16), nullable=False),
    Column("before_data", JsonType),
    Column("after_data", JsonType),
    Column("request_id", String(64)),
    _created_at(),
    CheckConstraint(_in("action", AUDIT_ACTIONS), name="action"),
    Index("ix_change_audit_logs_recent", "masjid_id", "created_at"),
)
