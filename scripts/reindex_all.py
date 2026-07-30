"""Gecelik cron emniyet agi (faz3.md 3.2): tum projelerin workspace_path'lerini +
CORPORATE_DOCS_ROOT'u sirayla yeniden indeksler.

Asil tetikleyici her projenin kendi post-commit git hook'u (bkz.
backend/provisioning.py -> _write_post_commit_hook); bu script onun kacirdigi
durumlar icin (hook hic calismadi, commit disi degisiklik, ilk kurulum) emniyet agi.
Incremental hash sayesinde (ingestion/pipeline.py, Faz 1 oncesi zaten vardi)
degismeyen dosyalar atlanir - her calistirma ucuzdur.

Kullanim: python reindex_all.py
"""

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "backend"))
sys.path.insert(0, str(REPO_ROOT / "rag-platform"))

from config import CORPORATE_DOCS_ROOT  # noqa: E402
from database import get_connection  # noqa: E402
from ingestion.pipeline import run  # noqa: E402


def reindex_all() -> None:
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id, name, workspace_path FROM projects WHERE workspace_path IS NOT NULL")
        projects = cursor.fetchall()
    finally:
        cursor.close()
        conn.close()

    roots = [(p["name"], p["workspace_path"]) for p in projects]
    if CORPORATE_DOCS_ROOT:
        roots.append(("corporate-docs", CORPORATE_DOCS_ROOT))

    for name, root in roots:
        if not Path(root).is_dir():
            print(f"[reindex_all] atlaniyor ({name}): '{root}' bu makinede bulunamadi.")
            continue
        print(f"[reindex_all] === {name} ({root}) ===")
        try:
            stats = run(root)
            print(f"[reindex_all] {name}: {stats}")
        except Exception as exc:
            print(f"[reindex_all] HATA ({name}): {exc}", file=sys.stderr)


if __name__ == "__main__":
    reindex_all()
