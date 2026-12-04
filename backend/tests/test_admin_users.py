import json

from fastapi.testclient import TestClient

from tests.conftest import ADMIN, API, OWNER, Harness, audit_entries, auth, make_token

NEW_ADMIN = {"email": "New.Admin@Example.Test", "password": "a-temporary-password", "role": "admin"}


def _profile_id(client: TestClient, role: str) -> str:
    users = client.get(f"{API}/admin/users", headers=auth(OWNER)).json()["items"]
    return next(user["id"] for user in users if user["role"] == role and user["is_active"])


def test_owner_lists_only_this_masjids_admins(client: TestClient) -> None:
    users = client.get(f"{API}/admin/users", headers=auth(OWNER)).json()["items"]
    assert sorted(user["role"] for user in users) == ["admin", "admin", "editor", "owner"]


def test_owner_creates_an_admin_who_can_then_sign_in(harness: Harness) -> None:
    client = harness.client
    created = client.post(f"{API}/admin/users", json=NEW_ADMIN, headers=auth(OWNER))
    assert created.status_code == 201, created.text
    user = created.json()
    assert user["email"] == "new.admin@example.test"
    assert user["role"] == "admin"
    assert harness.auth_admin.created == [("new.admin@example.test", "a-temporary-password")]

    token = make_token(user["auth_user_id"])
    me = client.get(f"{API}/admin/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["role"] == "admin"


def test_password_never_reaches_the_audit_log_or_the_response(harness: Harness) -> None:
    client = harness.client
    created = client.post(f"{API}/admin/users", json=NEW_ADMIN, headers=auth(OWNER))
    assert "password" not in created.json()
    entries = audit_entries(client, "admin_user")
    assert entries[0]["after_data"] == {
        "email": "new.admin@example.test",
        "role": "admin",
        "is_active": True,
    }
    assert "a-temporary-password" not in json.dumps(entries)


def test_duplicate_and_invalid_accounts_are_rejected(harness: Harness) -> None:
    client = harness.client
    assert client.post(f"{API}/admin/users", json=NEW_ADMIN, headers=auth(OWNER)).status_code == 201
    duplicate = client.post(f"{API}/admin/users", json=NEW_ADMIN, headers=auth(OWNER))
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "admin_exists"

    for changes in ({"password": "short"}, {"email": "nope"}, {"role": "superuser"}):
        response = client.post(
            f"{API}/admin/users", json={**NEW_ADMIN, **changes}, headers=auth(OWNER)
        )
        assert response.status_code == 422
    assert len(harness.auth_admin.created) == 1


def test_account_already_taken_at_the_sign_in_service_creates_no_profile(harness: Harness) -> None:
    client = harness.client
    harness.auth_admin.taken_emails.add("new.admin@example.test")
    response = client.post(f"{API}/admin/users", json=NEW_ADMIN, headers=auth(OWNER))
    assert response.status_code == 409
    users = client.get(f"{API}/admin/users", headers=auth(OWNER)).json()["items"]
    assert all(user["email"] != "new.admin@example.test" for user in users)
    assert audit_entries(client, "admin_user") == []


def test_deactivating_an_admin_removes_access_immediately(client: TestClient) -> None:
    admin_profile = _profile_id(client, "admin")
    assert client.get(f"{API}/admin/me", headers=auth(ADMIN)).status_code == 200

    updated = client.patch(
        f"{API}/admin/users/{admin_profile}", json={"is_active": False}, headers=auth(OWNER)
    )
    assert updated.status_code == 200
    assert updated.json()["is_active"] is False
    # The token is still valid at the sign-in service, but the backend refuses it.
    assert client.get(f"{API}/admin/me", headers=auth(ADMIN)).status_code == 403

    entry = audit_entries(client, "admin_user")[0]
    assert entry["before_data"]["is_active"] is True
    assert entry["after_data"]["is_active"] is False


def test_role_change_takes_effect_on_the_next_request(client: TestClient) -> None:
    admin_profile = _profile_id(client, "admin")
    client.patch(f"{API}/admin/users/{admin_profile}", json={"role": "editor"}, headers=auth(OWNER))
    me = client.get(f"{API}/admin/me", headers=auth(ADMIN)).json()
    assert me["role"] == "editor"
    blocked = client.put(
        f"{API}/admin/hijri-settings", json={"adjustment_days": 1}, headers=auth(ADMIN)
    )
    assert blocked.status_code == 403


def test_the_last_active_owner_cannot_be_demoted_or_deactivated(client: TestClient) -> None:
    owner_profile = _profile_id(client, "owner")
    for change in ({"role": "admin"}, {"is_active": False}):
        response = client.patch(
            f"{API}/admin/users/{owner_profile}", json=change, headers=auth(OWNER)
        )
        assert response.status_code == 409
        assert response.json()["code"] == "last_owner"
    assert client.get(f"{API}/admin/me", headers=auth(OWNER)).json()["role"] == "owner"


def test_an_owner_can_step_down_once_another_owner_exists(client: TestClient) -> None:
    owner_profile = _profile_id(client, "owner")
    admin_profile = _profile_id(client, "admin")
    promoted = client.patch(
        f"{API}/admin/users/{admin_profile}", json={"role": "owner"}, headers=auth(OWNER)
    )
    assert promoted.status_code == 200
    stepped_down = client.patch(
        f"{API}/admin/users/{owner_profile}", json={"role": "admin"}, headers=auth(OWNER)
    )
    assert stepped_down.status_code == 200
    assert client.get(f"{API}/admin/users", headers=auth(OWNER)).status_code == 403
    assert client.get(f"{API}/admin/users", headers=auth(ADMIN)).status_code == 200


def test_users_of_another_masjid_cannot_be_changed(harness: Harness) -> None:
    from sqlalchemy import select

    from app.db import tables as t
    from tests.conftest import OTHER_MASJID_ID

    with harness.database.transaction() as conn:
        other_profile = conn.execute(
            select(t.admin_profiles.c.id).where(t.admin_profiles.c.masjid_id == OTHER_MASJID_ID)
        ).scalar_one()
    response = harness.client.patch(
        f"{API}/admin/users/{other_profile}", json={"is_active": False}, headers=auth(OWNER)
    )
    assert response.status_code == 404


def test_empty_update_is_rejected(client: TestClient) -> None:
    owner_profile = _profile_id(client, "owner")
    response = client.patch(f"{API}/admin/users/{owner_profile}", json={}, headers=auth(OWNER))
    assert response.status_code == 422
