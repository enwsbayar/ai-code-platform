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


@lru_cache(maxsize=2)
def embedding_dim(model: str) -> int:
    return len(embed("dimension probe", model))
