"""Retriever: sorguyu embed edip Qdrant'ta (kod + dokuman collection) arar."""

from qdrant_client.http import models as qmodels

from config import CODE_COLLECTION, DOC_COLLECTION, TOP_K
from embeddings.ollama_embedder import embed_for_source_type
from vectorstore.qdrant_store import search


def _build_filter(index_roots: list[str], source_types: list[str] | None) -> qmodels.Filter:
    must = [qmodels.FieldCondition(key="index_root", match=qmodels.MatchAny(any=index_roots))]
    if source_types:
        must.append(qmodels.FieldCondition(key="source_type", match=qmodels.MatchAny(any=source_types)))
    return qmodels.Filter(must=must)


_CODE_KEYWORDS = [
    "kod", "code", "fonksiyon", "function", "sinif", "sınıf", "class",
    "python", "golang", " go ", "go dili", "go programi", "go kodu",
    "logger", "logging", "import", "paket", "package", "metod", "method",
    "degisken", "değişken", ".py", ".go",
]


def _looks_code_related(query: str) -> bool:
    lowered = f" {query.lower()} "
    return any(kw in lowered for kw in _CODE_KEYWORDS)


def retrieve(
    query: str,
    index_roots: list[str],
    top_k: int = TOP_K,
    source_types: list[str] | None = None,
    include_code: bool | None = None,
    include_docs: bool = True,
) -> list[dict]:
    """Sorguyu embed edip Qdrant'ta arar.

    Kod ve dokuman chunk'lari ayni embed modelini (bge-m3) kullansa da ayri
    collection'larda tutulur (metadata/filtreleme - chunk_type, source_type,
    language - ve /chunks izleme ekrani bu ayrimla calisiyor). Onceden
    (all-minilm vs nomic-embed-text) farkli modellerin skorlari kalibre
    degildi - ikisini tek havuzda toplayip ham skora gore siralamak yanlis
    sonuc verirdi (bir modelin skorlari sistematik olarak digerinden
    yuksek/dusuk cikabilir, alakasiz bir kaynak turu digerini haksiz yere
    eleyebilir). Artik ayni model oldugu icin bu risk yok, ama her
    collection'dan ayri ayri
    top_k alinip birlestirilir; her biri kendi embedding uzayi icinde
    dogru siralanmis olur.

    include_code=None (varsayilan) oldugunda, sorgu metninde kod/programlama
    ile ilgili bir ipucu yoksa kod koleksiyonu hic sorgulanmaz - kucuk bir
    kod koleksiyonu (az sayida dosya) kodla alakasiz her sorguda tum
    chunk'larini dondurup context'i gereksiz yere doldurabiliyor.

    index_roots zorunludur: cagiran taraf (identity.get_identity()) kullanicinin
    erisebildigi proje/kurumsal dokuman koklerini belirlemeden filtresiz bir
    sorgu yapilamaz.
    """
    if not index_roots:
        raise ValueError("index_roots is required")

    if include_code is None:
        if source_types is not None:
            # Cagiran taraf hangi source_type'lari istedigini acikca belirtmisse
            # (orn. query_test.py --source-types codebase), sorgu metnindeki
            # kod-anahtar-kelimesi sezgisi bunu EZMEMELI - canli testte "fatura
            # toplami nasil hesaplanir" gibi kod ipucu icermeyen bir soruyla
            # --source-types codebase verildiginde include_code sessizce False
            # kaliyor, CODE_COLLECTION hic sorgulanmiyor, sonuc her zaman bos
            # donuyordu (source_types filtresi zaten DOC_COLLECTION'da "codebase"
            # turunde hicbir kayit bulamiyor - iki taraftan da 0 hit).
            include_code = "codebase" in source_types
        else:
            include_code = _looks_code_related(query)

    query_filter = _build_filter(index_roots, source_types)
    hits = []

    if include_code:
        code_vector = embed_for_source_type(query, is_code=True)
        hits.extend(search(CODE_COLLECTION, code_vector, top_k, query_filter))
    if include_docs:
        doc_vector = embed_for_source_type(query, is_code=False)
        hits.extend(search(DOC_COLLECTION, doc_vector, top_k, query_filter))

    return [{"text": h.payload.get("text", ""), "score": h.score, "metadata": h.payload} for h in hits]
