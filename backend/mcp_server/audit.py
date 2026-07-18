import json
from datetime import datetime, timezone

import psycopg

from .config import settings

CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS audit_log (
    id SERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    query TEXT NOT NULL,
    retrieved_doc_ids JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);
"""


def ensure_table() -> None:
    with psycopg.connect(settings.postgres_dsn) as conn:
        conn.execute(CREATE_TABLE)


def log_query(user_id: str, role: str, query: str, retrieved_doc_ids: list[str]) -> None:
    ensure_table()
    with psycopg.connect(settings.postgres_dsn) as conn:
        conn.execute(
            "INSERT INTO audit_log (user_id, role, query, retrieved_doc_ids, created_at) "
            "VALUES (%s, %s, %s, %s, %s)",
            (user_id, role, query, json.dumps(retrieved_doc_ids), datetime.now(timezone.utc)),
        )
