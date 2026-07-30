"""Dosya kesfi: dizin tarama + .gitignore uyumu + guvenlik disi tutma listesi.

Iki filtre uygulanir:
  1. .gitignore uyumu (gitwildmatch pathspec) - proje kokunde .gitignore varsa.
  2. Guvenlik disi tutma listesi - .gitignore'dan bagimsiz, her zaman uygulanir.
     .env ve benzeri secret icren dosyalar RAG'e asla dahil edilmez.

Herhangi turde dosya gelebilecegi icin (uzanti onceden bilinmiyor olabilir)
discovery katmani uzantiya gore filtreleme yapmaz; sadece binary/cok buyuk/
bos dosyalari eler. Uzanti bazli yonlendirme parsers/registry.py'de yapilir.
"""

import fnmatch
import os
from pathlib import Path

import pathspec

from config import (
    DEFAULT_EXCLUDE_DIRS,
    DOCX_EXTENSIONS,
    MAX_FILE_SIZE_BYTES,
    PDF_EXTENSIONS,
    SECURITY_EXCLUDE_PATTERNS,
)

# PDF/DOCX dogalari geregi binary/zip formatidir ve looks_binary() testinden
# hep "binary" olarak gecerler - ama registry.py'de kendi ozel parser'lari
# (pdfplumber, python-docx) var, bu yuzden binary sniff'ine hic sokulmadan
# dogrudan gecmeliler. Bu kontrol olmadan PDF/DOCX hicbir zaman indexlenmez.
_BINARY_SNIFF_EXEMPT_EXTENSIONS = PDF_EXTENSIONS | DOCX_EXTENSIONS


def _load_gitignore_spec(root: Path) -> pathspec.PathSpec | None:
    gitignore_path = root / ".gitignore"
    if not gitignore_path.exists():
        return None
    lines = gitignore_path.read_text(encoding="utf-8", errors="ignore").splitlines()
    return pathspec.PathSpec.from_lines("gitwildmatch", lines)


def is_security_excluded(relative_path: Path) -> bool:
    name = relative_path.name
    posix = relative_path.as_posix()
    return any(
        fnmatch.fnmatch(name, pattern) or fnmatch.fnmatch(posix, pattern)
        for pattern in SECURITY_EXCLUDE_PATTERNS
    )


def looks_binary(path: Path, sample_size: int = 4096) -> bool:
    try:
        with path.open("rb") as f:
            chunk = f.read(sample_size)
    except OSError:
        return True
    if b"\x00" in chunk:
        return True
    try:
        chunk.decode("utf-8")
    except UnicodeDecodeError:
        return True
    return False


def discover_files(root: Path) -> list[Path]:
    """Kok dizinden baslayarak indexlenebilir dosyalarin tam listesini doner."""
    root = root.resolve()
    gitignore_spec = _load_gitignore_spec(root)
    discovered: list[Path] = []

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in DEFAULT_EXCLUDE_DIRS and not d.startswith(".git")]

        for filename in filenames:
            path = Path(dirpath) / filename
            relative = path.relative_to(root)

            if gitignore_spec and gitignore_spec.match_file(relative.as_posix()):
                continue
            if is_security_excluded(relative):
                continue

            try:
                size = path.stat().st_size
            except OSError:
                continue
            if size == 0 or size > MAX_FILE_SIZE_BYTES:
                continue

            if path.suffix.lower() not in _BINARY_SNIFF_EXEMPT_EXTENSIONS and looks_binary(path):
                continue

            discovered.append(path)

    return discovered
