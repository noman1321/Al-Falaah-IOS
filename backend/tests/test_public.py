from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.config import Settings
from app.db import tables as t
from app.db.engine import Database
from app.main import create_app
from tests.conftest import (
    ADMIN,
    API,
    CONFIRM,
    TEST_PRAYERS,
    Harness,
    auth,
    build_harness,
    publish_juma,
    publish_prayers,
)

MONDAY = "2026-11-30"
THURSDAY = "2026-12-03"
FRIDAY = "2026-12-04"
NEXT_FRIDAY = "2026-12-11"


def test_health_reports_ok(client: TestClient) -> None:
    response = client.get(f"{API}/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": "1.0.0", "database": "ok"}
    assert response.headers["x-request-id"]


def test_config_returns_masjid_and_defaults(client: TestClient) -> None:
    body = client.get(f"{API}/public/config").json()
    assert body["masjid"]["timezone"] == "Asia/Kolkata"
    assert body["app_settings"]["update_banner"]["enabled"] is False
    assert body["ramadan_enabled"] is False
    assert body["content_version"] == "0"
    assert "logo_storage_path" not in body["masjid"]


def test_content_version_changes_after_an_admin_change(client: TestClient) -> None:
    before = client.get(f"{API}/public/config").json()["content_version"]
    publish_prayers(client, MONDAY)
    after = client.get(f"{API}/public/config").json()["content_version"]
    assert after != before


def test_unconfigured_masjid_returns_service_unavailable() -> None:
    harness = build_harness(masjid_id=None)
    response = harness.client.get(f"{API}/public/config")
    assert response.status_code == 503
    assert response.json()["code"] == "masjid_not_configured"


def test_schedule_is_empty_until_something_is_published(client: TestClient) -> None:
    body = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()
    assert body["prayers"] == []
    assert body["juma"] == []
    assert body["is_friday"] is False
    assert body["juma_replaces_dhuhr"] is False
    assert body["updated_at"] is None


def test_drafts_are_never_public(client: TestClient) -> None:
    saved = client.put(
        f"{API}/admin/schedule/{MONDAY}", json={"prayers": TEST_PRAYERS}, headers=auth(ADMIN)
    )
    assert saved.status_code == 200
    body = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()
    assert body["prayers"] == []


def test_published_schedule_is_returned_in_prayer_order(client: TestClient) -> None:
    publish_prayers(client, MONDAY, list(reversed(TEST_PRAYERS)))
    body = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()
    assert [p["prayer_name"] for p in body["prayers"]] == [
        "fajr",
        "dhuhr",
        "asr",
        "maghrib",
        "isha",
    ]
    assert body["prayers"][0] == {
        "prayer_name": "fajr",
        "azaan_time": "05:40:00",
        "jamaat_time": "06:00:00",
        "qaza_time": "06:50:00",
    }
    assert body["updated_at"] is not None


def test_editing_a_published_day_keeps_the_old_values_public_until_republished(
    client: TestClient,
) -> None:
    publish_prayers(client, MONDAY)
    changed = [{**TEST_PRAYERS[0], "jamaat_time": "06:15"}]
    client.put(f"{API}/admin/schedule/{MONDAY}", json={"prayers": changed}, headers=auth(ADMIN))

    public = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()
    assert public["prayers"][0]["jamaat_time"] == "06:00:00"

    client.post(f"{API}/admin/schedule/{MONDAY}/publish", json=CONFIRM, headers=auth(ADMIN))
    public = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()
    assert public["prayers"][0]["jamaat_time"] == "06:15:00"
    # Publishing one prayer leaves the other published prayers in place.
    assert len(public["prayers"]) == 5


# ---------------------------------------------------------------- Friday rule


def test_friday_without_juma_is_marked_and_has_no_juma_rows(client: TestClient) -> None:
    publish_prayers(client, FRIDAY)
    body = client.get(f"{API}/public/schedule", params={"date": FRIDAY}).json()
    assert body["is_friday"] is True
    assert body["juma_replaces_dhuhr"] is True
    assert body["juma"] == []
    assert body["juma_effective_date"] is None


def test_juma_applies_from_its_effective_date_to_later_fridays(client: TestClient) -> None:
    publish_juma(
        client,
        THURSDAY,
        [
            {"slot_number": 1, "azaan_time": "12:45", "jamaat_time": "13:15"},
            {"slot_number": 2, "azaan_time": None, "jamaat_time": "14:00"},
        ],
    )
    for friday in (FRIDAY, NEXT_FRIDAY):
        body = client.get(f"{API}/public/schedule", params={"date": friday}).json()
        assert body["juma_effective_date"] == THURSDAY
        assert [slot["slot_number"] for slot in body["juma"]] == [1, 2]
        assert body["juma"][0]["jamaat_time"] == "13:15:00"


def test_juma_is_not_returned_on_other_weekdays_or_before_its_effective_date(
    client: TestClient,
) -> None:
    publish_juma(client, NEXT_FRIDAY, [{"slot_number": 1, "jamaat_time": "13:15"}])
    thursday = client.get(f"{API}/public/schedule", params={"date": "2026-12-10"}).json()
    assert thursday["juma"] == []
    earlier_friday = client.get(f"{API}/public/schedule", params={"date": FRIDAY}).json()
    assert earlier_friday["juma"] == []


def test_newer_juma_entry_takes_over_and_drops_the_second_slot(client: TestClient) -> None:
    publish_juma(
        client,
        THURSDAY,
        [{"slot_number": 1, "jamaat_time": "13:15"}, {"slot_number": 2, "jamaat_time": "14:00"}],
    )
    publish_juma(client, NEXT_FRIDAY, [{"slot_number": 1, "jamaat_time": "13:30"}])

    first = client.get(f"{API}/public/schedule", params={"date": FRIDAY}).json()
    assert len(first["juma"]) == 2
    second = client.get(f"{API}/public/schedule", params={"date": NEXT_FRIDAY}).json()
    assert second["juma_effective_date"] == NEXT_FRIDAY
    assert [slot["jamaat_time"] for slot in second["juma"]] == ["13:30:00"]


# ---------------------------------------------------------------- range


def test_range_returns_every_day_and_uses_from_and_to_keys(client: TestClient) -> None:
    publish_prayers(client, MONDAY)
    response = client.get(f"{API}/public/schedule/range", params={"from": MONDAY, "to": FRIDAY})
    body = response.json()
    assert response.status_code == 200
    assert body["from"] == MONDAY
    assert body["to"] == FRIDAY
    assert [day["date"] for day in body["days"]][0] == MONDAY
    assert len(body["days"]) == 5
    assert len(body["days"][0]["prayers"]) == 5
    assert body["days"][1]["prayers"] == []


def test_range_limits_are_enforced(client: TestClient) -> None:
    too_long = client.get(
        f"{API}/public/schedule/range", params={"from": "2026-01-01", "to": "2026-12-31"}
    )
    assert too_long.status_code == 400
    assert too_long.json()["code"] == "range_too_large"

    backwards = client.get(f"{API}/public/schedule/range", params={"from": FRIDAY, "to": MONDAY})
    assert backwards.status_code == 400
    assert backwards.json()["code"] == "invalid_range"


def test_invalid_input_uses_the_standard_error_shape(client: TestClient) -> None:
    response = client.get(f"{API}/public/schedule", params={"date": "not-a-date"})
    body = response.json()
    assert response.status_code == 422
    assert body["code"] == "validation_error"
    assert body["request_id"] == response.headers["x-request-id"]
    assert body["details"][0]["field"] == "date"


def test_unknown_route_uses_the_standard_error_shape(client: TestClient) -> None:
    response = client.get(f"{API}/public/nope")
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


# ---------------------------------------------------------------- hijri and calendar


def test_hijri_date_follows_adjustment_and_override(client: TestClient) -> None:
    base = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()["hijri"]
    assert base == {
        "year": 1448,
        "month": 6,
        "day": 20,
        "month_name": "Jumada al-Thani",
        "label": "20 Jumada al-Thani 1448 AH",
        "is_override": False,
    }

    client.put(f"{API}/admin/hijri-settings", json={"adjustment_days": -1}, headers=auth(ADMIN))
    adjusted = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()["hijri"]
    assert adjusted["day"] == 19

    client.put(
        f"{API}/admin/hijri-overrides/{MONDAY}",
        json={"hijri_year": 1448, "hijri_month": 6, "hijri_day": 21, "reason": "Test override"},
        headers=auth(ADMIN),
    )
    overridden = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()["hijri"]
    assert overridden["day"] == 21
    assert overridden["is_override"] is True


def test_calendar_month_lists_every_day_with_hijri_and_events(client: TestClient) -> None:
    created = client.post(
        f"{API}/admin/events",
        json={"title": "Test event", "gregorian_date": "2026-12-15"},
        headers=auth(ADMIN),
    ).json()
    client.post(f"{API}/admin/events/{created['id']}/publish", json=CONFIRM, headers=auth(ADMIN))

    body = client.get(f"{API}/public/calendar", params={"month": "2026-12"}).json()
    assert body["month"] == "2026-12"
    assert len(body["days"]) == 31
    assert body["days"][0]["hijri"]["label"].endswith("1448 AH")
    assert [event["title"] for event in body["days"][14]["events"]] == ["Test event"]
    assert body["days"][13]["events"] == []


def test_calendar_rejects_a_bad_month(client: TestClient) -> None:
    response = client.get(f"{API}/public/calendar", params={"month": "2026-13"})
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_month"


# ---------------------------------------------------------------- events


def test_only_published_events_in_range_are_public(client: TestClient) -> None:
    draft = client.post(
        f"{API}/admin/events",
        json={"title": "Unpublished", "gregorian_date": "2026-12-02"},
        headers=auth(ADMIN),
    )
    assert draft.status_code == 201
    published = client.post(
        f"{API}/admin/events",
        json={
            "title": "Published",
            "gregorian_date": "2026-12-02",
            "recommended_acts": "Test",
            "category": "masjid",
        },
        headers=auth(ADMIN),
    ).json()
    client.post(f"{API}/admin/events/{published['id']}/publish", json=CONFIRM, headers=auth(ADMIN))

    in_range = client.get(f"{API}/public/events", params={"from": MONDAY, "to": FRIDAY}).json()
    assert [(e["title"], e["date"], e["category"]) for e in in_range["items"]] == [
        ("Published", "2026-12-02", "masjid")
    ]

    out_of_range = client.get(
        f"{API}/public/events", params={"from": "2026-12-05", "to": "2026-12-20"}
    ).json()
    assert out_of_range["items"] == []


def test_hijri_dated_event_appears_on_the_matching_gregorian_date(client: TestClient) -> None:
    # 20 Jumada al-Thani falls on 30 November 2026 with no adjustment.
    created = client.post(
        f"{API}/admin/events",
        json={"title": "Hijri event", "hijri_month": 6, "hijri_day": 20},
        headers=auth(ADMIN),
    ).json()
    client.post(f"{API}/admin/events/{created['id']}/publish", json=CONFIRM, headers=auth(ADMIN))

    body = client.get(f"{API}/public/events", params={"from": "2026-11-25", "to": FRIDAY}).json()
    assert [(e["title"], e["date"]) for e in body["items"]] == [("Hijri event", MONDAY)]


# ---------------------------------------------------------------- announcements


def _create_announcement(client: TestClient, **fields: object) -> str:
    payload = {"title": "Test announcement", "body": "Test body", **fields}
    response = client.post(f"{API}/admin/announcements", json=payload, headers=auth(ADMIN))
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _publish_announcement(client: TestClient, announcement_id: str) -> None:
    response = client.post(
        f"{API}/admin/announcements/{announcement_id}/publish", json=CONFIRM, headers=auth(ADMIN)
    )
    assert response.status_code == 200, response.text


def test_announcement_visibility_rules(harness: Harness) -> None:
    client = harness.client
    _create_announcement(client, title="Unpublished")
    visible = _create_announcement(client, title="Visible")
    scheduled = _create_announcement(client, title="Scheduled", publish_at="2026-12-01T06:30:00Z")
    expired = _create_announcement(client, title="Expired", expires_at="2026-11-30T06:00:00Z")
    archived = _create_announcement(client, title="Archived")
    for announcement_id in (visible, scheduled, expired, archived):
        _publish_announcement(client, announcement_id)
    client.delete(f"{API}/admin/announcements/{archived}", headers=auth(ADMIN))

    body = client.get(f"{API}/public/announcements").json()
    assert [item["title"] for item in body["items"]] == ["Visible"]
    assert body["total"] == 1

    # The scheduled announcement appears once its publish time has passed.
    harness.clock.advance(days=1, minutes=1)
    later = client.get(f"{API}/public/announcements").json()
    assert [item["title"] for item in later["items"]] == ["Scheduled", "Visible"]


def test_announcements_are_paginated(client: TestClient) -> None:
    for index in range(3):
        _publish_announcement(client, _create_announcement(client, title=f"Item {index}"))
    page = client.get(f"{API}/public/announcements", params={"limit": 2, "offset": 2}).json()
    assert page["total"] == 3
    assert len(page["items"]) == 1
    too_many = client.get(f"{API}/public/announcements", params={"limit": 500})
    assert too_many.status_code == 422


# ---------------------------------------------------------------- ramadan


RAMADAN_DAYS = [
    {
        "ramadan_day": 1,
        "gregorian_date": "2027-02-08",
        "sehri_end_time": "05:45",
        "iftar_time": "18:35",
    },
    {
        "ramadan_day": 2,
        "gregorian_date": "2027-02-09",
        "sehri_end_time": "05:44",
        "iftar_time": "18:36",
    },
]


def test_ramadan_days_are_public_only_when_enabled_and_published(client: TestClient) -> None:
    client.put(f"{API}/admin/ramadan/schedule", json={"days": RAMADAN_DAYS}, headers=auth(ADMIN))
    client.put(
        f"{API}/admin/ramadan/settings",
        json={"is_enabled": True, "ramadan_year": 1448},
        headers=auth(ADMIN),
    )
    drafted = client.get(f"{API}/public/ramadan").json()
    assert drafted == {"is_enabled": True, "ramadan_year": 1448, "days": []}

    client.post(f"{API}/admin/ramadan/schedule/publish", json=CONFIRM, headers=auth(ADMIN))
    published = client.get(f"{API}/public/ramadan").json()
    assert [day["ramadan_day"] for day in published["days"]] == [1, 2]
    assert published["days"][0]["iftar_time"] == "18:35:00"
    assert client.get(f"{API}/public/config").json()["ramadan_enabled"] is True

    client.put(f"{API}/admin/ramadan/settings", json={"is_enabled": False}, headers=auth(ADMIN))
    disabled = client.get(f"{API}/public/ramadan").json()
    assert disabled["is_enabled"] is False
    assert disabled["days"] == []


# ---------------------------------------------------------------- devices


def _device_payload(**overrides: object) -> dict[str, object]:
    return {
        "push_token": "ExponentPushToken[test-token-1]",
        "app_version": "1.0.0",
        "notification_permission_status": "granted",
        "push_enabled": True,
        **overrides,
    }


def test_device_registration_and_mute(client: TestClient) -> None:
    installation = str(uuid4())
    registered = client.put(f"{API}/public/devices/{installation}", json=_device_payload())
    assert registered.status_code == 200
    assert registered.json() == {"installation_id": installation, "push_enabled": True}

    muted = client.put(
        f"{API}/public/devices/{installation}", json=_device_payload(push_enabled=False)
    )
    assert muted.json()["push_enabled"] is False


def test_push_stays_off_without_permission_or_token(client: TestClient) -> None:
    denied = client.put(
        f"{API}/public/devices/{uuid4()}",
        json=_device_payload(notification_permission_status="denied"),
    )
    assert denied.json()["push_enabled"] is False
    no_token = client.put(f"{API}/public/devices/{uuid4()}", json=_device_payload(push_token=None))
    assert no_token.json()["push_enabled"] is False


def test_device_registration_rejects_unknown_fields_and_bad_ids(client: TestClient) -> None:
    extra = client.put(
        f"{API}/public/devices/{uuid4()}", json=_device_payload(location="19.07,72.87")
    )
    assert extra.status_code == 422
    bad_id = client.put(f"{API}/public/devices/not-a-uuid", json=_device_payload())
    assert bad_id.status_code == 422


def test_device_registration_is_rate_limited(client: TestClient) -> None:
    installation = str(uuid4())
    statuses = [
        client.put(f"{API}/public/devices/{installation}", json=_device_payload()).status_code
        for _ in range(12)
    ]
    assert statuses[:10] == [200] * 10
    assert statuses[10:] == [429, 429]


def _register_from(client: TestClient, forwarded_for: str) -> int:
    return client.put(
        f"{API}/public/devices/{uuid4()}",
        json=_device_payload(push_token=f"ExponentPushToken[{uuid4()}]"),
        headers={"X-Forwarded-For": forwarded_for},
    ).status_code


def test_forwarded_addresses_are_ignored_when_no_proxy_is_trusted(client: TestClient) -> None:
    # A caller cannot dodge the limit by inventing a different address each time.
    statuses = [_register_from(client, f"203.0.113.{n}") for n in range(12)]
    assert statuses[:10] == [200] * 10
    assert statuses[10:] == [429, 429]


def test_each_phone_is_counted_separately_behind_a_trusted_proxy() -> None:
    harness = build_harness(trusted_proxy_count=1)
    with harness.client as client:
        first_phone = [_register_from(client, "198.51.100.7") for _ in range(11)]
        assert first_phone == [200] * 10 + [429]
        # Another phone behind the same proxy is not held back by the first one.
        assert _register_from(client, "198.51.100.8") == 200
        # Only the entry added by the trusted proxy counts; the rest is caller-supplied.
        assert _register_from(client, "203.0.113.50, 198.51.100.7") == 429


def _device_rows(harness: Harness) -> dict[str, bool]:
    with harness.database.transaction() as conn:
        rows = conn.execute(
            select(
                t.notification_devices.c.user_installation_id,
                t.notification_devices.c.push_enabled,
            )
        ).all()
    return {str(row.user_installation_id): row.push_enabled for row in rows}


def test_device_rows_are_deleted_after_their_retention_period(harness: Harness) -> None:
    client = harness.client
    muted, active, returning = str(uuid4()), str(uuid4()), str(uuid4())

    def register(installation: str, token: str, **overrides: object) -> None:
        payload = _device_payload(push_token=f"ExponentPushToken[{token}]", **overrides)
        assert client.put(f"{API}/public/devices/{installation}", json=payload).status_code == 200

    register(muted, "muted")
    register(muted, "muted", push_enabled=False)
    register(active, "active")
    register(returning, "returning")

    # 29 days on: nothing is old enough to remove.
    harness.clock.advance(days=29)
    register(returning, "returning")
    assert set(_device_rows(harness)) == {muted, active, returning}

    # Push has been off for more than 30 days: that row goes. Push-on rows stay.
    harness.clock.advance(days=2)
    register(returning, "returning")
    assert set(_device_rows(harness)) == {active, returning}

    # A year without a check-in: the silent row goes, the one that kept checking in stays.
    harness.clock.advance(days=364)
    register(returning, "returning")
    assert set(_device_rows(harness)) == {returning}


def test_a_removed_device_can_register_again(harness: Harness) -> None:
    client = harness.client
    installation = str(uuid4())
    client.put(f"{API}/public/devices/{installation}", json=_device_payload(push_enabled=False))
    harness.clock.advance(days=40)
    again = client.put(f"{API}/public/devices/{installation}", json=_device_payload())
    assert again.status_code == 200
    assert _device_rows(harness) == {installation: True}


# ---------------------------------------------------------------- production settings


def _bare_app(environment: str) -> TestClient:
    settings = Settings(_env_file=None, environment=environment)
    return TestClient(create_app(settings=settings, database=Database(None)))


def test_api_docs_pages_are_not_served_in_production() -> None:
    production = _bare_app("production")
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert production.get(path).status_code == 404
    # The API itself still answers.
    assert production.get(f"{API}/health").status_code == 200


def test_api_docs_pages_are_available_outside_production() -> None:
    local = _bare_app("local")
    assert local.get("/docs").status_code == 200
    assert local.get("/openapi.json").status_code == 200
