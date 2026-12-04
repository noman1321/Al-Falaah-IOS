"""Restores a backup into the Supabase project named in .env.

Run from the backend folder:

    python -m scripts.restore_backup C:\\path\\to\\alfalaah-backup-....sql

Only for an EMPTY project, for example a new Supabase project after the old
one was lost. It refuses to run where a masjid already exists, so it cannot
overwrite or mix into live data. Before running it on a new project:

  1. Put the new project's DATABASE_URL, SUPABASE_URL and secret key in .env.
  2. Apply every file in database/migrations in order with
     python -m scripts.apply_migration <file>.

The whole file runs in one transaction: either every row is restored or none
is. Afterwards run python -m scripts.store_secrets and
python -m scripts.check_supabase, and put the new project's address and
publishable key into the app (apps/ios/.env and eas.json).

Nothing from the file is printed.
"""

import sys
from pathlib import Path

from app.core.config import get_settings
from app.db.engine import build_engine
from scripts.backup import MARKER, count_rows


def main() -> int:
    if len(sys.argv) != 2:
        print("Give the path of one backup file.")
        return 2
    path = Path(sys.argv[1]).expanduser()
    if not path.is_file():
        print("There is no file at that path.")
        return 2
    sql = path.read_text(encoding="utf-8")
    if sql.splitlines()[:1] != [MARKER]:
        print("That file was not written by scripts.backup.")
        return 2

    settings = get_settings()
    if not settings.database_url:
        print("DATABASE_URL is not set in the environment or .env file.")
        return 2

    engine = build_engine(settings.database_url)
    connection = engine.raw_connection()
    try:
        cursor = connection.cursor()
        try:
            cursor.execute(
                "SELECT (SELECT count(*) FROM public.masjids)"
                " + (SELECT count(*) FROM public.admin_profiles)"
            )
            row = cursor.fetchone()
            if row is None or row[0] != 0:
                connection.rollback()
                print(
                    "Nothing was restored: this database already holds a masjid. "
                    "A backup is restored only into an empty project."
                )
                return 1
            # No parameters, so the driver sends the file as written.
            cursor.execute(sql)
        finally:
            cursor.close()
        connection.commit()
    except Exception as error:
        connection.rollback()
        # The message of a database error can quote a row, so only its kind is shown.
        print(f"Nothing was restored: {type(error).__name__}.")
        return 1
    finally:
        connection.close()
        engine.dispose()

    counts = count_rows([line for line in sql.splitlines() if line.startswith("INSERT INTO ")])
    print("Restored:")
    for table, rows in sorted(counts.items()):
        print(f"  {table}: {rows}")
    print("Now run: python -m scripts.store_secrets, then python -m scripts.check_supabase")
    return 0


if __name__ == "__main__":
    sys.exit(main())
