"""Audit/izlenebilirlik: her sorguyu (soru, filtre, getirilen chunk'lar, sure,
kullanici/proje kimligi) merkezi Postgres ai_audit_log tablosuna loglar.

Not: backend'in /internal/audit HTTP endpoint'i uzerinden DEGIL, dogrudan
psycopg2 ile yazar - o endpoint, DB kimlik bilgisi olmayan gelecekteki
Faz 2 TypeScript hook'u icin ayri bir yol.
"""

import json

import psycopg2

from config import DATABASE_URL


def log_query(
    tool_name: str,
    query_text: str,
    source_type_filter: list[str] | None,
    returned_chunks: list[dict],
    latency_ms: float,
    user_id: int | None = None,
    project_id: int | None = None,
) -> None:
    chunk_summaries = [
        {"file_path": c["metadata"].get("file_path"), "score": c["score"]} for c in returned_chunks
    ]
    detail = {
        "source_type_filter": source_type_filter,
        "returned_chunks": chunk_summaries,
    }

    conn = psycopg2.connect(DATABASE_URL)
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            INSERT INTO ai_audit_log
                (user_id, project_id, event_type, tool_name, query_text, result, detail, latency_ms)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                user_id,
                project_id,
                "rag_query",
                tool_name,
                query_text,
                "ok" if returned_chunks else "empty",
                json.dumps(detail, ensure_ascii=False),
                latency_ms,
            ),
        )
        conn.commit()
    finally:
        conn.close()
