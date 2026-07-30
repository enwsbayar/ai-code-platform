"""Audit/izlenebilirlik: her sorguyu (soru, filtre, getirilen chunk'lar, sure)
lokal bir SQLite veritabanina loglar.

Not (acik nokta): kullanici/yetki (RBAC) katmani henuz tasarlanmadi - kimin
hangi source_type'a erisebilecegi belirlenince, bu logger'a user/role alani
eklenip retriever'daki filtrelemeyle birlestirilebilir.
"""

import json
import sqlite3
import time
from contextlib import closing
from pathlib import Path

from config import AUDIT_DB_PATH


def _ensure_db() -> None:
    Path(AUDIT_DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(AUDIT_DB_PATH)) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS query_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                tool_name TEXT NOT NULL,
                query_text TEXT NOT NULL,
                source_type_filter TEXT,
                returned_chunks TEXT,
                latency_ms REAL
            )
            """
        )
        conn.commit()


def log_query(
    tool_name: str,
    query_text: str,
    source_type_filter: list[str] | None,
    returned_chunks: list[dict],
    latency_ms: float,
) -> None:
    _ensure_db()
    chunk_summaries = [
        {"file_path": c["metadata"].get("file_path"), "score": c["score"]} for c in returned_chunks
    ]
    with closing(sqlite3.connect(AUDIT_DB_PATH)) as conn:
        conn.execute(
            "INSERT INTO query_log "
            "(timestamp, tool_name, query_text, source_type_filter, returned_chunks, latency_ms) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                time.strftime("%Y-%m-%dT%H:%M:%S%z"),
                tool_name,
                query_text,
                json.dumps(source_type_filter, ensure_ascii=False) if source_type_filter else None,
                json.dumps(chunk_summaries, ensure_ascii=False),
                latency_ms,
            ),
        )
        conn.commit()
