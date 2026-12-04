"""End-to-end check of the live Supabase project, cleaning up after itself.

Run from the backend folder after applying migrations, and again after the
secret key is rotated and stored with scripts.store_secrets:

    python -m scripts.smoke_test_supabase

What it does:
  1. Calls the Data API the way the app does, with the publishable key from
     apps/ios/.env: public read, admin function without signing in (must be
     refused), invalid and valid device sign-up.
  2. Runs the admin functions as the owner and as a stranger inside a
     transaction that is rolled back, so nothing is changed.
  3. Sends one push to a made-up token through Expo and checks that the
     answer switches that token off. Skipped if any real phone has push on,
     so worshippers are never notified by this script.
  4. Creates a throwaway sign-in account through the database (the path the
     owner's "add admin" uses) and deletes it again. The address is a "+tag"
     form of the owner's own email; no email is sent.

It removes the test phone, the push record and the throwaway account before
it ends. It never prints a key, a password, a token or an email address.

Exit code 0 means every check passed.
"""

import argparse
import json
import secrets
import sys
import time
from pathlib import Path
from uuid import UUID, uuid4

import httpx
from sqlalchemy import Connection, Engine, text
from sqlalchemy.exc import DBAPIError

from app.core.config import get_settings
from app.db.engine import build_engine

APP_ENV_FILE = Path(__file__).resolve().parents[2] / "apps" / "ios" / ".env"
TEST_TOKEN_PREFIX = "ExponentPushToken[alfalaah-smoke-test-"
TEST_EMAIL_TAG = "+alfalaah-smoke-test-"
PUSH_WAIT_SECONDS = 45


class Report:
    def __init__(self) -> None:
        self.failed = 0

    def check(self, passed: bool, message: str, problem: object = "") -> bool:
        if passed:
            print(f"  ok       {message}")
        else:
            self.failed += 1
            print(f"  FAILED   {message}{': ' + str(problem) if problem else ''}")
        return passed

    def skip(self, message: str) -> None:
        print(f"  skipped  {message}")


def read_app_env() -> dict[str, str]:
    """Public values from apps/ios/.env (the project address and publishable key)."""
    values: dict[str, str] = {}
    try:
        lines = APP_ENV_FILE.read_text(encoding="utf-8").splitlines()
    except OSError:
        return values
    for line in lines:
        name, separator, value = line.partition("=")
        if separator and not name.lstrip().startswith("#"):
            values[name.strip()] = value.strip().strip("\"'")
    return values


def sqlstate(error: DBAPIError) -> str:
    return getattr(error.orig, "sqlstate", "") or ""


# ---------------------------------------------------------------- 1. Data API


def check_data_api(report: Report, installation_id: UUID, token: str) -> bool:
    """Returns True when the test phone was registered (and so must be cleaned up)."""
    print("Data API, as the app calls it")
    env = read_app_env()
    url = env.get("EXPO_PUBLIC_SUPABASE_URL", "").rstrip("/")
    key = env.get("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "")
    if not url or not key:
        report.skip("apps/ios/.env has no Supabase address or publishable key")
        return False

    headers = {"apikey": key, "Content-Type": "application/json", "Accept": "application/json"}

    def rpc(name: str, body: dict[str, object]) -> httpx.Response:
        return httpx.post(f"{url}/rest/v1/rpc/{name}", headers=headers, json=body, timeout=20.0)

    try:
        version = rpc("public_content_version", {})
        report.check(version.status_code == 200, "public read answers", version.status_code)

        me = rpc("admin_me", {})
        report.check(
            me.status_code in (401, 403),
            "an admin function is refused without signing in",
            me.status_code,
        )

        internal = rpc("push_sweep", {})
        report.check(
            internal.status_code in (401, 403, 404),
            "an internal function cannot be called",
            internal.status_code,
        )

        bad = rpc(
            "register_device",
            {
                "p_installation_id": str(installation_id),
                "p_registration": {
                    "push_token": token,
                    "notification_permission_status": "granted",
                    "push_enabled": True,
                    "location": "0,0",
                },
            },
        )
        bad_body = bad.json() if bad.content else {}
        report.check(
            bad.status_code == 422 and bad_body.get("hint") == "validation_error",
            "an unknown field is refused with status 422 and a readable message",
            f"{bad.status_code} {bad_body.get('hint')}",
        )

        good = rpc(
            "register_device",
            {
                "p_installation_id": str(installation_id),
                "p_registration": {
                    "push_token": token,
                    "app_version": "0.0.0",
                    "notification_permission_status": "granted",
                    "push_enabled": True,
                },
            },
        )
        registered = good.status_code == 200 and good.json().get("push_enabled") is True
        report.check(registered, "a phone can sign up for pushes", good.status_code)
        return good.status_code == 200
    except httpx.HTTPError as error:
        report.check(False, "the Data API could be reached", type(error).__name__)
        return False


# ---------------------------------------------------------------- 2. admin functions


def as_user(conn: Connection, user_id: UUID) -> None:
    """Makes this transaction look like a Data API call by that signed-in user."""
    claims = json.dumps({"sub": str(user_id), "role": "authenticated"})
    conn.execute(text("SELECT set_config('request.jwt.claims', :claims, true)"), {"claims": claims})
    conn.execute(
        text("SELECT set_config('request.jwt.claim.sub', :sub, true)"), {"sub": str(user_id)}
    )
    conn.execute(text("SET LOCAL ROLE authenticated"))


def check_admin_functions(report: Report, engine: Engine, owner_id: UUID) -> None:
    print("Admin functions (inside a transaction that is rolled back)")
    reads = [
        "admin_me()",
        "admin_schedule_day(current_date)",
        "admin_juma_list()",
        "admin_periods_day(current_date)",
        "admin_hijri()",
        "admin_events_list()",
        "admin_announcements_list()",
        "admin_ramadan()",
        "admin_users_list()",
        "admin_audit_logs()",
    ]
    with engine.connect() as conn:
        transaction = conn.begin()
        try:
            as_user(conn, owner_id)
            failures = []
            for call in reads:
                try:
                    with conn.begin_nested():
                        result = conn.execute(text(f"SELECT {call}")).scalar_one()
                    if not isinstance(result, dict):
                        failures.append(f"{call} returned no object")
                except DBAPIError as error:
                    failures.append(f"{call}: {sqlstate(error)}")
            report.check(not failures, f"the owner can read all {len(reads)} views", failures)

            try:
                with conn.begin_nested():
                    current = conn.execute(text("SELECT admin_hijri()")).scalar_one()
                    conn.execute(
                        text("SELECT admin_hijri_save_adjustment(:days)"),
                        {"days": current["adjustment_days"]},
                    )
                    logged = conn.execute(
                        text("SELECT (admin_audit_logs(1, 0, 'hijri_settings') -> 'items' -> 0)")
                    ).scalar_one()
                report.check(
                    logged is not None and logged["actor_auth_user_id"] == str(owner_id),
                    "a save by the owner works and is written to the audit log",
                )
            except DBAPIError as error:
                report.check(False, "a save by the owner works", sqlstate(error))

            try:
                with conn.begin_nested():
                    conn.execute(text("UPDATE masjids SET name = name"))
                report.check(False, "the owner cannot write to a table directly")
            except DBAPIError as error:
                report.check(
                    sqlstate(error) == "42501",
                    "the owner cannot write to a table directly",
                    sqlstate(error),
                )
        finally:
            transaction.rollback()

    with engine.connect() as conn:
        transaction = conn.begin()
        try:
            as_user(conn, uuid4())
            try:
                conn.execute(text("SELECT admin_me()"))
                report.check(False, "a signed-in stranger is refused")
            except DBAPIError as error:
                report.check(
                    sqlstate(error) == "PT403", "a signed-in stranger is refused", sqlstate(error)
                )
        finally:
            transaction.rollback()


# ---------------------------------------------------------------- 3. push round trip


def check_push(
    report: Report, engine: Engine, masjid_id: UUID, owner_id: UUID, installation_id: UUID
) -> None:
    print("Push through Expo (to a made-up token)")
    with engine.begin() as conn:
        real_phones = conn.execute(
            text(
                """
                SELECT count(*) FROM notification_devices
                WHERE push_enabled AND user_installation_id <> :installation
                """
            ),
            {"installation": installation_id},
        ).scalar_one()
    if real_phones:
        report.skip(f"{real_phones} real phone(s) have push on; not sending a test push")
        return

    with engine.begin() as conn:
        queued = conn.execute(
            text(
                "SELECT push_send(:masjid, :owner, 'Al-Falaah check', 'Test message', '{}'::jsonb)"
            ),
            {"masjid": masjid_id, "owner": owner_id},
        ).scalar_one()
    if not report.check(queued == 1, "the push was handed to the sender", f"queued {queued}"):
        return

    outcome = None
    deadline = time.monotonic() + PUSH_WAIT_SECONDS
    while time.monotonic() < deadline:
        time.sleep(3)
        with engine.begin() as conn:
            conn.execute(text("SELECT push_sweep()"))
            outcome = conn.execute(
                text(
                    """
                    SELECT b.outcome
                    FROM push_batches b
                    JOIN notification_devices d ON d.id = ANY (b.device_ids)
                    WHERE d.user_installation_id = :installation AND b.checked_at IS NOT NULL
                    """
                ),
                {"installation": installation_id},
            ).scalar_one_or_none()
        if outcome is not None:
            break
    report.check(outcome == "sent", "Expo answered the request", f"outcome {outcome}")

    with engine.begin() as conn:
        device = conn.execute(
            text(
                """
                SELECT push_enabled, push_token IS NULL AS token_cleared
                FROM notification_devices WHERE user_installation_id = :installation
                """
            ),
            {"installation": installation_id},
        ).one_or_none()
    report.check(
        device is not None and not device.push_enabled and device.token_cleared,
        "the made-up token was switched off after Expo said it is not registered",
    )


# ---------------------------------------------------------------- 4. account creation


def check_account_creation(report: Report, engine: Engine, owner_email: str) -> None:
    print('Creating a sign-in account (the owner\'s "add admin")')
    # A "+tag" address of the owner's own mailbox: the sign-in service accepts
    # it, and no email is sent because the account is created as confirmed.
    local, _, domain = owner_email.partition("@")
    email = f"{local.split('+')[0]}{TEST_EMAIL_TAG}{secrets.token_hex(6)}@{domain}"
    password = secrets.token_urlsafe(24)
    created: UUID | None = None
    try:
        with engine.begin() as conn:
            created = conn.execute(
                text("SELECT adm_auth_create_user(:email, :password)"),
                {"email": email, "password": password},
            ).scalar_one()
        report.check(created is not None, "the sign-in service created a throwaway account")
    except DBAPIError as error:
        hint = getattr(getattr(error.orig, "diag", None), "message_hint", "") or ""
        report.check(
            False, "the sign-in service created a throwaway account", hint or sqlstate(error)
        )
        return
    finally:
        if created is not None:
            with engine.begin() as conn:
                removed = conn.execute(
                    text("DELETE FROM auth.users WHERE id = :id AND email = :email"),
                    {"id": created, "email": email},
                ).rowcount
            report.check(removed == 1, "the throwaway account was deleted again")


# ---------------------------------------------------------------- clean-up


def clean_up(engine: Engine, installation_id: UUID) -> None:
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                DELETE FROM push_messages m
                USING push_batches b, notification_devices d
                WHERE b.message_id = m.id AND d.id = ANY (b.device_ids)
                  AND d.user_installation_id = :installation
                """
            ),
            {"installation": installation_id},
        )
        conn.execute(
            text("DELETE FROM notification_devices WHERE user_installation_id = :installation"),
            {"installation": installation_id},
        )
        leftovers = conn.execute(
            text(
                """
                SELECT
                  (SELECT count(*) FROM notification_devices WHERE push_token LIKE :token),
                  (SELECT count(*) FROM auth.users WHERE email LIKE :email)
                """
            ),
            {"token": TEST_TOKEN_PREFIX + "%", "email": "%" + TEST_EMAIL_TAG + "%"},
        ).one()
    if any(leftovers):
        print(
            f"  WARNING  left behind: {leftovers[0]} test phone(s), {leftovers[1]} test account(s)"
        )
    else:
        print("  ok       nothing from this check is left in the database")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--skip-push", action="store_true", help="Do not send the test push.")
    parser.add_argument(
        "--skip-account", action="store_true", help="Do not create the throwaway account."
    )
    args = parser.parse_args()

    settings = get_settings()
    if not settings.database_url:
        print("DATABASE_URL is not set in the environment or .env file.")
        return 2

    engine = build_engine(settings.database_url)
    with engine.begin() as conn:
        masjid_id = conn.execute(text("SELECT public_masjid_id()")).scalar_one()
        owner = conn.execute(
            text(
                """
                SELECT auth_user_id, email FROM admin_profiles
                WHERE masjid_id = :masjid AND role = 'owner' AND is_active
                ORDER BY created_at LIMIT 1
                """
            ),
            {"masjid": masjid_id},
        ).one_or_none()
    if masjid_id is None or owner is None:
        print("There is no active masjid with an active owner yet. Run scripts.bootstrap first.")
        return 2
    owner_id = owner.auth_user_id

    report = Report()
    installation_id = uuid4()
    token = f"{TEST_TOKEN_PREFIX}{secrets.token_hex(6)}]"
    try:
        registered = check_data_api(report, installation_id, token)
        check_admin_functions(report, engine, owner_id)
        if args.skip_push:
            report.skip("the test push (--skip-push)")
        elif not registered:
            report.skip("the test push (the test phone was not registered)")
        else:
            check_push(report, engine, masjid_id, owner_id, installation_id)
        if args.skip_account:
            report.skip("the throwaway account (--skip-account)")
        else:
            check_account_creation(report, engine, owner.email)
    finally:
        print("Clean-up")
        clean_up(engine, installation_id)
        engine.dispose()

    print()
    if report.failed:
        print(f"{report.failed} check(s) failed.")
        return 1
    print("All checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
