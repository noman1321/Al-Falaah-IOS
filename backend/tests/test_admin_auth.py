"""Authorization tests: who may call which admin endpoint."""

from datetime import timedelta
from uuid import uuid4

import jwt
import pytest
from fastapi.testclient import TestClient

from tests.conftest import (
    ADMIN,
    API,
    CONFIRM,
    EDITOR,
    INACTIVE_ADMIN,
    OTHER_MASJID_OWNER,
    OUTSIDER,
    OWNER,
    TEST_PRAYERS,
    Harness,
    auth,
    make_token,
    publish_prayers,
)

DAY = "2026-11-30"
PATH_VALUES = {
    "day": DAY,
    "effective_date": DAY,
    "gregorian_date": DAY,
    "event_id": str(uuid4()),
    "announcement_id": str(uuid4()),
    "profile_id": str(uuid4()),
}


def _admin_routes(client: TestClient) -> list[tuple[str, str]]:
    """Every admin route the application actually serves, taken from its own route table."""
    routes = []
    for template, operations in client.app.openapi()["paths"].items():
        if not template.startswith(f"{API}/admin"):
            continue
        path = template.format(**PATH_VALUES)
        routes.extend((method.upper(), path) for method in sorted(operations))
    return routes


def test_there_are_admin_routes_to_check(client: TestClient) -> None:
    routes = _admin_routes(client)
    assert len(routes) >= 40
    assert ("POST", f"{API}/admin/schedule/{DAY}/publish") in routes


def test_every_admin_route_rejects_a_request_without_a_token(client: TestClient) -> None:
    for method, path in _admin_routes(client):
        response = client.request(method, path, json={})
        assert response.status_code == 401, f"{method} {path} returned {response.status_code}"
        assert response.json()["code"] == "unauthenticated"


def test_every_admin_route_rejects_a_signed_in_user_without_an_admin_role(
    client: TestClient,
) -> None:
    for method, path in _admin_routes(client):
        response = client.request(method, path, json={}, headers=auth(OUTSIDER))
        assert response.status_code == 403, f"{method} {path} returned {response.status_code}"
        assert response.json()["code"] == "permission_denied"


def test_every_admin_route_rejects_an_admin_of_another_masjid(client: TestClient) -> None:
    for method, path in _admin_routes(client):
        response = client.request(method, path, json={}, headers=auth(OTHER_MASJID_OWNER))
        assert response.status_code == 403, f"{method} {path} returned {response.status_code}"


def test_every_admin_route_rejects_a_deactivated_admin(client: TestClient) -> None:
    for method, path in _admin_routes(client):
        response = client.request(method, path, json={}, headers=auth(INACTIVE_ADMIN))
        assert response.status_code == 403, f"{method} {path} returned {response.status_code}"


@pytest.mark.parametrize(
    "token",
    [
        "not-a-token",
        make_token(ADMIN, secret="a-different-secret-that-is-also-long-enough"),
        make_token(ADMIN, expires_in=timedelta(minutes=-5)),
        make_token(ADMIN, audience="some-other-audience"),
        # The public anon key is a validly signed token with role "anon".
        make_token(ADMIN, role="anon"),
        make_token(ADMIN, role="service_role"),
        jwt.encode(
            {"sub": str(ADMIN), "aud": "authenticated", "role": "authenticated"}, "", "none"
        ),
    ],
    ids=[
        "garbage",
        "wrong-secret",
        "expired",
        "wrong-audience",
        "anon",
        "service-role",
        "alg-none",
    ],
)
def test_invalid_tokens_are_rejected(client: TestClient, token: str) -> None:
    response = client.get(f"{API}/admin/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401
    assert response.json()["code"] == "unauthenticated"


def test_non_bearer_authorization_is_rejected(client: TestClient) -> None:
    response = client.get(
        f"{API}/admin/me", headers={"Authorization": f"Basic {make_token(ADMIN)}"}
    )
    assert response.status_code == 401


def test_me_returns_role_and_capabilities(client: TestClient) -> None:
    owner = client.get(f"{API}/admin/me", headers=auth(OWNER)).json()
    assert owner["role"] == "owner"
    assert "users.manage" in owner["capabilities"]

    editor = client.get(f"{API}/admin/me", headers=auth(EDITOR)).json()
    assert editor["role"] == "editor"
    assert editor["capabilities"] == ["content.edit"]


# ---------------------------------------------------------------- role limits

EDITOR_FORBIDDEN = [
    ("POST", f"/admin/schedule/{DAY}/publish", CONFIRM),
    ("POST", "/admin/schedule/range/publish", {"from": DAY, "to": DAY, **CONFIRM}),
    ("POST", f"/admin/juma/{DAY}/publish", CONFIRM),
    ("DELETE", f"/admin/juma/{DAY}", None),
    ("POST", f"/admin/prayer-periods/{DAY}/publish", CONFIRM),
    ("POST", "/admin/prayer-periods/range/publish", {"from": DAY, "to": DAY, **CONFIRM}),
    ("DELETE", f"/admin/prayer-periods/{DAY}", None),
    ("POST", "/admin/ramadan/schedule/publish", CONFIRM),
    ("PUT", "/admin/ramadan/settings", {"is_enabled": True}),
    ("PUT", "/admin/hijri-settings", {"adjustment_days": 1}),
    (
        "PUT",
        f"/admin/hijri-overrides/{DAY}",
        {"hijri_year": 1448, "hijri_month": 6, "hijri_day": 20},
    ),
    ("DELETE", f"/admin/hijri-overrides/{DAY}", None),
    ("PUT", "/admin/masjid", {"name": "Changed"}),
    ("PUT", "/admin/app-settings", {"latest_app_version": "2.0.0"}),
    ("GET", "/admin/audit-logs", None),
    ("GET", "/admin/users", None),
    (
        "POST",
        "/admin/users",
        {"email": "x@example.test", "password": "long-password-1", "role": "editor"},
    ),
]


@pytest.mark.parametrize(("method", "path", "body"), EDITOR_FORBIDDEN)
def test_editor_cannot_publish_or_manage_settings(
    client: TestClient, method: str, path: str, body: dict | None
) -> None:
    response = client.request(method, f"{API}{path}", json=body, headers=auth(EDITOR))
    assert response.status_code == 403, response.text
    assert response.json()["code"] == "permission_denied"


def test_editor_can_save_drafts_but_they_stay_unpublished(client: TestClient) -> None:
    saved = client.put(
        f"{API}/admin/schedule/{DAY}", json={"prayers": TEST_PRAYERS}, headers=auth(EDITOR)
    )
    assert saved.status_code == 200
    assert saved.json()["has_unpublished_changes"] is True
    public = client.get(f"{API}/public/schedule", params={"date": DAY}).json()
    assert public["prayers"] == []


def test_editor_cannot_change_or_archive_a_published_announcement(client: TestClient) -> None:
    created = client.post(
        f"{API}/admin/announcements",
        json={"title": "Test", "body": "Test body"},
        headers=auth(EDITOR),
    ).json()
    # An editor may edit their own unpublished item.
    edited = client.patch(
        f"{API}/admin/announcements/{created['id']}", json={"title": "Edited"}, headers=auth(EDITOR)
    )
    assert edited.status_code == 200

    client.post(
        f"{API}/admin/announcements/{created['id']}/publish", json=CONFIRM, headers=auth(ADMIN)
    )
    blocked_edit = client.patch(
        f"{API}/admin/announcements/{created['id']}", json={"title": "Sneaky"}, headers=auth(EDITOR)
    )
    assert blocked_edit.status_code == 403
    blocked_delete = client.delete(
        f"{API}/admin/announcements/{created['id']}", headers=auth(EDITOR)
    )
    assert blocked_delete.status_code == 403
    public = client.get(f"{API}/public/announcements").json()
    assert [item["title"] for item in public["items"]] == ["Edited"]


def test_editor_cannot_change_a_published_event(client: TestClient) -> None:
    created = client.post(
        f"{API}/admin/events",
        json={"title": "Test event", "gregorian_date": DAY},
        headers=auth(EDITOR),
    ).json()
    client.post(f"{API}/admin/events/{created['id']}/publish", json=CONFIRM, headers=auth(ADMIN))
    blocked = client.patch(
        f"{API}/admin/events/{created['id']}", json={"title": "Sneaky"}, headers=auth(EDITOR)
    )
    assert blocked.status_code == 403


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "/admin/users", None),
        (
            "POST",
            "/admin/users",
            {"email": "x@example.test", "password": "long-password-1", "role": "owner"},
        ),
        ("PATCH", f"/admin/users/{uuid4()}", {"role": "owner"}),
    ],
)
def test_admin_cannot_manage_users(
    client: TestClient, method: str, path: str, body: dict | None
) -> None:
    response = client.request(method, f"{API}{path}", json=body, headers=auth(ADMIN))
    assert response.status_code == 403


def test_admin_can_publish_and_read_the_audit_log(client: TestClient) -> None:
    publish_prayers(client, DAY)
    logs = client.get(f"{API}/admin/audit-logs", headers=auth(ADMIN))
    assert logs.status_code == 200
    assert logs.json()["total"] == 2


def test_publish_requires_explicit_confirmation(client: TestClient) -> None:
    client.put(f"{API}/admin/schedule/{DAY}", json={"prayers": TEST_PRAYERS}, headers=auth(ADMIN))
    for body in ({}, {"confirm": False}):
        response = client.post(
            f"{API}/admin/schedule/{DAY}/publish", json=body, headers=auth(ADMIN)
        )
        assert response.status_code == 422
    assert client.get(f"{API}/public/schedule", params={"date": DAY}).json()["prayers"] == []


def test_admin_writes_are_rate_limited(harness: Harness) -> None:
    client = harness.client
    statuses = [
        client.put(
            f"{API}/admin/hijri-settings", json={"adjustment_days": 0}, headers=auth(ADMIN)
        ).status_code
        for _ in range(122)
    ]
    assert statuses[:120] == [200] * 120
    assert statuses[120:] == [429, 429]
    # Reads are not counted against the write limit.
    assert client.get(f"{API}/admin/me", headers=auth(ADMIN)).status_code == 200
