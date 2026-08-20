"""Ollama uzerinden embedding: kaynak turune gore model secimi.

Kod chunk'lari -> CODE_EMBED_MODEL (varsayilan: bge-m3)
Dokuman/metin chunk'lari -> DOC_EMBED_MODEL (varsayilan: bge-m3)

Ikisi de ayni cok dilli modeli kullanir (bge-m3): all-minilm/nomic-embed-text
ile canli testte Turkce sorgularda kod chunk'lari (orn. bir referans projenin
calculator.py'si) ilk 5'e bile girmiyordu - bge-m3 ile ayni sorguda net
sekilde en ustte cikiyor (bkz. rag-platform/README.md).

Zaten kurulu/kolay indirilebilir bir Ollama modeli - ekstra Python ML
bagimliligi (torch, sentence-transformers) gerekmez.
"""

from functools import lru_cache

import requests

from config import CODE_EMBED_MODEL, DOC_EMBED_MODEL, OLLAMA_EMBED_HOST


def embed(text: str, model: str) -> list[float]:
    resp = requests.post(
        f"{OLLAMA_EMBED_HOST}/api/embed",
        json={"model": model, "input": text},
        timeout=120,
    )
    resp.raise_for_status()
    return resp.json()["embeddings"][0]


def embed_for_source_type(text: str, is_code: bool) -> list[float]:
    model = CODE_EMBED_MODEL if is_code else DOC_EMBED_MODEL
    return embed(text, model)


# Ollama'nin /api/embed'i "input" alaninda liste kabul edip tum embedding'leri
# TEK istekte donuyor - chunk basina ayri HTTP round-trip'e gore olcumde ~15x
# hizlanma (25 chunk'i tek tek atmak ~15sn, tek batch istekte ~1sn - canli
# indeksleme testinde buyuk gercek repolarin (Cline) saatler surmesine yol
# acan asil darbogaz buydu, chunking yontemi degil).
EMBED_BATCH_SIZE = 64


def embed_batch(texts: list[str], model: str) -> list[list[float]]:
    if not texts:
        return []
    vectors: list[list[float]] = []
    for i in range(0, len(texts), EMBED_BATCH_SIZE):
        batch = texts[i : i + EMBED_BATCH_SIZE]
        resp = requests.post(
            f"{OLLAMA_EMBED_HOST}/api/embed",
            json={"model": model, "input": batch},
            timeout=300,
        )
        resp.raise_for_status()
        vectors.extend(resp.json()["embeddings"])
    return vectors


def embed_batch_for_source_type(texts: list[str], is_code: bool) -> list[list[float]]:
    model = CODE_EMBED_MODEL if is_code else DOC_EMBED_MODEL
    return embed_batch(texts, model)


@lru_cache(maxsize=2)
def embedding_dim(model: str) -> int:
    return len(embed("dimension probe", model))
