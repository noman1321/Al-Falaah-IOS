from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.pool import StaticPool

from app.core.errors import AppError
from app.db import tables as t
from app.db.engine import Database
from app.schemas.admin import MasjidUpdateIn
from app.services.auth_admin import SupabaseAuthAdminClient
from app.services.bootstrap import bootstrap
from scripts.bootstrap import read_masjid_details
from tests.conftest import NOW, FakeAuthAdminClient

SEED_FILE = Path(__file__).resolve().parents[2] / "database" / "seed" / "masjid_profile.json"


def _empty_database() -> Database:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    t.metadata.create_all(engine)
    return Database(engine)


def _run(database: Database, auth_client: FakeAuthAdminClient, email: str = "Owner@Example.Test"):
    with database.transaction() as conn:
        return bootstrap(
            conn,
            auth_client,
            masjid_name="Test Masjid",
            masjid_slug="test-masjid",
            owner_email=email,
            owner_password="a-long-test-password",
            now=NOW,
        )


def test_bootstrap_creates_the_masjid_and_first_owner() -> None:
    database = _empty_database()
    auth_client = FakeAuthAdminClient()
    result = _run(database, auth_client)

    assert result.masjid_created is True
    assert auth_client.created == [("owner@example.test", "a-long-test-password")]
    with database.transaction() as conn:
        masjid = conn.execute(select(t.masjids)).one()
        profile = conn.execute(select(t.admin_profiles)).one()
    assert (masjid.id, masjid.timezone, masjid.is_active) == (
        result.masjid_id,
        "Asia/Kolkata",
        True,
    )
    assert (profile.role, profile.email, profile.auth_user_id) == (
        "owner",
        "owner@example.test",
        result.owner_auth_user_id,
    )


def test_bootstrap_records_who_created_the_masjid_and_the_owner() -> None:
    database = _empty_database()
    result = _run(database, FakeAuthAdminClient())

    with database.transaction() as conn:
        logs = conn.execute(
            select(t.change_audit_logs).order_by(t.change_audit_logs.c.entity_type)
        ).all()
    assert [(log.entity_type, log.action, log.actor_role) for log in logs] == [
        ("admin_user", "create", "owner"),
        ("masjid", "create", "owner"),
    ]
    assert {log.actor_auth_user_id for log in logs} == {result.owner_auth_user_id}
    assert logs[0].after_data == {"email": "owner@example.test", "role": "owner", "is_active": True}
    assert logs[1].after_data == {"slug": "test-masjid", "name": "Test Masjid"}
    assert "a-long-test-password" not in str([log.after_data for log in logs])


def test_bootstrap_fills_in_the_masjid_profile_from_the_seed_file() -> None:
    details = read_masjid_details(SEED_FILE, "Test Masjid")
    assert details.phone == "80978 91179 / 98218 90510"
    assert details.instagram_url == "https://www.instagram.com/jamamasjidahlehadeesmominpura"
    assert (details.latitude, details.longitude) == (None, None)

    database = _empty_database()
    with database.transaction() as conn:
        bootstrap(
            conn,
            FakeAuthAdminClient(),
            masjid_name="Test Masjid",
            masjid_slug="test-masjid",
            owner_email="owner@example.test",
            owner_password="a-long-test-password",
            now=NOW,
            masjid_details=details,
        )
    with database.transaction() as conn:
        masjid = conn.execute(select(t.masjids)).one()
        audit = conn.execute(
            select(t.change_audit_logs).where(t.change_audit_logs.c.entity_type == "masjid")
        ).one()
    assert masjid.name == "Test Masjid"
    assert masjid.email == "masjidbycullaahj@gmail.com"
    assert masjid.history_text.startswith("Jama Masjid Ahle Hadees, Mominpura, Mumbai is one")
    assert masjid.history_text.endswith("the Methodology of the Salaf.")
    assert audit.after_data["address"] == masjid.address


def test_bootstrap_leaves_an_existing_masjid_profile_alone() -> None:
    database = _empty_database()
    with database.transaction() as conn:
        conn.execute(
            t.masjids.insert().values(
                id=uuid4(), name="Existing Name", slug="test-masjid", created_at=NOW, updated_at=NOW
            )
        )
    details = MasjidUpdateIn(name="Test Masjid", address="A new address")
    with database.transaction() as conn:
        result = bootstrap(
            conn,
            FakeAuthAdminClient(),
            masjid_name="Test Masjid",
            masjid_slug="test-masjid",
            owner_email="owner@example.test",
            owner_password="a-long-test-password",
            now=NOW,
            masjid_details=details,
        )
    assert result.masjid_created is False
    with database.transaction() as conn:
        masjid = conn.execute(select(t.masjids)).one()
        entities = conn.execute(select(t.change_audit_logs.c.entity_type)).scalars().all()
    assert (masjid.name, masjid.address) == ("Existing Name", None)
    assert entities == ["admin_user"]


@pytest.mark.parametrize(
    ("content", "message"),
    [
        ("not json", "not valid JSON"),
        ("[]", "one JSON object"),
        ('{"phone": "call me"}', "phone"),
        ('{"website_url": "http://insecure.example.test"}', "website_url"),
        ('{"is_active": false}', "is_active"),
    ],
    ids=["not-json", "not-an-object", "bad-phone", "http-url", "unknown-field"],
)
def test_an_invalid_details_file_is_refused(tmp_path: Path, content: str, message: str) -> None:
    path = tmp_path / "details.json"
    path.write_text(content, encoding="utf-8")
    with pytest.raises(ValueError, match=message):
        read_masjid_details(path, "Test Masjid")


def test_bootstrap_can_make_an_existing_account_the_owner() -> None:
    database = _empty_database()
    auth_client = FakeAuthAdminClient()
    existing = uuid4()
    with database.transaction() as conn:
        result = bootstrap(
            conn,
            auth_client,
            masjid_name="Test Masjid",
            masjid_slug="test-masjid",
            owner_email="Owner@Example.Test",
            owner_password=None,
            now=NOW,
            existing_owner_auth_user_id=existing,
        )
    assert result.owner_auth_user_id == existing
    assert auth_client.created == []
    with database.transaction() as conn:
        profile = conn.execute(select(t.admin_profiles)).one()
    assert (profile.auth_user_id, profile.role, profile.email) == (
        existing,
        "owner",
        "owner@example.test",
    )


def test_bootstrap_will_not_link_an_account_that_is_already_an_admin() -> None:
    database = _empty_database()
    first = _run(database, FakeAuthAdminClient())
    with database.transaction() as conn:
        conn.execute(t.admin_profiles.update().values(role="editor"))

    with pytest.raises(AppError) as error, database.transaction() as conn:
        bootstrap(
            conn,
            FakeAuthAdminClient(),
            masjid_name="Test Masjid",
            masjid_slug="test-masjid",
            owner_email="owner@example.test",
            owner_password=None,
            now=NOW,
            existing_owner_auth_user_id=first.owner_auth_user_id,
        )
    assert error.value.code == "account_already_admin"


def test_bootstrap_needs_a_password_to_create_an_account() -> None:
    database = _empty_database()
    with pytest.raises(ValueError, match="password"), database.transaction() as conn:
        bootstrap(
            conn,
            FakeAuthAdminClient(),
            masjid_name="Test Masjid",
            masjid_slug="test-masjid",
            owner_email="owner@example.test",
            owner_password=None,
            now=NOW,
        )
    with database.transaction() as conn:
        assert conn.execute(select(t.masjids)).all() == []


def test_find_user_id_matches_the_email_across_pages(monkeypatch: pytest.MonkeyPatch) -> None:
    wanted = uuid4()
    first_page = [{"id": str(uuid4()), "email": f"user{i}@example.test"} for i in range(200)]
    pages = {1: first_page, 2: [{"id": str(wanted), "email": "Owner@Example.Test"}]}
    seen: list[dict] = []

    def fake_get(url: str, *, params: dict, headers: dict, timeout: float) -> httpx.Response:
        seen.append({"url": url, **params, "key": headers["apikey"]})
        return httpx.Response(200, json={"users": pages.get(params["page"], [])})

    monkeypatch.setattr(httpx, "get", fake_get)
    client = SupabaseAuthAdminClient("https://project.example.test/", "server-key")

    assert client.find_user_id(" owner@example.test ") == wanted
    assert [(call["url"], call["page"], call["key"]) for call in seen] == [
        ("https://project.example.test/auth/v1/admin/users", 1, "server-key"),
        ("https://project.example.test/auth/v1/admin/users", 2, "server-key"),
    ]
    assert client.find_user_id("nobody@example.test") is None


def test_find_user_id_reports_a_refused_request(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "get", lambda *args, **kwargs: httpx.Response(401, json={}))
    with pytest.raises(AppError) as error:
        SupabaseAuthAdminClient("https://project.example.test", "bad-key").find_user_id("a@b.test")
    assert error.value.code == "auth_unavailable"


def test_bootstrap_refuses_to_add_a_second_owner() -> None:
    database = _empty_database()
    auth_client = FakeAuthAdminClient()
    _run(database, auth_client)

    with pytest.raises(AppError) as error:
        _run(database, auth_client, email="second@example.test")
    assert error.value.code == "owner_exists"
    assert len(auth_client.created) == 1
    with database.transaction() as conn:
        assert len(conn.execute(select(t.admin_profiles)).all()) == 1


def test_bootstrap_rolls_back_the_masjid_when_the_account_cannot_be_created() -> None:
    database = _empty_database()
    auth_client = FakeAuthAdminClient(taken_emails={"owner@example.test"})
    with pytest.raises(AppError):
        _run(database, auth_client)
    with database.transaction() as conn:
        assert conn.execute(select(t.masjids)).all() == []
