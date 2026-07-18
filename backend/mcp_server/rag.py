from qdrant_client import QdrantClient
from qdrant_client.models import Distance, PointStruct, VectorParams

from .config import settings

client = QdrantClient(url=settings.qdrant_url)

EMBEDDING_DIM = 384  # matches e.g. all-MiniLM-L6-v2


def ensure_collection() -> None:
    if not client.collection_exists(settings.qdrant_collection):
        client.create_collection(
            collection_name=settings.qdrant_collection,
            vectors_config=VectorParams(size=EMBEDDING_DIM, distance=Distance.COSINE),
        )


def embed(text: str) -> list[float]:
    """Stub — wire up a real embedding model (e.g. sentence-transformers) in Week 2."""
    raise NotImplementedError


def index_document(doc_id: str, text: str, metadata: dict) -> None:
    ensure_collection()
    vector = embed(text)
    client.upsert(
        collection_name=settings.qdrant_collection,
        points=[PointStruct(id=doc_id, vector=vector, payload={"text": text, **metadata})],
    )


def search_context(query: str, top_k: int = 5) -> list[dict]:
    ensure_collection()
    vector = embed(query)
    hits = client.search(
        collection_name=settings.qdrant_collection,
        query_vector=vector,
        limit=top_k,
    )
    return [{"id": hit.id, "score": hit.score, **hit.payload} for hit in hits]
