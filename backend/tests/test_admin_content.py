from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from tests.conftest import ADMIN, API, CONFIRM, OWNER, Harness, audit_entries, auth

MONDAY = "2026-11-30"


def _register_device(client: TestClient, token: str) -> None:
    payload = {
        "push_token": token,
        "notification_permission_status": "granted",
        "push_enabled": True,
    }
    assert client.put(f"{API}/public/devices/{uuid4()}", json=payload).status_code == 200


# ---------------------------------------------------------------- announcements


def test_announcement_lifecycle_is_audited(client: TestClient) -> None:
    created = client.post(
        f"{API}/admin/announcements",
        json={"title": "  Test title  ", "body": "Test body", "category": "general"},
        headers=auth(ADMIN),
    )
    assert created.status_code == 201
    announcement = created.json()
    assert announcement["title"] == "Test title"
    assert announcement["is_published"] is False
    path = f"{API}/admin/announcements/{announcement['id']}"

    updated = client.patch(path, json={"body": "Corrected body"}, headers=auth(ADMIN)).json()
    assert updated["body"] == "Corrected body"
    assert updated["title"] == "Test title"

    published = client.post(f"{path}/publish", json=CONFIRM, headers=auth(ADMIN)).json()
    assert published["changed"] is True
    assert published["announcement"]["is_published"] is True

    unpublished = client.post(f"{path}/unpublish", headers=auth(ADMIN)).json()
    assert unpublished["is_published"] is False
    assert client.get(f"{API}/public/announcements").json()["items"] == []

    assert client.delete(path, headers=auth(ADMIN)).status_code == 204
    assert client.patch(path, json={"body": "x"}, headers=auth(ADMIN)).status_code == 404
    assert client.get(f"{API}/admin/announcements", headers=auth(ADMIN)).json()["items"] == []

    actions = [entry["action"] for entry in audit_entries(client, "announcement")]
    assert actions == ["delete", "unpublish", "publish", "update", "create"]


def test_announcement_push_is_sent_once(harness: Harness) -> None:
    client = harness.client
    _register_device(client, "ExponentPushToken[device-1]")
    created = client.post(
        f"{API}/admin/announcements",
        json={"title": "Test title", "body": "Test body"},
        headers=auth(ADMIN),
    ).json()
    path = f"{API}/admin/announcements/{created['id']}/publish"
    body = {**CONFIRM, "send_push": True}

    first = client.post(path, json=body, headers=auth(ADMIN)).json()
    assert first["push_requested"] is True
    assert first["announcement"]["push_sent_at"] is not None

    second = client.post(path, json=body, headers=auth(ADMIN)).json()
    assert second == {**second, "changed": False, "push_requested": False}

    assert len(harness.push.sent) == 1
    tokens, message = harness.push.sent[0]
    assert tokens == ["ExponentPushToken[device-1]"]
    assert (message.title, message.body) == ("Test title", "Test body")
    assert message.data["screen"] == "announcements"


def test_publishing_without_push_sends_nothing(harness: Harness) -> None:
    client = harness.client
    _register_device(client, "ExponentPushToken[device-1]")
    created = client.post(
        f"{API}/admin/announcements",
        json={"title": "Test title", "body": "Test body"},
        headers=auth(ADMIN),
    ).json()
    client.post(
        f"{API}/admin/announcements/{created['id']}/publish", json=CONFIRM, headers=auth(ADMIN)
    )
    assert harness.push.sent == []


@pytest.mark.parametrize(
    "payload",
    [
        {"title": "", "body": "Body"},
        {"title": "   ", "body": "Body"},
        {"title": "Title", "body": ""},
        {"title": "T" * 201, "body": "Body"},
        {"title": "Title", "body": "B" * 5001},
        {"title": "Title", "body": "Body", "publish_at": "2026-12-01T10:00:00"},
        {
            "title": "Title",
            "body": "Body",
            "publish_at": "2026-12-02T10:00:00Z",
            "expires_at": "2026-12-01T10:00:00Z",
        },
        {"title": "Title", "body": "Body", "is_published": True},
    ],
    ids=[
        "no-title",
        "blank-title",
        "no-body",
        "long-title",
        "long-body",
        "naive-time",
        "expires-before-publish",
        "cannot-self-publish",
    ],
)
def test_invalid_announcement_input_is_rejected(client: TestClient, payload: dict) -> None:
    response = client.post(f"{API}/admin/announcements", json=payload, headers=auth(ADMIN))
    assert response.status_code == 422, response.text


def test_announcement_update_keeps_the_time_window_consistent(client: TestClient) -> None:
    created = client.post(
        f"{API}/admin/announcements",
        json={"title": "Title", "body": "Body", "publish_at": "2026-12-02T10:00:00Z"},
        headers=auth(ADMIN),
    ).json()
    response = client.patch(
        f"{API}/admin/announcements/{created['id']}",
        json={"expires_at": "2026-12-01T10:00:00Z"},
        headers=auth(ADMIN),
    )
    assert response.status_code == 400
    assert response.json()["code"] == "validation_error"


def test_unknown_announcement_returns_not_found(client: TestClient) -> None:
    response = client.post(
        f"{API}/admin/announcements/{uuid4()}/publish", json=CONFIRM, headers=auth(ADMIN)
    )
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


# ---------------------------------------------------------------- events


def test_event_lifecycle_is_audited(client: TestClient) -> None:
    created = client.post(
        f"{API}/admin/events",
        json={"title": "Test event", "description": "Test", "gregorian_date": MONDAY},
        headers=auth(ADMIN),
    )
    assert created.status_code == 201
    path = f"{API}/admin/events/{created.json()['id']}"

    # Switching from a Gregorian date to a recurring Hijri date.
    switched = client.patch(
        path, json={"gregorian_date": None, "hijri_month": 9, "hijri_day": 27}, headers=auth(ADMIN)
    )
    assert switched.status_code == 200, switched.text
    assert switched.json()["hijri_month"] == 9

    assert client.post(f"{path}/publish", json=CONFIRM, headers=auth(ADMIN)).json()["is_published"]
    assert not client.post(f"{path}/unpublish", headers=auth(ADMIN)).json()["is_published"]
    assert client.delete(path, headers=auth(ADMIN)).status_code == 204
    assert client.get(f"{API}/admin/events", headers=auth(ADMIN)).json()["items"] == []

    actions = [entry["action"] for entry in audit_entries(client, "islamic_event")]
    assert actions == ["delete", "unpublish", "publish", "update", "create"]


@pytest.mark.parametrize(
    "payload",
    [
        {"title": "Event"},
        {"title": "Event", "gregorian_date": MONDAY, "hijri_month": 9, "hijri_day": 27},
        {"title": "Event", "hijri_month": 9},
        {"title": "Event", "hijri_month": 13, "hijri_day": 1},
        {"title": "Event", "hijri_month": 9, "hijri_day": 31},
        {"title": "", "gregorian_date": MONDAY},
        {"title": "Event", "gregorian_date": MONDAY, "category": "party"},
    ],
    ids=["no-date", "both-dates", "month-only", "month-13", "day-31", "no-title", "bad-category"],
)
def test_invalid_event_input_is_rejected(client: TestClient, payload: dict) -> None:
    response = client.post(f"{API}/admin/events", json=payload, headers=auth(ADMIN))
    assert response.status_code == 422, response.text


def test_event_category_defaults_to_islamic_and_can_be_changed(client: TestClient) -> None:
    created = client.post(
        f"{API}/admin/events",
        json={"title": "Event", "gregorian_date": MONDAY},
        headers=auth(ADMIN),
    ).json()
    assert created["category"] == "islamic"
    path = f"{API}/admin/events/{created['id']}"

    changed = client.patch(path, json={"category": "masjid"}, headers=auth(ADMIN))
    assert changed.status_code == 200, changed.text
    assert changed.json()["category"] == "masjid"

    assert client.patch(path, json={"category": None}, headers=auth(ADMIN)).status_code == 400
    assert client.patch(path, json={"category": "party"}, headers=auth(ADMIN)).status_code == 422

    masjid_event = client.post(
        f"{API}/admin/events",
        json={"title": "Masjid event", "gregorian_date": MONDAY, "category": "masjid"},
        headers=auth(ADMIN),
    )
    assert masjid_event.status_code == 201
    assert masjid_event.json()["category"] == "masjid"


def test_event_update_cannot_leave_both_date_kinds(client: TestClient) -> None:
    created = client.post(
        f"{API}/admin/events",
        json={"title": "Event", "gregorian_date": MONDAY},
        headers=auth(ADMIN),
    ).json()
    response = client.patch(
        f"{API}/admin/events/{created['id']}",
        json={"hijri_month": 9, "hijri_day": 27},
        headers=auth(ADMIN),
    )
    assert response.status_code == 400


# ---------------------------------------------------------------- settings


def test_hijri_settings_and_overrides_are_validated_and_audited(client: TestClient) -> None:
    out_of_range = client.put(
        f"{API}/admin/hijri-settings", json={"adjustment_days": 3}, headers=auth(ADMIN)
    )
    assert out_of_range.status_code == 422

    view = client.put(
        f"{API}/admin/hijri-settings", json={"adjustment_days": 1}, headers=auth(ADMIN)
    ).json()
    assert view["adjustment_days"] == 1
    assert view["today"] == MONDAY
    assert view["today_hijri"]["day"] == 21

    bad_override = client.put(
        f"{API}/admin/hijri-overrides/{MONDAY}",
        json={"hijri_year": 1448, "hijri_month": 13, "hijri_day": 1},
        headers=auth(ADMIN),
    )
    assert bad_override.status_code == 422

    client.put(
        f"{API}/admin/hijri-overrides/{MONDAY}",
        json={"hijri_year": 1448, "hijri_month": 6, "hijri_day": 19},
        headers=auth(ADMIN),
    )
    view = client.get(f"{API}/admin/hijri", headers=auth(ADMIN)).json()
    assert view["today_hijri"]["is_override"] is True
    assert [o["gregorian_date"] for o in view["overrides"]] == [MONDAY]

    assert (
        client.delete(f"{API}/admin/hijri-overrides/{MONDAY}", headers=auth(ADMIN)).status_code
        == 204
    )
    assert (
        client.delete(f"{API}/admin/hijri-overrides/{MONDAY}", headers=auth(ADMIN)).status_code
        == 404
    )
    assert [e["action"] for e in audit_entries(client, "hijri_override")] == ["delete", "create"]
    assert [e["action"] for e in audit_entries(client, "hijri_settings")] == ["create"]


def test_masjid_profile_update_is_validated_and_audited(client: TestClient) -> None:
    profile = {
        "name": "Test Masjid Renamed",
        "address": "Test address, Mumbai",
        "latitude": 19.076,
        "longitude": 72.8777,
        "phone": "+91 22 5550 0100",
        "email": "Office@Example.Test",
        "youtube_url": "https://www.youtube.com/@example",
    }
    updated = client.put(f"{API}/admin/masjid", json=profile, headers=auth(ADMIN))
    assert updated.status_code == 200, updated.text
    masjid = client.get(f"{API}/public/config").json()["masjid"]
    assert masjid["name"] == "Test Masjid Renamed"
    assert masjid["email"] == "office@example.test"
    assert masjid["instagram_url"] is None

    entry = audit_entries(client, "masjid")[0]
    assert entry["before_data"]["name"] == "Test Masjid (test-masjid)"
    assert entry["after_data"]["name"] == "Test Masjid Renamed"

    two_numbers = {**profile, "phone": "80000 00001 / 90000 00002"}
    assert (
        client.put(f"{API}/admin/masjid", json=two_numbers, headers=auth(ADMIN)).status_code == 200
    )
    assert (
        client.get(f"{API}/public/config").json()["masjid"]["phone"] == "80000 00001 / 90000 00002"
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"name": ""},
        {"latitude": 91, "longitude": 72},
        {"latitude": 19.07},
        {"website_url": "http://insecure.example.test"},
        {"website_url": "javascript:alert(1)"},
        {"email": "not-an-email"},
        {"phone": "call me"},
        {"timezone": "America/New_York"},
        {"is_active": False},
    ],
    ids=[
        "no-name",
        "bad-latitude",
        "half-coordinates",
        "http-url",
        "script-url",
        "bad-email",
        "bad-phone",
        "timezone-locked",
        "is-active-locked",
    ],
)
def test_invalid_masjid_profile_is_rejected(client: TestClient, changes: dict) -> None:
    response = client.put(
        f"{API}/admin/masjid", json={"name": "Test Masjid", **changes}, headers=auth(ADMIN)
    )
    assert response.status_code == 422, response.text


def test_app_settings_update_banner(client: TestClient) -> None:
    missing_title = client.put(
        f"{API}/admin/app-settings", json={"is_update_banner_enabled": True}, headers=auth(ADMIN)
    )
    assert missing_title.status_code == 422
    bad_version = client.put(
        f"{API}/admin/app-settings", json={"latest_app_version": "v2"}, headers=auth(ADMIN)
    )
    assert bad_version.status_code == 422

    settings = {
        "minimum_supported_app_version": "1.0.0",
        "latest_app_version": "1.1.0",
        "update_banner_title": "Update available",
        "update_banner_body": "Test body",
        "update_banner_url": "https://apps.apple.com/app/id0000000000",
        "is_update_banner_enabled": True,
        "developer_contact": "dev@example.test",
    }
    assert (
        client.put(f"{API}/admin/app-settings", json=settings, headers=auth(ADMIN)).status_code
        == 200
    )
    public = client.get(f"{API}/public/config").json()["app_settings"]
    assert public["latest_app_version"] == "1.1.0"
    assert public["update_banner"] == {
        "enabled": True,
        "title": "Update available",
        "body": "Test body",
        "url": "https://apps.apple.com/app/id0000000000",
    }
    assert [e["action"] for e in audit_entries(client, "app_settings")] == ["create"]


# ---------------------------------------------------------------- audit log


def test_audit_log_is_paginated_newest_first_and_read_only(harness: Harness) -> None:
    client = harness.client
    for adjustment in (1, 2, 0):
        harness.clock.advance(minutes=1)
        client.put(
            f"{API}/admin/hijri-settings", json={"adjustment_days": adjustment}, headers=auth(ADMIN)
        )
    page = client.get(
        f"{API}/admin/audit-logs", params={"limit": 2, "offset": 0}, headers=auth(OWNER)
    ).json()
    assert page["total"] == 3
    assert [item["after_data"]["adjustment_days"] for item in page["items"]] == [0, 2]

    for method in ("POST", "PUT", "PATCH", "DELETE"):
        response = client.request(method, f"{API}/admin/audit-logs", headers=auth(OWNER))
        assert response.status_code == 405
