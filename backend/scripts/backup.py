"""Saves a copy of the masjid's data from the Supabase project named in .env.

Run from the backend folder:

    python -m scripts.backup
    python -m scripts.backup --out D:\\somewhere\\safe

Supabase's free plan keeps no backups, so this is the only copy there is. Run
it regularly (for example every week, and before every change to the
database) and keep a copy somewhere other than this computer.

It reads and changes nothing. The file it writes holds admin email addresses,
password hashes and push tokens: treat it as a secret. For that reason it is
never written inside the project folder, and its contents are never printed.

What is saved and what is left out is decided by database/tools/backup.sql,
which database/tests/backup.test.mjs restores and compares. To restore, see
scripts/restore_backup.py.
"""

import argparse
import re
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from app.core.config import get_settings
from app.db.engine import build_engine

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKUP_SQL = REPO_ROOT / "database" / "tools" / "backup.sql"
DEFAULT_DIR = Path.home() / ".alfalaah" / "backups"

# First line of every backup file. The restore tool refuses a file without it.
MARKER = "-- alfalaah-backup v1"

_TABLE = re.compile(r"^INSERT INTO (\S+) ")


def count_rows(statements: list[str]) -> Counter[str]:
    """How many rows were written for each table."""
    counts: Counter[str] = Counter()
    for statement in statements:
        match = _TABLE.match(statement)
        if match:
            counts[match.group(1)] += 1
    return counts


def render(statements: list[str], taken_at: datetime) -> str:
    header = [
        MARKER,
        f"-- Taken: {taken_at:%Y-%m-%dT%H:%M:%SZ}",
        "-- SECRET. Holds admin email addresses, password hashes and push tokens.",
        "-- Restore into an empty project that has every migration applied:",
        "--     python -m scripts.restore_backup <this file>",
        "-- Run as one transaction: either every row is restored or none is.",
    ]
    lines = list(header)
    current = None
    for statement in statements:
        match = _TABLE.match(statement)
        table = match.group(1) if match else None
        if table != current:
            # Lets database/tools/verify-backup.mjs tell the tables apart.
            lines += ["", f"-- table {table}"]
            current = table
        lines.append(statement)
    return "\n".join([*lines, ""])


def read_statements(database_url: str) -> list[str]:
    engine = build_engine(database_url)
    connection = engine.raw_connection()
    try:
        cursor = connection.cursor()
        try:
            # One unchanging view of the data, even if someone publishes meanwhile.
            cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            # No parameters, so the driver sends the file as written.
            cursor.execute(BACKUP_SQL.read_text(encoding="utf-8"))
            cursor.execute("SELECT statement FROM pg_temp.alfalaah_backup() ORDER BY seq")
            return [row[0] for row in cursor.fetchall()]
        finally:
            cursor.close()
    finally:
        # Nothing was changed; this also discards the temporary function.
        connection.rollback()
        connection.close()
        engine.dispose()


def main() -> int:
    parser = argparse.ArgumentParser(description="Save a copy of the masjid's data.")
    parser.add_argument("--out", type=Path, default=DEFAULT_DIR, help="folder to write to")
    args = parser.parse_args()

    out_dir = args.out.expanduser().resolve()
    if out_dir == REPO_ROOT or REPO_ROOT in out_dir.parents:
        print("Choose a folder outside the project: a backup holds secrets.")
        return 2

    settings = get_settings()
    if not settings.database_url:
        print("DATABASE_URL is not set in the environment or .env file.")
        return 2

    try:
        statements = read_statements(settings.database_url)
    except Exception as error:
        print(f"No backup was written: {type(error).__name__}: {error}")
        return 1

    counts = count_rows(statements)
    if not counts.get("public.masjids"):
        print("No backup was written: the database has no masjid in it.")
        return 1

    taken_at = datetime.now(UTC)
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"alfalaah-backup-{taken_at:%Y%m%d-%H%M%S}Z.sql"
    partial = path.with_suffix(".partial")
    partial.write_text(render(statements, taken_at), encoding="utf-8", newline="\n")
    partial.replace(path)

    print(f"Backup written: {path}")
    print(f"  {path.stat().st_size / 1024:.0f} KB, {len(statements)} rows")
    for table, rows in sorted(counts.items()):
        print(f"  {table}: {rows}")
    print("Keep a copy somewhere other than this computer. The file holds secrets.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
