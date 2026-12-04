"""Runs one SQL file from database/migrations on the database named in .env.

Run from the backend folder:

    python -m scripts.apply_migration 0003_event_category.sql

The whole file runs in one transaction: either every statement is applied or
none is. Only use it for upgrade files written to be safe to run again. The
database address is read from DATABASE_URL and is never printed.
"""

import sys
from pathlib import Path

from app.core.config import get_settings
from app.db.engine import build_engine

MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "database" / "migrations"


def main() -> int:
    if len(sys.argv) != 2:
        print("Give the name of one file in database/migrations.")
        return 2
    name = sys.argv[1]
    path = MIGRATIONS_DIR / name
    if Path(name).name != name or path.suffix != ".sql" or not path.is_file():
        print(f"No migration file named {name!r} in database/migrations.")
        return 2

    settings = get_settings()
    if not settings.database_url:
        print("DATABASE_URL is not set in the environment or .env file.")
        return 2

    sql = path.read_text(encoding="utf-8")
    engine = build_engine(settings.database_url)
    connection = engine.raw_connection()
    try:
        cursor = connection.cursor()
        try:
            # No parameters, so the driver sends the file as written.
            cursor.execute(sql)
        finally:
            cursor.close()
        connection.commit()
    except Exception as error:
        connection.rollback()
        print(f"The migration was not applied: {type(error).__name__}: {error}")
        return 1
    finally:
        connection.close()
        engine.dispose()

    print(f"Applied {name}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
