"""JSON/YAML config chunking: kucukse tek chunk, buyukse top-level key'e gore boler."""

import json
from typing import Any


def chunk_config(raw_text: str, parsed: Any, inline_max_chars: int) -> list[tuple[str, str]]:
    """(key_adi_veya_bos, chunk_metni) listesi doner."""
    if parsed is None or len(raw_text) <= inline_max_chars or not isinstance(parsed, dict):
        return [("", raw_text)]

    chunks: list[tuple[str, str]] = []
    for key, value in parsed.items():
        try:
            value_text = json.dumps(value, ensure_ascii=False, indent=2)
        except TypeError:
            value_text = str(value)
        chunks.append((str(key), f"{key}:\n{value_text}"))

    return chunks or [("", raw_text)]
