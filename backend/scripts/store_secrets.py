"""Copies the settings the database needs into Supabase Vault.

The admin area runs inside Supabase. One action there needs the Supabase
secret key: the owner creating a sign-in account for a new admin. The key is
kept encrypted in Supabase Vault, inside the same Supabase project that issued
it, and is never put in the app.

Run from the backend folder, once, and again whenever the secret key is
rotated:

    python -m scripts.store_secrets

It reads SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and (optional)
EXPO_ACCESS_TOKEN from .env. Values are sent as query parameters and are never
printed.

To remove a secret again:

    python -m scripts.store_secrets --remove alfalaah_service_key
"""

import argparse
import sys

from sqlalchemy import text

from app.core.config import get_settings
from app.db.engine import Database, build_engine

PROJECT_URL = "alfalaah_project_url"
SERVICE_KEY = "alfalaah_service_key"
EXPO_ACCESS_TOKEN = "alfalaah_expo_access_token"

DESCRIPTIONS = {
    PROJECT_URL: "Al-Falaah: address of this Supabase project",
    SERVICE_KEY: "Al-Falaah: secret key, used only to create admin sign-in accounts",
    EXPO_ACCESS_TOKEN: "Al-Falaah: Expo access token for push (optional)",
}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--remove", choices=sorted(DESCRIPTIONS), help="Delete one stored secret.")
    args = parser.parse_args()

    settings = get_settings()
    if not settings.database_url:
        print("DATABASE_URL is not set in the environment or .env file.")
        return 2

    database = Database(build_engine(settings.database_url))

    if args.remove:
        with database.transaction() as conn:
            removed = conn.execute(
                text("DELETE FROM vault.secrets WHERE name = :name"), {"name": args.remove}
            ).rowcount
        print(f"{args.remove}: {'removed' if removed else 'was not stored'}.")
        return 0

    missing = [
        name
        for name, value in (
            ("SUPABASE_URL", settings.supabase_url),
            ("SUPABASE_SERVICE_ROLE_KEY", settings.supabase_service_role_key),
        )
        if not value
    ]
    if missing:
        print("Missing settings in the environment or .env file: " + ", ".join(missing))
        return 2
    if not settings.supabase_url.startswith("https://"):
        print("SUPABASE_URL must start with https://")
        return 2

    values = {
        PROJECT_URL: settings.supabase_url.strip().rstrip("/"),
        SERVICE_KEY: settings.supabase_service_role_key.strip(),
        EXPO_ACCESS_TOKEN: settings.expo_access_token.strip(),
    }

    with database.transaction() as conn:
        for name, value in values.items():
            existing = conn.execute(
                text("SELECT id FROM vault.secrets WHERE name = :name"), {"name": name}
            ).scalar_one_or_none()
            if not value:
                # An optional value that is no longer set must not linger.
                if existing is not None:
                    conn.execute(text("DELETE FROM vault.secrets WHERE id = :id"), {"id": existing})
                    print(f"{name}: removed (no value in .env).")
                else:
                    print(f"{name}: skipped (no value in .env).")
                continue
            if existing is None:
                conn.execute(
                    text("SELECT vault.create_secret(:value, :name, :description)"),
                    {"value": value, "name": name, "description": DESCRIPTIONS[name]},
                )
                print(f"{name}: stored.")
            else:
                conn.execute(
                    text("SELECT vault.update_secret(:id, :value, :name, :description)"),
                    {
                        "id": existing,
                        "value": value,
                        "name": name,
                        "description": DESCRIPTIONS[name],
                    },
                )
                print(f"{name}: updated.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
