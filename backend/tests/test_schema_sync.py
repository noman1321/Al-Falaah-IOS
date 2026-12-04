from scripts.generate_schema_sql import MIGRATION_PATH, render


def test_schema_migration_matches_the_table_definitions() -> None:
    assert MIGRATION_PATH.exists(), "Run: python -m scripts.generate_schema_sql"
    assert MIGRATION_PATH.read_text(encoding="utf-8") == render()
