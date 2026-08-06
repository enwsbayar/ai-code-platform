"""Ingestion pipeline orkestrasyonu: kesif -> parse -> chunk -> embed -> index.

Incremental indexing: her dosyanin icerik hash'i Qdrant payload'ina yazilir;
bir sonraki calistirmada hash degismemisse dosya atlanir. Degismisse eski
chunk'lari silinip yeniden yazilir. Kaldirilan dosyalarin noktalari da
calistirma sonunda budanir (pruning).
"""

import hashlib
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path

from qdrant_client.http import models as qmodels

from config import (
    CODE_CHUNK_MAX_LINES,
    CODE_COLLECTION,
    CODEBASE_SOURCE_TYPE,
    CONFIG_INLINE_MAX_CHARS,
    DEFAULT_DOC_SOURCE_TYPE,
    DOC_COLLECTION,
    DOC_EMBED_MODEL,
    DOC_SOURCE_TYPE_DIR_MAP,
    SEMANTIC_CHUNK_SIMILARITY_THRESHOLD,
    TEXT_CHUNK_OVERLAP,
    TEXT_CHUNK_SIZE,
    TEXT_CHUNKING_METHOD,
)
from embeddings.ollama_embedder import embed, embed_for_source_type
from ingestion.chunkers.code_chunker import chunk_code
from ingestion.chunkers.config_chunker import chunk_config
from ingestion.chunkers.text_chunker import chunk_text, chunk_text_semantic
from ingestion.discovery import discover_files
from ingestion.metadata import ChunkMetadata
from ingestion.parsers import code_parser, config_parser, docx_parser, pdf_parser, text_parser
from ingestion.parsers.registry import classify
from vectorstore.qdrant_store import (
    delete_file_points,
    ensure_collections,
    get_file_hash,
    list_indexed_file_paths,
    point_id,
    upsert_chunks,
)


def _file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _resolve_doc_source_type(relative_path: Path) -> str:
    parts_lower = {p.lower() for p in relative_path.parts[:-1]}
    for dir_name, source_type in DOC_SOURCE_TYPE_DIR_MAP.items():
        if dir_name in parts_lower:
            return source_type
    return DEFAULT_DOC_SOURCE_TYPE


def _build_items(path: Path, category: str) -> tuple[list[tuple[str, dict]], str | None]:
    """(chunk_text, extra_metadata) listesi + tespit edilen dil (kod ise) doner."""
    if category == "code":
        tree, source_bytes, language = code_parser.parse_code(path)
        if tree is None:
            raw = text_parser.read_text(path)
            items = [
                (chunk, {"chunk_type": "text"})
                for _, chunk in chunk_text(raw, TEXT_CHUNK_SIZE, TEXT_CHUNK_OVERLAP)
            ]
            return items, language
        items = [
            (text, {"chunk_type": chunk_type, "name": name, "start_line": start, "end_line": end})
            for chunk_type, name, start, end, text in chunk_code(tree, source_bytes, CODE_CHUNK_MAX_LINES)
        ]
        return items, language

    if category == "config":
        raw = text_parser.read_text(path)
        parsed = config_parser.parse_config(path)
        items = [
            (chunk, {"chunk_type": "config", "name": key or None})
            for key, chunk in chunk_config(raw, parsed, CONFIG_INLINE_MAX_CHARS)
        ]
        return items, None

    if category == "pdf":
        raw = pdf_parser.extract_text(path)
    elif category == "docx":
        raw = docx_parser.extract_text(path)
    else:
        raw = text_parser.read_text(path)

    is_markdown = category == "text" and path.suffix.lower() in {".md", ".markdown"}
    if TEXT_CHUNKING_METHOD == "semantic":
        chunked = chunk_text_semantic(
            raw, TEXT_CHUNK_SIZE,
            embed_fn=lambda s: embed(s, DOC_EMBED_MODEL),
            similarity_threshold=SEMANTIC_CHUNK_SIMILARITY_THRESHOLD,
        )
    else:
        chunked = chunk_text(raw, TEXT_CHUNK_SIZE, TEXT_CHUNK_OVERLAP, is_markdown=is_markdown)
    items = [(chunk, {"chunk_type": "text", "name": header or None}) for header, chunk in chunked]
    return items, None


def _index_file(path: Path, root: Path) -> int:
    index_root = str(root)
    relative_path = path.relative_to(root).as_posix()
    category = classify(path)
    file_hash = _file_hash(path)
    is_code = category == "code"
    collection = CODE_COLLECTION if is_code else DOC_COLLECTION

    existing_hash = get_file_hash(collection, index_root, relative_path)
    if existing_hash == file_hash:
        return 0

    if existing_hash is not None:
        delete_file_points(collection, index_root, relative_path)

    updated_at = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).isoformat()
    source_type = CODEBASE_SOURCE_TYPE if is_code else _resolve_doc_source_type(Path(relative_path))

    items, language = _build_items(path, category)

    points = []
    for i, (chunk_value, extra) in enumerate(items):
        if not chunk_value.strip():
            continue
        meta = ChunkMetadata(
            source_type=source_type,
            file_path=relative_path,
            index_root=index_root,
            language=language,
            updated_at=updated_at,
            content_hash=file_hash,
            **extra,
        )
        vector = embed_for_source_type(chunk_value, is_code)
        points.append(
            qmodels.PointStruct(
                id=point_id(index_root, relative_path, i), vector=vector, payload=meta.to_payload(chunk_value)
            )
        )

    upsert_chunks(collection, points)
    return len(points)


def run(root: str | Path, on_progress: Callable[[int, int, str], None] | None = None) -> dict:
    root = Path(root).resolve()
    index_root = str(root)
    ensure_collections()

    files = discover_files(root)
    discovered_relative = {f.relative_to(root).as_posix() for f in files}

    files_indexed = 0
    files_unchanged = 0
    chunks_written = 0

    total = len(files)
    for i, path in enumerate(files, start=1):
        rel = path.relative_to(root).as_posix()
        pct = i / total * 100 if total else 100
        print(f"[ingest {i}/{total} - %{pct:.0f}] {rel}")
        if on_progress:
            on_progress(i, total, rel)
        try:
            n = _index_file(path, root)
        except Exception as exc:  # bir dosyadaki hata tum indexlemeyi durdurmasin
            print(f"[uyari] {path}: {exc}")
            continue
        if n > 0:
            files_indexed += 1
            chunks_written += n
        else:
            files_unchanged += 1

    # Pruning sadece bu root'a ait kayitlari etkiler - baska bir dizin daha
    # once indexlenmisse ona dokunulmaz.
    files_pruned = 0
    for collection in (CODE_COLLECTION, DOC_COLLECTION):
        stale = list_indexed_file_paths(collection, index_root) - discovered_relative
        for stale_path in stale:
            delete_file_points(collection, index_root, stale_path)
            files_pruned += 1

    return {
        "files_seen": len(files),
        "files_indexed": files_indexed,
        "files_unchanged": files_unchanged,
        "chunks_written": chunks_written,
        "files_pruned": files_pruned,
    }
