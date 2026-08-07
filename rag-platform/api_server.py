"""rag-platform icin kucuk bir HTTP API - backend (Docker container'i icinde
calisiyor, bare-host rag-platform surecine dogrudan erisemiyor) buradan
indeksleme tetikler, ilerleme sorar, indexlenmis chunk'lari listeler.

QDRANT_HOST/OLLAMA_LLM_HOST ile ayni desen: backend, host.docker.internal
uzerinden bu sunucuya ulasir (bkz. backend/main.py REINDEX_API_HOST).

Calistirma: python api_server.py  (bare-host, .venv icinden)
"""

import threading
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from qdrant_client.http import models as qmodels

from config import CODE_COLLECTION, DOC_COLLECTION
from ingestion.pipeline import run as run_ingestion
from vectorstore.qdrant_store import get_client

app = FastAPI()
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"]
)

# project_name -> ilerleme durumu. Tek-surecli bare-host process'te yasadigi
# icin bellek-ici tutmak yeterli - backend/panel bunu poll eder.
_progress: dict[str, dict] = {}
_lock = threading.Lock()


class IndexRequest(BaseModel):
    project_name: str
    workspace_path: str


def _do_index(project_name: str, workspace_path: str) -> None:
    def on_progress(current: int, total: int, current_file: str) -> None:
        with _lock:
            _progress[project_name].update({"current": current, "total": total, "current_file": current_file})

    try:
        result = run_ingestion(workspace_path, on_progress=on_progress)
        with _lock:
            _progress[project_name].update({"status": "done", "result": result})
    except Exception as exc:
        with _lock:
            _progress[project_name].update({"status": "error", "error": str(exc)})


@app.post("/index")
def start_index(request: IndexRequest):
    with _lock:
        existing = _progress.get(request.project_name)
        if existing and existing["status"] == "running":
            raise HTTPException(status_code=409, detail="Bu proje için indeksleme zaten çalışıyor.")
        _progress[request.project_name] = {
            "status": "running", "current": 0, "total": 0, "current_file": None,
            "error": None, "result": None,
        }

    thread = threading.Thread(
        target=_do_index, args=(request.project_name, request.workspace_path), daemon=True
    )
    thread.start()
    return {"message": "İndeksleme başlatıldı."}


@app.get("/index/{project_name}/progress")
def get_progress(project_name: str):
    with _lock:
        progress = _progress.get(project_name)
    if not progress:
        return {"status": "not_started", "current": 0, "total": 0, "current_file": None}
    return progress


@app.delete("/index")
def delete_index(workspace_path: str):
    """workspace_path'e ait tum chunk'lari (kod+dokuman) Qdrant'tan siler.

    Proje silindiginde cagrilir (bkz. backend/main.py delete_project) - chunk'lar
    projects tablosuna degil index_root'a (bu alan) bagli oldugu icin, projeyi
    DB'den silmek onlari kendiliginden temizlemiyordu. Ayni isimle yeni bir proje
    acildiginda (ayni workspace_path) eski, oksuz chunk'lar hala eslesip yanlislikla
    "zaten indexlenmis" gibi gorunuyordu - canli testte yakalandi.
    """
    index_root = str(Path(workspace_path).resolve())
    root_filter = qmodels.Filter(
        must=[qmodels.FieldCondition(key="index_root", match=qmodels.MatchValue(value=index_root))]
    )

    deleted_from = []
    for collection in (CODE_COLLECTION, DOC_COLLECTION):
        try:
            get_client().delete(collection_name=collection, points_selector=qmodels.FilterSelector(filter=root_filter))
            deleted_from.append(collection)
        except Exception:
            # Koleksiyon henuz olusturulmamis olabilir (hic indexleme yapilmadan once) - yoksayilir.
            continue

    return {"message": "Chunk'lar silindi.", "collections": deleted_from}


@app.get("/index/{project_name}/chunks")
def get_chunks(project_name: str, workspace_path: str, limit: int = 50):
    """workspace_path ile index_root filtrelenir - proje adi degil, gercek
    index_root chunk'lari benzersiz tanimlayan alan (ayni ada sahip farkli
    workspace_path senaryosuna karsi guvenilir)."""
    index_root = str(Path(workspace_path).resolve())
    root_filter = qmodels.Filter(
        must=[qmodels.FieldCondition(key="index_root", match=qmodels.MatchValue(value=index_root))]
    )

    chunks = []
    for collection in (CODE_COLLECTION, DOC_COLLECTION):
        try:
            results, _ = get_client().scroll(
                collection_name=collection, scroll_filter=root_filter, limit=limit, with_payload=True,
            )
        except Exception:
            # Koleksiyon henuz olusturulmamis olabilir (hic indexleme yapilmadan once).
            continue
        for r in results:
            payload = r.payload or {}
            text = payload.get("text", "") or ""
            chunks.append({
                "collection": collection,
                "file_path": payload.get("file_path"),
                "chunk_type": payload.get("chunk_type"),
                "name": payload.get("name"),
                "source_type": payload.get("source_type"),
                "language": payload.get("language"),
                "snippet": text[:300],
            })
    return {"chunks": chunks, "count": len(chunks)}


@app.get("/health")
def health():
    return {"status": "ok"}


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8100)
