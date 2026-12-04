"""Read-only health and usage check of the Supabase project named in .env.

Run from the backend folder:

    python -m scripts.check_supabase

It changes nothing. It checks that what the app relies on is in place
(extensions, the hourly job, who may call which function, stored settings) and
shows how much of the free plan's database space is used. It prints names and
counts only, never a secret, a push token or an email address.

Exit code 0 means every check passed.
"""

import sys

from sqlalchemy import Connection, text

from app.core.config import get_settings
from app.db.engine import Database, build_engine

# Supabase free plan. Egress (5 GB a month) and monthly active users (50,000)
# are shown on the Supabase dashboard under Usage; they cannot be read here.
FREE_PLAN_DATABASE_BYTES = 500 * 1024 * 1024
WARN_AT = 0.7

PUBLIC_FUNCTIONS = {
    "public_content_version",
    "public_days",
    "public_masjid_id",
    "public_snapshot",
    "register_device",
}
EXTENSIONS = ("pg_net", "pg_cron", "http", "supabase_vault", "pgcrypto")
REQUIRED_SECRETS = ("alfalaah_project_url", "alfalaah_service_key")
SWEEP_JOB = "alfalaah-push-sweep"

# Device rows: new sign-ups stop at this many (see register_device).
DEVICE_LIMIT = 50_000


class Report:
    def __init__(self) -> None:
        self.failed = 0
        self.warned = 0

    def ok(self, message: str) -> None:
        print(f"  ok       {message}")

    def warn(self, message: str) -> None:
        self.warned += 1
        print(f"  WARNING  {message}")

    def fail(self, message: str) -> None:
        self.failed += 1
        print(f"  FAILED   {message}")

    def check(self, passed: bool, message: str, problem: str = "") -> None:
        if passed:
            self.ok(message)
        else:
            self.fail(f"{message}{': ' + problem if problem else ''}")


def megabytes(size: int) -> str:
    return f"{size / (1024 * 1024):.1f} MB"


def callable_by(conn: Connection, role: str) -> set[str]:
    rows = conn.execute(
        text(
            """
            SELECT DISTINCT p.proname
            FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.prorettype <> 'trigger'::regtype
              AND has_function_privilege(:role, p.oid, 'EXECUTE')
            """
        ),
        {"role": role},
    )
    return {row[0] for row in rows}


def check_structure(conn: Connection, report: Report) -> None:
    print("Structure")
    installed = {row[0] for row in conn.execute(text("SELECT extname FROM pg_extension"))}
    for name in EXTENSIONS:
        report.check(name in installed, f"extension {name} is installed")

    tables = conn.execute(
        text(
            """
            SELECT c.relname, c.relrowsecurity
            FROM pg_class c
            WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
            ORDER BY c.relname
            """
        )
    ).all()
    without_rls = [name for name, enabled in tables if not enabled]
    report.check(
        not without_rls,
        f"row level security is on for all {len(tables)} tables",
        ", ".join(without_rls),
    )

    writable = conn.execute(
        text(
            """
            SELECT DISTINCT c.relname
            FROM pg_class c, unnest(ARRAY['anon', 'authenticated']) AS r(role),
                 unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p(privilege)
            WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
              AND has_table_privilege(r.role, c.oid, p.privilege)
            """
        )
    ).all()
    report.check(
        not writable,
        "the app cannot write to any table directly",
        ", ".join(row[0] for row in writable),
    )

    anon = callable_by(conn, "anon")
    report.check(
        anon == PUBLIC_FUNCTIONS,
        "without signing in, only the public reads and device sign-up can be called",
        ", ".join(sorted(anon ^ PUBLIC_FUNCTIONS)),
    )
    signed_in = callable_by(conn, "authenticated")
    unexpected = {name for name in signed_in - PUBLIC_FUNCTIONS if not name.startswith("admin_")}
    admin_count = len([name for name in signed_in if name.startswith("admin_")])
    report.check(
        not unexpected and admin_count >= 40,
        f"signed in, only those and the {admin_count} admin functions can be called",
        ", ".join(sorted(unexpected)),
    )

    loose = conn.execute(
        text(
            """
            SELECT p.proname
            FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
              AND NOT EXISTS (
                  SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) AS c(setting)
                  WHERE c.setting LIKE 'search_path=%'
              )
            """
        )
    ).all()
    report.check(
        not loose,
        "every function that runs with its owner's rights pins its search path",
        ", ".join(row[0] for row in loose),
    )

    unguarded = conn.execute(
        text(
            """
            SELECT p.proname
            FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'admin\\_%'
              AND (NOT p.prosecdef OR split_part(p.prosrc, 'BEGIN', 1) NOT LIKE '%adm_enter(%')
            """
        )
    ).all()
    report.check(
        not unguarded,
        "every admin function checks the caller's role first",
        ", ".join(row[0] for row in unguarded),
    )


def check_settings(conn: Connection, report: Report) -> None:
    print("Settings")
    masjids = conn.execute(text("SELECT count(*) FROM masjids WHERE is_active")).scalar_one()
    report.check(masjids == 1, "exactly one active masjid", f"found {masjids}")
    owners = conn.execute(
        text("SELECT count(*) FROM admin_profiles WHERE role = 'owner' AND is_active")
    ).scalar_one()
    report.check(owners >= 1, f"{owners} active owner account(s)")

    stored = {
        row[0]
        for row in conn.execute(
            text("SELECT name FROM vault.secrets WHERE name LIKE 'alfalaah\\_%'")
        )
    }
    for name in REQUIRED_SECRETS:
        report.check(
            name in stored,
            f"setting {name} is stored in Vault",
            "run: python -m scripts.store_secrets",
        )

    job = conn.execute(
        text("SELECT schedule, active FROM cron.job WHERE jobname = :name"), {"name": SWEEP_JOB}
    ).one_or_none()
    report.check(job is not None and job.active, "the hourly push housekeeping job is scheduled")
    if job is not None:
        last = conn.execute(
            text(
                """
                SELECT d.status, d.end_time
                FROM cron.job_run_details d
                JOIN cron.job j ON j.jobid = d.jobid
                WHERE j.jobname = :name
                ORDER BY d.start_time DESC
                LIMIT 1
                """
            ),
            {"name": SWEEP_JOB},
        ).one_or_none()
        if last is None:
            report.ok("the hourly job has not run yet (it runs at 7 minutes past each hour)")
        else:
            report.check(
                last.status == "succeeded",
                f"the hourly job last finished at {last.end_time:%Y-%m-%d %H:%M} UTC",
                f"status {last.status}",
            )


def check_usage(conn: Connection, report: Report) -> None:
    print("Usage (free plan)")
    size = conn.execute(text("SELECT pg_database_size(current_database())")).scalar_one()
    share = size / FREE_PLAN_DATABASE_BYTES
    message = f"database size {megabytes(size)} of 500 MB ({share:.0%})"
    if share >= 1:
        report.fail(message)
    elif share >= WARN_AT:
        report.warn(message)
    else:
        report.ok(message)

    biggest = conn.execute(
        text(
            """
            SELECT c.relname, pg_total_relation_size(c.oid) AS size, c.reltuples::bigint AS estimate
            FROM pg_class c
            WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
            ORDER BY size DESC
            LIMIT 5
            """
        )
    ).all()
    for name, table_size, _estimate in biggest:
        rows = conn.execute(text(f'SELECT count(*) FROM public."{name}"')).scalar_one()
        print(f"           {name}: {rows} rows, {megabytes(table_size)}")

    devices = conn.execute(text("SELECT count(*) FROM notification_devices")).scalar_one()
    enabled = conn.execute(
        text("SELECT count(*) FROM notification_devices WHERE push_enabled")
    ).scalar_one()
    message = f"{devices} registered phones ({enabled} with push on); the limit is {DEVICE_LIMIT}"
    if devices >= DEVICE_LIMIT * WARN_AT:
        report.warn(message)
    else:
        report.ok(message)

    accounts = conn.execute(text("SELECT count(*) FROM auth.users")).scalar_one()
    report.ok(f"{accounts} sign-in account(s); the free plan allows 50,000 active a month")

    unanswered = conn.execute(
        text(
            """
            SELECT count(*) FROM push_batches
            WHERE checked_at IS NOT NULL AND outcome <> 'sent'
              AND created_at > now() - INTERVAL '7 days'
            """
        )
    ).scalar_one()
    if unanswered:
        report.warn(f"{unanswered} push request(s) in the last 7 days were not accepted by Expo")
    else:
        report.ok("no failed push requests in the last 7 days")
    print("           Egress and active users: see Usage on the Supabase dashboard.")


def main() -> int:
    settings = get_settings()
    if not settings.database_url:
        print("DATABASE_URL is not set in the environment or .env file.")
        return 2

    report = Report()
    database = Database(build_engine(settings.database_url))
    with database.transaction() as conn:
        conn.execute(text("SET TRANSACTION READ ONLY"))
        check_structure(conn, report)
        check_settings(conn, report)
        check_usage(conn, report)

    print()
    if report.failed:
        print(f"{report.failed} check(s) failed.")
        return 1
    print("All checks passed." + (f" {report.warned} warning(s)." if report.warned else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
