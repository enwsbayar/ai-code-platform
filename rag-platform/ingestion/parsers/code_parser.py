"""Cok dilli kod parsing: tree-sitter ile syntax-aware (AST) parsing.

Uzantidan dile eslenir (config.LANGUAGE_MAP); dil taniniyorsa tree-sitter
parser'i yuklenip dosya UTF-8 olarak okunur ve AST cikarilir. Dil haritada
yoksa (desteklenmeyen/tanimsiz dil) None donulur; caller duz metin
chunking'e (recursive splitting) fallback yapmalidir.
"""

from pathlib import Path
from typing import Optional

from tree_sitter_language_pack import get_parser

from config import LANGUAGE_MAP


def parse_code(path: Path) -> tuple[Optional[object], Optional[bytes], Optional[str]]:
    """(tree, source_bytes, language) doner. Desteklenmeyen dil icin (None, None, None)."""
    language = LANGUAGE_MAP.get(path.suffix.lower())
    if language is None:
        return None, None, None

    try:
        parser = get_parser(language)
    except Exception:
        return None, None, language

    source_bytes = path.read_bytes()
    tree = parser.parse(source_bytes)
    return tree, source_bytes, language
