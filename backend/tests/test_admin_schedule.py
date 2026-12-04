from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from tests.conftest import (
    ADMIN,
    API,
    CONFIRM,
    EDITOR,
    TEST_PRAYERS,
    Harness,
    audit_entries,
    auth,
    publish_juma,
    publish_prayers,
)

MONDAY = "2026-11-30"
FRIDAY = "2026-12-04"


def _register_device(client: TestClient, token: str, **overrides: object) -> None:
    payload = {
        "push_token": token,
        "app_version": "1.0.0",
        "notification_permission_status": "granted",
        "push_enabled": True,
        **overrides,
    }
    assert client.put(f"{API}/public/devices/{uuid4()}", json=payload).status_code == 200


# ---------------------------------------------------------------- prayers


def test_admin_day_view_shows_draft_published_and_warnings(client: TestClient) -> None:
    empty = client.get(f"{API}/admin/schedule/{MONDAY}", headers=auth(ADMIN)).json()
    assert empty["draft"] == []
    assert empty["has_unpublished_changes"] is False
    assert len(empty["warnings"]) == 5

    partial = client.put(
        f"{API}/admin/schedule/{MONDAY}", json={"prayers": TEST_PRAYERS[:4]}, headers=auth(ADMIN)
    ).json()
    assert partial["has_unpublished_changes"] is True
    assert partial["warnings"] == ["Isha has no Jama'at time."]
    assert partial["last_published_at"] is None

    publish_prayers(client, MONDAY)
    done = client.get(f"{API}/admin/schedule/{MONDAY}", headers=auth(ADMIN)).json()
    assert done["draft"] == []
    assert len(done["published"]) == 5
    assert done["warnings"] == []
    assert done["last_published_at"] is not None


def test_friday_warnings_skip_dhuhr_and_flag_missing_juma(client: TestClient) -> None:
    without_dhuhr = [p for p in TEST_PRAYERS if p["prayer_name"] != "dhuhr"]
    day = client.put(
        f"{API}/admin/schedule/{FRIDAY}", json={"prayers": without_dhuhr}, headers=auth(ADMIN)
    ).json()
    assert day["is_friday"] is True
    assert day["warnings"] == ["No Juma timing is published for this Friday."]

    publish_juma(client, FRIDAY, [{"slot_number": 1, "jamaat_time": "13:15"}])
    after = client.get(f"{API}/admin/schedule/{FRIDAY}", headers=auth(ADMIN)).json()
    assert after["warnings"] == []


@pytest.mark.parametrize(
    ("prayers", "expected"),
    [
        (
            [{"prayer_name": "fajr", "azaan_time": "06:10", "jamaat_time": "06:00"}],
            "Azaan time cannot be after Jama'at time",
        ),
        (
            [
                {"prayer_name": "asr", "jamaat_time": "13:00"},
                {"prayer_name": "dhuhr", "jamaat_time": "13:30"},
            ],
            "asr Jama'at must be later than dhuhr Jama'at",
        ),
        (
            [{"prayer_name": "fajr", "jamaat_time": "06:00"}] * 2,
            "Each prayer may appear only once",
        ),
        ([{"prayer_name": "juma", "jamaat_time": "13:00"}], "Input should be"),
        ([{"prayer_name": "fajr", "jamaat_time": "25:00"}], ""),
        ([{"prayer_name": "fajr", "jamaat_time": "06:00+05:30"}], ""),
        ([], ""),
    ],
    ids=[
        "azaan-after-jamaat",
        "out-of-order",
        "duplicate",
        "unknown-prayer",
        "bad-time",
        "time-with-offset",
        "empty",
    ],
)
def test_invalid_schedule_input_is_rejected(
    client: TestClient, prayers: list[dict], expected: str
) -> None:
    response = client.put(
        f"{API}/admin/schedule/{MONDAY}", json={"prayers": prayers}, headers=auth(ADMIN)
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == "validation_error"
    assert expected in " ".join(item["message"] for item in body["details"])
    assert audit_entries(client) == []


def test_unknown_fields_are_rejected(client: TestClient) -> None:
    response = client.put(
        f"{API}/admin/schedule/{MONDAY}",
        json={"prayers": TEST_PRAYERS, "status": "published"},
        headers=auth(ADMIN),
    )
    assert response.status_code == 422


def test_save_and_publish_write_audit_records_with_actor_and_values(client: TestClient) -> None:
    client.put(
        f"{API}/admin/schedule/{MONDAY}", json={"prayers": TEST_PRAYERS}, headers=auth(EDITOR)
    )
    client.post(f"{API}/admin/schedule/{MONDAY}/publish", json=CONFIRM, headers=auth(ADMIN))

    publish, save = audit_entries(client, "prayer_schedule")
    assert (save["action"], save["actor_role"], save["entity_id"]) == ("create", "editor", MONDAY)
    assert save["actor_email"].startswith("editor")
    assert save["request_id"]
    assert save["before_data"] == {"draft": []}
    assert len(save["after_data"]["draft"]) == 5

    assert (publish["action"], publish["actor_role"]) == ("publish", "admin")
    assert publish["before_data"] == {"published": []}
    fajr = next(p for p in publish["after_data"]["published"] if p["prayer_name"] == "fajr")
    assert fajr == {
        "prayer_name": "fajr",
        "azaan_time": "05:40:00",
        "jamaat_time": "06:00:00",
        "qaza_time": "06:50:00",
    }


def test_repeating_a_publish_is_a_safe_no_op(client: TestClient) -> None:
    publish_prayers(client, MONDAY)
    again = client.post(f"{API}/admin/schedule/{MONDAY}/publish", json=CONFIRM, headers=auth(ADMIN))
    assert again.status_code == 200
    assert again.json() == {"changed": False, "published_dates": [], "push_requested": False}
    assert len(audit_entries(client, "prayer_schedule")) == 2


def test_range_save_and_publish_store_values_per_date_with_one_audit_each(
    client: TestClient,
) -> None:
    saved = client.put(
        f"{API}/admin/schedule/range",
        json={"from": MONDAY, "to": "2026-12-02", "prayers": TEST_PRAYERS},
        headers=auth(ADMIN),
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["saved_dates"] == [MONDAY, "2026-12-01", "2026-12-02"]

    published = client.post(
        f"{API}/admin/schedule/range/publish",
        json={"from": MONDAY, "to": "2026-12-31", **CONFIRM},
        headers=auth(ADMIN),
    ).json()
    assert published["published_dates"] == [MONDAY, "2026-12-01", "2026-12-02"]

    actions = [(e["action"], e["entity_id"]) for e in audit_entries(client, "prayer_schedule")]
    assert sorted(a for a in actions if a[0] == "publish") == [
        ("publish", MONDAY),
        ("publish", "2026-12-01"),
        ("publish", "2026-12-02"),
    ]
    for day in (MONDAY, "2026-12-01", "2026-12-02"):
        public = client.get(f"{API}/public/schedule", params={"date": day}).json()
        assert len(public["prayers"]) == 5


def test_range_requests_are_bounded(client: TestClient) -> None:
    too_long = client.put(
        f"{API}/admin/schedule/range",
        json={"from": "2026-01-01", "to": "2026-12-31", "prayers": TEST_PRAYERS},
        headers=auth(ADMIN),
    )
    assert too_long.status_code == 400
    assert too_long.json()["code"] == "range_too_large"
    backwards = client.put(
        f"{API}/admin/schedule/range",
        json={"from": FRIDAY, "to": MONDAY, "prayers": TEST_PRAYERS},
        headers=auth(ADMIN),
    )
    assert backwards.status_code == 422


# ---------------------------------------------------------------- push on publish


def test_timing_push_goes_only_to_devices_that_allow_it_and_only_after_a_change(
    harness: Harness,
) -> None:
    client = harness.client
    _register_device(client, "ExponentPushToken[allowed]")
    _register_device(client, "ExponentPushToken[muted]", push_enabled=False)
    _register_device(client, "ExponentPushToken[denied]", notification_permission_status="denied")

    client.put(
        f"{API}/admin/schedule/{MONDAY}", json={"prayers": TEST_PRAYERS}, headers=auth(ADMIN)
    )
    silent = client.post(
        f"{API}/admin/schedule/{MONDAY}/publish", json=CONFIRM, headers=auth(ADMIN)
    )
    assert silent.json()["push_requested"] is False
    assert harness.push.sent == []

    client.put(
        f"{API}/admin/schedule/{MONDAY}", json={"prayers": TEST_PRAYERS[:1]}, headers=auth(ADMIN)
    )
    body = {**CONFIRM, "notify_worshippers": True}
    loud = client.post(f"{API}/admin/schedule/{MONDAY}/publish", json=body, headers=auth(ADMIN))
    assert loud.json()["push_requested"] is True
    assert len(harness.push.sent) == 1
    tokens, message = harness.push.sent[0]
    assert tokens == ["ExponentPushToken[allowed]"]
    assert message.title == "Prayer timings updated"

    # Nothing left to publish, so a repeat must not notify again.
    repeat = client.post(f"{API}/admin/schedule/{MONDAY}/publish", json=body, headers=auth(ADMIN))
    assert repeat.json()["push_requested"] is False
    assert len(harness.push.sent) == 1


def test_unregistered_tokens_are_cleared_after_a_push(harness: Harness) -> None:
    client = harness.client
    _register_device(client, "ExponentPushToken[gone]")
    harness.push.unregistered = ["ExponentPushToken[gone]"]
    body = {**CONFIRM, "notify_worshippers": True}

    for jamaat in ("06:00", "06:05"):
        prayers = [{"prayer_name": "fajr", "jamaat_time": jamaat}]
        client.put(f"{API}/admin/schedule/{MONDAY}", json={"prayers": prayers}, headers=auth(ADMIN))
        client.post(f"{API}/admin/schedule/{MONDAY}/publish", json=body, headers=auth(ADMIN))

    assert len(harness.push.sent) == 1


# ---------------------------------------------------------------- juma


def test_juma_draft_publish_and_list(client: TestClient) -> None:
    slots = [
        {"slot_number": 1, "azaan_time": "12:45", "jamaat_time": "13:15"},
        {"slot_number": 2, "jamaat_time": "14:00"},
    ]
    saved = client.put(f"{API}/admin/juma/{FRIDAY}", json={"slots": slots}, headers=auth(EDITOR))
    assert saved.status_code == 200
    assert saved.json()["has_unpublished_changes"] is True
    assert client.get(f"{API}/public/schedule", params={"date": FRIDAY}).json()["juma"] == []

    listing = client.get(f"{API}/admin/juma", headers=auth(ADMIN)).json()
    assert listing["in_force_effective_date"] is None
    assert [item["effective_date"] for item in listing["items"]] == [FRIDAY]

    client.post(f"{API}/admin/juma/{FRIDAY}/publish", json=CONFIRM, headers=auth(ADMIN))
    listing = client.get(f"{API}/admin/juma", headers=auth(ADMIN)).json()
    assert listing["in_force_effective_date"] == FRIDAY
    assert len(listing["items"][0]["published"]) == 2
    assert listing["items"][0]["draft"] == []


@pytest.mark.parametrize(
    "slots",
    [
        [{"slot_number": 2, "jamaat_time": "14:00"}],
        [{"slot_number": 1, "jamaat_time": "13:15"}, {"slot_number": 2, "jamaat_time": "13:15"}],
        [{"slot_number": 1, "jamaat_time": "13:15"}, {"slot_number": 1, "jamaat_time": "14:00"}],
        [{"slot_number": 3, "jamaat_time": "13:15"}],
        [{"slot_number": 1}],
        [{"slot_number": 1, "azaan_time": "13:30", "jamaat_time": "13:15"}],
        [],
    ],
    ids=["slot2-only", "slot2-not-later", "duplicate", "slot3", "no-jamaat", "azaan-late", "empty"],
)
def test_invalid_juma_input_is_rejected(client: TestClient, slots: list[dict]) -> None:
    response = client.put(f"{API}/admin/juma/{FRIDAY}", json={"slots": slots}, headers=auth(ADMIN))
    assert response.status_code == 422, response.text


def test_deleting_a_juma_entry_removes_it_and_is_audited(client: TestClient) -> None:
    publish_juma(client, FRIDAY, [{"slot_number": 1, "jamaat_time": "13:15"}])
    deleted = client.delete(f"{API}/admin/juma/{FRIDAY}", headers=auth(ADMIN))
    assert deleted.status_code == 204
    assert client.get(f"{API}/public/schedule", params={"date": FRIDAY}).json()["juma"] == []
    assert audit_entries(client, "juma_schedule")[0]["action"] == "delete"
    missing = client.delete(f"{API}/admin/juma/{FRIDAY}", headers=auth(ADMIN))
    assert missing.status_code == 404


# ---------------------------------------------------------------- prayer periods

TEST_PERIODS = [
    {"period_name": "tulu", "start_time": "06:55", "end_time": "07:15"},
    {"period_name": "zawaal", "start_time": "12:20", "end_time": "12:30", "description": "Test"},
    {"period_name": "gurub", "start_time": "17:50", "end_time": "18:05"},
]


def test_periods_draft_publish_replace_and_delete(client: TestClient) -> None:
    saved = client.put(
        f"{API}/admin/prayer-periods/{MONDAY}", json={"periods": TEST_PERIODS}, headers=auth(EDITOR)
    )
    assert saved.status_code == 200
    assert client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()["periods"] == []

    client.post(f"{API}/admin/prayer-periods/{MONDAY}/publish", json=CONFIRM, headers=auth(ADMIN))
    public = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()
    assert [p["period_name"] for p in public["periods"]] == ["tulu", "zawaal", "gurub"]
    assert public["periods"][1]["description"] == "Test"

    # Saving a smaller set and publishing replaces the published set for that date.
    client.put(
        f"{API}/admin/prayer-periods/{MONDAY}",
        json={"periods": TEST_PERIODS[:1]},
        headers=auth(ADMIN),
    )
    client.post(f"{API}/admin/prayer-periods/{MONDAY}/publish", json=CONFIRM, headers=auth(ADMIN))
    public = client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()
    assert [p["period_name"] for p in public["periods"]] == ["tulu"]

    assert (
        client.delete(f"{API}/admin/prayer-periods/{MONDAY}", headers=auth(ADMIN)).status_code
        == 204
    )
    assert client.get(f"{API}/public/schedule", params={"date": MONDAY}).json()["periods"] == []
    actions = [entry["action"] for entry in audit_entries(client, "prayer_periods")]
    # Publishing clears the draft, so the second save starts a new draft ("create").
    assert actions == ["delete", "publish", "create", "publish", "create"]


def test_periods_range_save_and_publish(client: TestClient) -> None:
    saved = client.put(
        f"{API}/admin/prayer-periods/range",
        json={"from": MONDAY, "to": "2026-12-01", "periods": TEST_PERIODS},
        headers=auth(ADMIN),
    )
    assert saved.json()["saved_dates"] == [MONDAY, "2026-12-01"]
    published = client.post(
        f"{API}/admin/prayer-periods/range/publish",
        json={"from": MONDAY, "to": "2026-12-01", **CONFIRM},
        headers=auth(ADMIN),
    )
    assert published.json()["published_dates"] == [MONDAY, "2026-12-01"]


def test_duplicate_periods_are_rejected(client: TestClient) -> None:
    response = client.put(
        f"{API}/admin/prayer-periods/{MONDAY}",
        json={"periods": [TEST_PERIODS[0], TEST_PERIODS[0]]},
        headers=auth(ADMIN),
    )
    assert response.status_code == 422


# ---------------------------------------------------------------- ramadan


def _ramadan_day(day: int, date: str, sehri: str = "05:45", iftar: str = "18:35") -> dict:
    return {
        "ramadan_day": day,
        "gregorian_date": date,
        "sehri_end_time": sehri,
        "iftar_time": iftar,
    }


def test_ramadan_schedule_is_replaced_as_a_whole(client: TestClient) -> None:
    first = [_ramadan_day(1, "2027-02-08"), _ramadan_day(2, "2027-02-09")]
    client.put(f"{API}/admin/ramadan/schedule", json={"days": first}, headers=auth(ADMIN))
    client.post(f"{API}/admin/ramadan/schedule/publish", json=CONFIRM, headers=auth(ADMIN))

    # The moon was sighted a day later, so every date shifts by one.
    shifted = [_ramadan_day(1, "2027-02-09"), _ramadan_day(2, "2027-02-10")]
    draft = client.put(
        f"{API}/admin/ramadan/schedule", json={"days": shifted}, headers=auth(ADMIN)
    ).json()
    assert draft["has_unpublished_changes"] is True
    assert [d["gregorian_date"] for d in draft["published"]] == ["2027-02-08", "2027-02-09"]

    result = client.post(
        f"{API}/admin/ramadan/schedule/publish", json=CONFIRM, headers=auth(ADMIN)
    ).json()
    assert result["published_dates"] == ["2027-02-09", "2027-02-10"]
    after = client.get(f"{API}/admin/ramadan", headers=auth(ADMIN)).json()
    assert [(d["ramadan_day"], d["gregorian_date"]) for d in after["published"]] == [
        (1, "2027-02-09"),
        (2, "2027-02-10"),
    ]
    assert after["draft"] == []

    repeat = client.post(f"{API}/admin/ramadan/schedule/publish", json=CONFIRM, headers=auth(ADMIN))
    assert repeat.json()["changed"] is False


@pytest.mark.parametrize(
    "days",
    [
        [_ramadan_day(1, "2027-02-08", sehri="19:00")],
        [_ramadan_day(1, "2027-02-08"), _ramadan_day(1, "2027-02-09")],
        [_ramadan_day(1, "2027-02-09"), _ramadan_day(2, "2027-02-08")],
        [_ramadan_day(31, "2027-02-08")],
        [],
    ],
    ids=["sehri-after-iftar", "duplicate-day", "dates-out-of-order", "day-31", "empty"],
)
def test_invalid_ramadan_input_is_rejected(client: TestClient, days: list[dict]) -> None:
    response = client.put(f"{API}/admin/ramadan/schedule", json={"days": days}, headers=auth(ADMIN))
    assert response.status_code == 422, response.text
