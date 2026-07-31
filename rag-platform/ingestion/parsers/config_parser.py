"""JSON/YAML config dosyalarinin yapisal parse edilmesi (anahtar-deger korunur)."""

import json
from pathlib import Path
from typing import Any

import yaml


def parse_config(path: Path) -> Any:
    """Config dosyasini parse eder. Parse edilemezse None doner (fallback: duz metin)."""
    raw = path.read_text(encoding="utf-8", errors="ignore")
    try:
        if path.suffix.lower() == ".json":
            return json.loads(raw)
        return yaml.safe_load(raw)
    except Exception:
        return None
