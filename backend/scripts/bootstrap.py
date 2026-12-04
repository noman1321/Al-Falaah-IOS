"""Creates the masjid row and the first owner account.

Run once, from the backend folder, after the migrations have been applied and
the .env file is filled in:

    python -m scripts.bootstrap --masjid-name "<official masjid name>" \
        --masjid-slug "<short-name>" --owner-email "<dedicated admin email>" \
        --details-file ../database/seed/masjid_profile.json

--details-file is optional. It is a JSON file with the masjid's public profile
(address, history_text, phone, email, links, coordinates) and is checked with
the same rules as the admin area's "Masjid details" form.

The owner password is asked for interactively so it never lands in shell
history. If the owner's account was already created in the Supabase dashboard,
add --existing-account: that account becomes the owner and keeps its password.
The script prints the MASJID_ID to put in the backend environment.
"""

import argparse
import getpass
import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path

from pydantic import ValidationError

from app.core.config import get_settings
from app.core.errors import AppError
from app.db.engine import Database, build_engine
from app.schemas.admin import MasjidUpdateIn
from app.services.auth_admin import SupabaseAuthAdminClient
from app.services.bootstrap import bootstrap

MIN_PASSWORD_LENGTH = 12


def read_masjid_details(path: Path, masjid_name: str) -> MasjidUpdateIn:
    """Reads and validates the profile file. Raises ValueError with a readable message."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError as error:
        raise ValueError(f"The details file could not be read: {error}") from error
    except json.JSONDecodeError as error:
        raise ValueError(f"The details file is not valid JSON: {error}") from error
    if not isinstance(data, dict):
        raise ValueError("The details file must contain one JSON object.")
    try:
        return MasjidUpdateIn(**{**data, "name": masjid_name})
    except ValidationError as error:
        problems = "; ".join(
            f"{'.'.join(str(part) for part in issue['loc']) or 'file'}: {issue['msg']}"
            for issue in error.errors()
        )
        raise ValueError(f"The details file has invalid values: {problems}") from error


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--masjid-name", required=True)
    parser.add_argument("--masjid-slug", required=True)
    parser.add_argument("--owner-email", required=True)
    parser.add_argument("--details-file", type=Path)
    parser.add_argument(
        "--existing-account",
        action="store_true",
        help="Make an account that already exists in Supabase the owner. Its password is kept.",
    )
    args = parser.parse_args()

    masjid_name = args.masjid_name.strip()
    if not masjid_name:
        print("The masjid name cannot be empty.")
        return 2
    masjid_details = None
    if args.details_file is not None:
        try:
            masjid_details = read_masjid_details(args.details_file, masjid_name)
        except ValueError as error:
            print(error)
            return 2

    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", args.masjid_slug):
        print("The slug may contain only lowercase letters, digits and single hyphens.")
        return 2
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", args.owner_email):
        print("That does not look like an email address.")
        return 2

    settings = get_settings()
    missing = [
        name
        for name, value in (
            ("DATABASE_URL", settings.database_url),
            ("SUPABASE_URL", settings.supabase_url),
            ("SUPABASE_SERVICE_ROLE_KEY", settings.supabase_service_role_key),
        )
        if not value
    ]
    if missing:
        print("Missing settings in the environment or .env file: " + ", ".join(missing))
        return 2

    auth_client = SupabaseAuthAdminClient(settings.supabase_url, settings.supabase_service_role_key)
    password = None
    existing_owner_auth_user_id = None
    if args.existing_account:
        try:
            existing_owner_auth_user_id = auth_client.find_user_id(args.owner_email)
        except AppError as error:
            print(f"Setup failed: {error.message}")
            return 1
        if existing_owner_auth_user_id is None:
            print("No sign-in account with that email exists in Supabase.")
            print("Run again without --existing-account to create it.")
            return 1
    else:
        password = getpass.getpass("Owner password (at least 12 characters): ")
        if len(password) < MIN_PASSWORD_LENGTH:
            print("The password is too short.")
            return 2
        if getpass.getpass("Repeat the password: ") != password:
            print("The passwords do not match.")
            return 2

    database = Database(build_engine(settings.database_url))
    try:
        with database.transaction() as conn:
            result = bootstrap(
                conn,
                auth_client,
                masjid_name=masjid_name,
                masjid_slug=args.masjid_slug,
                owner_email=args.owner_email,
                owner_password=password,
                now=datetime.now(UTC),
                masjid_details=masjid_details,
                existing_owner_auth_user_id=existing_owner_auth_user_id,
            )
    except AppError as error:
        print(f"Setup failed: {error.message}")
        return 1

    if result.masjid_created:
        print("Masjid created with its details." if masjid_details else "Masjid created.")
    else:
        print("Masjid already existed.")
        if masjid_details:
            print("The details file was not applied. Edit the details in the admin area.")
    print("Existing account made the owner." if args.existing_account else "Owner account created.")
    print(f"Set this in the backend environment:  MASJID_ID={result.masjid_id}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
