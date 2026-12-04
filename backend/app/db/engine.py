from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import Connection, Engine, create_engine

from app.core.errors import service_unavailable


def normalise_database_url(url: str) -> str:
    """Make a plain Postgres URL use the psycopg 3 driver."""
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix) :]
    return url


def build_engine(database_url: str) -> Engine:
    return create_engine(
        normalise_database_url(database_url),
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=5,
    )


class Database:
    """Hands out one transaction at a time. Commits on success, rolls back on error."""

    def __init__(self, engine: Engine | None) -> None:
        self._engine = engine

    @property
    def is_configured(self) -> bool:
        return self._engine is not None

    @contextmanager
    def transaction(self) -> Iterator[Connection]:
        if self._engine is None:
            raise service_unavailable(
                "database_not_configured", "The service is not connected to a database yet."
            )
        with self._engine.begin() as connection:
            yield connection
