"""Shared test setup.

The tests run the real application against an in-memory SQLite database built
from the same table definitions as production. Tokens are real signed JWTs
checked by the real verifier; only the network-facing pieces (push delivery and
Supabase account creation) are replaced with recording fakes.

All timetable values in the tests are made-up test data, not masjid timings.
"""

from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from app.core.config import Settings
from app.core.errors import conflict
from app.db import tables as t
from app.db.engine import Database
from app.main import create_app
from app.services.push import PushMessage

API = "/api/v1"
JWT_SECRET = "test-secret-that-is-long-enough-for-hs256-signing"
MASJID_ID = UUID("11111111-1111-4111-8111-111111111111")
OTHER_MASJID_ID = UUID("22222222-2222-4222-8222-222222222222")

# Monday 30 November 2026, 12:00 in Mumbai.
NOW = datetime(2026, 11, 30, 6, 30, tzinfo=UTC)

OWNER = UUID("aaaaaaaa-0000-4000-8000-000000000001")
ADMIN = UUID("aaaaaaaa-0000-4000-8000-000000000002")
EDITOR = UUID("aaaaaaaa-0000-4000-8000-000000000003")
INACTIVE_ADMIN = UUID("aaaaaaaa-0000-4000-8000-000000000004")
OTHER_MASJID_OWNER = UUID("aaaaaaaa-0000-4000-8000-000000000005")
# Signed in to Supabase but has no admin profile at all.
OUTSIDER = UUID("aaaaaaaa-0000-4000-8000-000000000006")


def make_token(
    user_id: UUID,
    *,
    secret: str = JWT_SECRET,
    role: str = "authenticated",
    audience: str = "authenticated",
    expires_in: timedelta = timedelta(hours=1),
    algorithm: str = "HS256",
) -> str:
    claims = {
        "sub": str(user_id),
        "aud": audience,
        "role": role,
        "email": f"{user_id}@example.test",
        "exp": datetime.now(UTC) + expires_in,
    }
    return jwt.encode(claims, secret, algorithm=algorithm)


def auth(user_id: UUID) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(user_id)}"}


@dataclass
class RecordingPushSender:
    sent: list[tuple[list[str], PushMessage]] = field(default_factory=list)
    unregistered: list[str] = field(default_factory=list)

    def send(self, tokens: list[str], message: PushMessage) -> list[str]:
        self.sent.append((list(tokens), message))
        return list(self.unregistered)


@dataclass
class FakeAuthAdminClient:
    created: list[tuple[str, str]] = field(default_factory=list)
    taken_emails: set[str] = field(default_factory=set)

    def create_user(self, email: str, password: str) -> UUID:
        if email in self.taken_emails:
            raise conflict("account_exists_or_invalid", "That account could not be created.")
        self.created.append((email, password))
        self.taken_emails.add(email)
        return uuid4()


class MutableClock:
    """A controllable clock. Each reading is one second later, like consecutive requests."""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        current = self.now
        self.now += timedelta(seconds=1)
        return current

    def advance(self, **kwargs: Any) -> None:
        self.now += timedelta(**kwargs)


@dataclass
class Harness:
    client: TestClient
    database: Database
    push: RecordingPushSender
    auth_admin: FakeAuthAdminClient
    clock: MutableClock


def _seed(database: Database) -> None:
    with database.transaction() as conn:
        for masjid_id, slug in ((MASJID_ID, "test-masjid"), (OTHER_MASJID_ID, "other-masjid")):
            conn.execute(
                t.masjids.insert().values(
                    id=masjid_id,
                    name=f"Test Masjid ({slug})",
                    slug=slug,
                    timezone="Asia/Kolkata",
                    is_active=True,
                    created_at=NOW,
                    updated_at=NOW,
                )
            )
        profiles = [
            (OWNER, MASJID_ID, "owner", True),
            (ADMIN, MASJID_ID, "admin", True),
            (EDITOR, MASJID_ID, "editor", True),
            (INACTIVE_ADMIN, MASJID_ID, "admin", False),
            (OTHER_MASJID_OWNER, OTHER_MASJID_ID, "owner", True),
        ]
        for user_id, masjid_id, role, is_active in profiles:
            conn.execute(
                t.admin_profiles.insert().values(
                    id=uuid4(),
                    auth_user_id=user_id,
                    masjid_id=masjid_id,
                    email=f"{role}-{str(user_id)[-1]}@example.test",
                    role=role,
                    is_active=is_active,
                    created_at=NOW,
                    updated_at=NOW,
                )
            )


def build_harness(*, masjid_id: UUID | None = MASJID_ID, trusted_proxy_count: int = 0) -> Harness:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    t.metadata.create_all(engine)
    database = Database(engine)
    _seed(database)

    push = RecordingPushSender()
    auth_admin = FakeAuthAdminClient()
    clock = MutableClock(NOW)
    settings = Settings(
        _env_file=None,
        environment="test",
        masjid_id=masjid_id,
        supabase_jwt_secret=JWT_SECRET,
        trusted_proxy_count=trusted_proxy_count,
    )
    app = create_app(
        settings=settings,
        database=database,
        push_sender=push,
        auth_admin_client=auth_admin,
        clock=clock,
    )
    return Harness(TestClient(app), database, push, auth_admin, clock)


@pytest.fixture
def harness() -> Iterator[Harness]:
    built = build_harness()
    with built.client:
        yield built


@pytest.fixture
def client(harness: Harness) -> TestClient:
    return harness.client


# ---------------------------------------------------------------- request helpers

TEST_PRAYERS = [
    {"prayer_name": "fajr", "azaan_time": "05:40", "jamaat_time": "06:00", "qaza_time": "06:50"},
    {"prayer_name": "dhuhr", "azaan_time": "13:00", "jamaat_time": "13:30", "qaza_time": None},
    {"prayer_name": "asr", "azaan_time": "16:30", "jamaat_time": "16:45", "qaza_time": None},
    {"prayer_name": "maghrib", "azaan_time": "18:05", "jamaat_time": "18:08", "qaza_time": None},
    {"prayer_name": "isha", "azaan_time": "19:45", "jamaat_time": "20:00", "qaza_time": None},
]
CONFIRM = {"confirm": True}


def publish_prayers(
    client: TestClient, day: str, prayers: list[dict[str, Any]] | None = None
) -> None:
    saved = client.put(
        f"{API}/admin/schedule/{day}",
        json={"prayers": prayers or TEST_PRAYERS},
        headers=auth(ADMIN),
    )
    assert saved.status_code == 200, saved.text
    published = client.post(
        f"{API}/admin/schedule/{day}/publish", json=CONFIRM, headers=auth(ADMIN)
    )
    assert published.status_code == 200, published.text


def publish_juma(client: TestClient, effective_date: str, slots: list[dict[str, Any]]) -> None:
    saved = client.put(
        f"{API}/admin/juma/{effective_date}", json={"slots": slots}, headers=auth(ADMIN)
    )
    assert saved.status_code == 200, saved.text
    published = client.post(
        f"{API}/admin/juma/{effective_date}/publish", json=CONFIRM, headers=auth(ADMIN)
    )
    assert published.status_code == 200, published.text


def audit_entries(client: TestClient, entity_type: str | None = None) -> list[dict[str, Any]]:
    params = {"limit": 100}
    if entity_type:
        params["entity_type"] = entity_type
    response = client.get(f"{API}/admin/audit-logs", params=params, headers=auth(OWNER))
    assert response.status_code == 200, response.text
    return response.json()["items"]
