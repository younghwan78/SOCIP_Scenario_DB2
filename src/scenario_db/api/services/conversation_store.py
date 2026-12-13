"""Independent PostgreSQL store. Run this module to provision (or upgrade) the review database."""

from __future__ import annotations

from functools import lru_cache

from sqlalchemy import (
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    Table,
    Text,
    UniqueConstraint,
    create_engine,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Engine, make_url

from scenario_db.config import get_settings

schema = MetaData()
threads = Table(
    "review_threads",
    schema,
    Column("id", Text, primary_key=True),
    Column("owner", Text, nullable=False),
    Column("project", Text, nullable=False),
    Column("title", Text, nullable=False),
    Column("revision", Integer, nullable=False, default=0),
    Column("updated", DateTime(timezone=True), nullable=False, server_default=func.now()),
)
Index("review_owner_recent", threads.c.owner, threads.c.project, threads.c.updated)
turns = Table(
    "review_turns",
    schema,
    Column("id", Text, primary_key=True),
    Column("thread", Text, ForeignKey("review_threads.id", ondelete="CASCADE"), nullable=False),
    Column("seq", Integer, nullable=False),
    Column("created", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("question", Text, nullable=False),
    Column("basis", JSONB, nullable=False),
    Column("sources", JSONB, nullable=False),
    Column("state", Text, nullable=False),
    Column("lease", Text),
    Column("expires", DateTime(timezone=True)),
    # Session hand-offs so far; a turn that keeps expiring stops at MAX_ATTEMPTS as "failed".
    Column("attempts", Integer, nullable=False, server_default="0"),
    Column("answer", JSONB),
    UniqueConstraint("thread", "seq"),
)
Index("review_queue", turns.c.state, turns.c.created)
MAX_ATTEMPTS = 3


@lru_cache(maxsize=1)
def review_engine() -> Engine:
    settings = get_settings()
    if not settings.review_database_url:
        raise RuntimeError("Review database is disabled")
    url = make_url(settings.review_database_url.get_secret_value())
    if (
        url.get_backend_name() != "postgresql"
        or not url.database
        or url.database == make_url(settings.database_url).database
    ):
        raise RuntimeError("Use a separate, distinctly named PostgreSQL review database")
    return create_engine(url, pool_pre_ping=True, pool_size=4, max_overflow=2)


def provision(engine: Engine) -> None:
    """Create missing tables and add columns introduced after a database was first provisioned."""
    schema.create_all(engine)
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "ALTER TABLE review_turns ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0"
        )


if __name__ == "__main__":
    provision(review_engine())
