"""Duz metin okuma (.txt, .md ve bilinmeyen/tanimsiz uzantilar)."""

from pathlib import Path


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="ignore")
