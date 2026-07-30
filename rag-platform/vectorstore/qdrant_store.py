"""Qdrant vector store: collection yonetimi, upsert, incremental indexing yardimcilari.

Embedding boyutlari (kod vs dokuman) farkli oldugu icin iki ayri collection
kullanilir. Metadata (source_type, file_path, language, chunk_type ...) zengin
payload filtreleme icin Qdrant'a aynen yazilir.
"""

import uuid
from functools import lru_cache

from qdrant_client import QdrantClient
from qdrant_client.http import models as qmodels

from config import CODE_COLLECTION, CODE_EMBED_MODEL, DOC_COLLECTION, DOC_EMBED_MODEL, QDRANT_HOST, QDRANT_PORT
from embeddings.ollama_embedder import embedding_dim


@lru_cache(maxsize=1)
def get_client() -> QdrantClient:
    return QdrantClient(host=QDRANT_HOST, port=QDRANT_PORT)


def ensure_collections() -> None:
    client = get_client()
    existing = {c.name for c in client.get_collections().collections}

    if CODE_COLLECTION not in existing:
        client.create_collection(
            collection_name=CODE_COLLECTION,
            vectors_config=qmodels.VectorParams(
                size=embedding_dim(CODE_EMBED_MODEL), distance=qmodels.Distance.COSINE
            ),
        )
    if DOC_COLLECTION not in existing:
        client.create_collection(
            collection_name=DOC_COLLECTION,
            vectors_config=qmodels.VectorParams(
                size=embedding_dim(DOC_EMBED_MODEL), distance=qmodels.Distance.COSINE
            ),
        )


def point_id(index_root: str, file_path: str, chunk_index: int) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"{index_root}::{file_path}::{chunk_index}"))


def upsert_chunks(collection: str, points: list[qmodels.PointStruct]) -> None:
    if points:
        get_client().upsert(collection_name=collection, points=points)


def _root_and_path_filter(index_root: str, file_path: str) -> qmodels.Filter:
    return qmodels.Filter(
        must=[
            qmodels.FieldCondition(key="index_root", match=qmodels.MatchValue(value=index_root)),
            qmodels.FieldCondition(key="file_path", match=qmodels.MatchValue(value=file_path)),
        ]
    )


def get_file_hash(collection: str, index_root: str, file_path: str) -> str | None:
    """Bir dosyanin kayitli content_hash'ini doner (degismemisse indexlemeyi atlamak icin).

    Ayni root icinde arar - farkli bir kok dizinde ayni goreli yola sahip
    baska bir dosyayla karismamasi icin.
    """
    results, _ = get_client().scroll(
        collection_name=collection,
        scroll_filter=_root_and_path_filter(index_root, file_path),
        limit=1,
        with_payload=["content_hash"],
    )
    if results:
        return results[0].payload.get("content_hash")
    return None


def delete_file_points(collection: str, index_root: str, file_path: str) -> None:
    get_client().delete(
        collection_name=collection,
        points_selector=qmodels.FilterSelector(filter=_root_and_path_filter(index_root, file_path)),
    )


def list_indexed_file_paths(collection: str, index_root: str) -> set[str]:
    """Verilen index_root'a ait, halihazirda indexlenmis dosya yollarini doner
    (o root'tan silinen dosyalari budamak icin - baska root'lardaki kayitlara dokunmaz)."""
    client = get_client()
    paths: set[str] = set()
    offset = None
    root_filter = qmodels.Filter(
        must=[qmodels.FieldCondition(key="index_root", match=qmodels.MatchValue(value=index_root))]
    )
    while True:
        results, offset = client.scroll(
            collection_name=collection,
            scroll_filter=root_filter,
            limit=256,
            offset=offset,
            with_payload=["file_path"],
        )
        for r in results:
            fp = r.payload.get("file_path")
            if fp:
                paths.add(fp)
        if offset is None:
            break
    return paths


def search(collection: str, query_vector: list[float], top_k: int,
           query_filter: qmodels.Filter | None = None):
    return get_client().search(
        collection_name=collection, query_vector=query_vector, limit=top_k, query_filter=query_filter
    )
