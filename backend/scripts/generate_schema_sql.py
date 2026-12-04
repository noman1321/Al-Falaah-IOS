"""Writes database/migrations/0001_schema.sql from the table definitions.

Run from the backend folder:  python -m scripts.generate_schema_sql
Use --check to fail when the file is out of date instead of rewriting it.
"""

import sys
from pathlib import Path

from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex, CreateTable

from app.db import tables as t

MIGRATION_PATH = Path(__file__).resolve().parents[2] / "database" / "migrations" / "0001_schema.sql"

HEADER = """\
-- Al-Falaah schema.
-- GENERATED from backend/app/db/tables.py by backend/scripts/generate_schema_sql.py.
-- Do not edit by hand: change tables.py and regenerate. A backend test fails if
-- this file and tables.py disagree.
--
-- Draft and published values are separate rows distinguished by "status".
-- Row Level Security is added by 0002_row_level_security.sql.
"""


def render() -> str:
    dialect = postgresql.dialect()
    statements: list[str] = []
    for table in t.metadata.sorted_tables:
        statements.append(str(CreateTable(table).compile(dialect=dialect)).strip() + ";")
        for index in sorted(table.indexes, key=lambda item: item.name or ""):
            statements.append(str(CreateIndex(index).compile(dialect=dialect)).strip() + ";")
    body = "\n\n".join(statements).replace("\t", "    ")
    lines = [line.rstrip() for line in body.splitlines()]
    return HEADER + "\n" + "\n".join(lines) + "\n"


def main() -> int:
    expected = render()
    if "--check" in sys.argv:
        current = MIGRATION_PATH.read_text(encoding="utf-8") if MIGRATION_PATH.exists() else ""
        if current != expected:
            print("0001_schema.sql is out of date. Run: python -m scripts.generate_schema_sql")
            return 1
        print("0001_schema.sql is up to date.")
        return 0
    MIGRATION_PATH.parent.mkdir(parents=True, exist_ok=True)
    MIGRATION_PATH.write_text(expected, encoding="utf-8", newline="\n")
    print(f"Wrote {MIGRATION_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
