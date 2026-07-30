"""Ollama uzerinden embedding: kaynak turune gore model secimi.

Kod chunk'lari -> CODE_EMBED_MODEL (varsayilan: all-minilm, kucuk/hizli)
Dokuman/metin chunk'lari -> DOC_EMBED_MODEL (varsayilan: nomic-embed-text,
uzun context, genel amacli)

Her ikisi de zaten kurulu/kolay indirilebilir Ollama modelleri - ekstra
Python ML bagimliligi (torch, sentence-transformers) gerekmez.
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
