from datetime import UTC, date, datetime, time
from uuid import uuid4

import pytest

from app.core.rate_limit import RateLimiter
from app.core.security import SupabaseTokenVerifier
from app.db.engine import normalise_database_url
from app.db.types import UtcDateTime
from app.services.audit import to_jsonable
from app.services.context import ROLE_CAPABILITIES
from app.services.hijri import compute_hijri
from tests.conftest import JWT_SECRET, make_token

# ---------------------------------------------------------------- hijri


def test_hijri_base_value() -> None:
    result = compute_hijri(date(2026, 11, 30))
    assert result is not None
    assert (result.year, result.month, result.day) == (1448, 6, 20)
    assert result.label == "20 Jumada al-Thani 1448 AH"
    assert result.is_override is False


@pytest.mark.parametrize(
    ("adjustment", "expected_day"), [(-2, 18), (-1, 19), (0, 20), (1, 21), (2, 22)]
)
def test_hijri_adjustment_shifts_by_whole_days(adjustment: int, expected_day: int) -> None:
    result = compute_hijri(date(2026, 11, 30), adjustment)
    assert result is not None
    assert result.day == expected_day


def test_hijri_adjustment_crosses_a_month_boundary() -> None:
    first_of_ramadan = date(2027, 2, 8)
    base = compute_hijri(first_of_ramadan)
    earlier = compute_hijri(first_of_ramadan, -1)
    assert base is not None and earlier is not None
    assert (base.month, base.day) == (9, 1)
    assert earlier.month == 8
    assert earlier.day in (29, 30)


def test_hijri_override_wins_over_adjustment() -> None:
    override = {"hijri_year": 1448, "hijri_month": 7, "hijri_day": 1}
    result = compute_hijri(date(2026, 11, 30), 2, override)
    assert result is not None
    assert result.label == "1 Rajab 1448 AH"
    assert result.is_override is True


def test_hijri_out_of_supported_range_returns_none() -> None:
    assert compute_hijri(date(1900, 1, 1)) is None
    assert compute_hijri(date(2100, 1, 1)) is None


# ---------------------------------------------------------------- token verifier


def test_verifier_accepts_a_valid_token() -> None:
    user_id = uuid4()
    user = SupabaseTokenVerifier(jwt_secret=JWT_SECRET).verify(make_token(user_id))
    assert user.id == user_id
    assert user.email == f"{user_id}@example.test"


def test_verifier_checks_the_issuer_when_configured() -> None:
    verifier = SupabaseTokenVerifier(jwt_secret=JWT_SECRET, issuer="https://example.test/auth/v1")
    with pytest.raises(Exception) as error:
        verifier.verify(make_token(uuid4()))
    assert getattr(error.value, "status_code", None) == 401


def test_verifier_without_any_key_reports_not_configured() -> None:
    with pytest.raises(Exception) as error:
        SupabaseTokenVerifier().verify(make_token(uuid4()))
    assert getattr(error.value, "code", None) == "auth_not_configured"


def test_hs256_tokens_are_refused_when_only_asymmetric_keys_are_configured() -> None:
    verifier = SupabaseTokenVerifier(jwks_url="https://example.test/.well-known/jwks.json")
    with pytest.raises(Exception) as error:
        verifier.verify(make_token(uuid4()))
    assert getattr(error.value, "status_code", None) == 401


# ---------------------------------------------------------------- small pieces


def test_rate_limiter_uses_a_sliding_window() -> None:
    now = [0.0]
    limiter = RateLimiter(time_source=lambda: now[0])
    assert [limiter.allow("k", 2, 60) for _ in range(3)] == [True, True, False]
    assert limiter.allow("other", 2, 60) is True
    now[0] = 61.0
    assert limiter.allow("k", 2, 60) is True


def test_roles_are_strictly_nested() -> None:
    assert ROLE_CAPABILITIES["editor"] < ROLE_CAPABILITIES["admin"] < ROLE_CAPABILITIES["owner"]
    assert "content.publish" not in ROLE_CAPABILITIES["editor"]
    assert "users.manage" not in ROLE_CAPABILITIES["admin"]


def test_audit_values_are_json_safe_and_redacted() -> None:
    value = {
        "id": uuid4(),
        "prayer_date": date(2026, 11, 30),
        "jamaat_time": time(6, 0),
        "published_at": datetime(2026, 11, 30, 6, 30, tzinfo=UTC),
        "password": "secret",
        "push_token": "ExponentPushToken[x]",
        "nested": [{"qaza_time": None}],
    }
    assert to_jsonable(value) == {
        "prayer_date": "2026-11-30",
        "jamaat_time": "06:00:00",
        "published_at": "2026-11-30T06:30:00+00:00",
        "password": "[redacted]",
        "push_token": "[redacted]",
        "nested": [{"qaza_time": None}],
    }


def test_database_url_is_normalised_to_the_psycopg_driver() -> None:
    assert normalise_database_url("postgres://u:p@h/db") == "postgresql+psycopg://u:p@h/db"
    assert normalise_database_url("postgresql://u:p@h/db") == "postgresql+psycopg://u:p@h/db"
    assert normalise_database_url("sqlite://") == "sqlite://"


def test_naive_datetimes_cannot_be_stored() -> None:
    with pytest.raises(ValueError):
        UtcDateTime().process_bind_param(datetime(2026, 11, 30, 6, 30), None)  # type: ignore[arg-type]
