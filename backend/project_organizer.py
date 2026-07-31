"""
Kural-tabanli FRONTEND/BACKEND organizasyonu (Yapilacaklar-Listesi.pdf, madde 3).

Ice aktarilan bir proje klasoru zaten FRONTEND/BACKEND yapisinda degilse, ust
seviye dosya/klasorleri isaretci dosyalarina (package.json, requirements.txt
vb.) ve dosya uzantilarina bakarak bu iki ana klasore idempotent sekilde
dagitir.

SINIRLAMA (bilerek): kural-tabanli/sezgiseldir, LLM kullanmaz - coklu stack
barindiran ya da her seyi duz src/ altinda karistiran projelerde yanlis/eksik
siniflandirma yapabilir. Boyle durumlarda ilgili giris TASINMAZ, workspace
kokunde birakilir; manager elle duzenlemeli. Gercek dosyalari yanlis tasimak,
hic tasimamaktan daha kotu bir hata siniftadir - bu yuzden belirsizlikte
"dokunma" tercih edilir.
"""

import os
import shutil
from pathlib import Path
from typing import TypedDict

FRONTEND_MARKERS = {
    "package.json",
    "vite.config.ts",
    "vite.config.js",
    "angular.json",
    "svelte.config.js",
    "next.config.js",
    "next.config.ts",
    "index.html",
}
BACKEND_MARKERS = {
    "requirements.txt",
    "pyproject.toml",
    "manage.py",
    "pom.xml",
    "go.mod",
    "Gemfile",
    "composer.json",
    "build.gradle",
    "Cargo.toml",
}
FRONTEND_EXTENSIONS = {".tsx", ".jsx", ".vue", ".svelte", ".css", ".scss", ".html"}
BACKEND_EXTENSIONS = {".py", ".java", ".go", ".rb", ".php", ".cs"}
IGNORED_NAMES = {".git", "node_modules", "__pycache__", ".venv", "venv", ".DS_Store"}
MAX_WALK_SAMPLES = 200  # alt-agac tarama erken-cikis esigi (performans)


class OrganizeResult(TypedDict):
    status: str  # "already_organized" | "organized"
    moved: list[dict]
    unclassified: list[str]


def _classify_by_extension_walk(path: Path) -> str | None:
    frontend_hits = 0
    backend_hits = 0
    for _, dirs, files in os.walk(path):
        dirs[:] = [d for d in dirs if d not in IGNORED_NAMES]
        for f in files:
            ext = Path(f).suffix
            if ext in FRONTEND_EXTENSIONS:
                frontend_hits += 1
            elif ext in BACKEND_EXTENSIONS:
                backend_hits += 1
        if frontend_hits + backend_hits > MAX_WALK_SAMPLES:
            break

    if frontend_hits > backend_hits and frontend_hits > 0:
        return "FRONTEND"
    if backend_hits > frontend_hits and backend_hits > 0:
        return "BACKEND"
    return None


def _classify_entry(path: Path) -> str | None:
    """Bir ust-seviye dosya/klasoru 'FRONTEND', 'BACKEND' ya da None (belirsiz) olarak siniflar."""
    if path.is_dir():
        try:
            names = {p.name for p in path.iterdir()}
        except OSError:
            return None

        if names & FRONTEND_MARKERS:
            return "FRONTEND"
        if names & BACKEND_MARKERS:
            return "BACKEND"
        return _classify_by_extension_walk(path)

    if path.name in FRONTEND_MARKERS:
        return "FRONTEND"
    if path.name in BACKEND_MARKERS:
        return "BACKEND"
    if path.suffix in FRONTEND_EXTENSIONS:
        return "FRONTEND"
    if path.suffix in BACKEND_EXTENSIONS:
        return "BACKEND"
    return None


def organize_project(root: Path) -> OrganizeResult:
    """Root'u FRONTEND/BACKEND yapisina idempotent sekilde dagitir.

    root zaten hem FRONTEND/ hem BACKEND/ klasorlerini iceriyorsa hicbir sey
    yapmaz. Aksi halde ust-seviye her giris (FRONTEND/BACKEND'in kendisi
    disinda) siniflandirilip ilgili klasore tasinir; siniflandirilamayanlar
    ya da hedefte zaten ayni isimde bir sey varsa dokunulmadan birakilir.
    """
    frontend_dir = root / "FRONTEND"
    backend_dir = root / "BACKEND"

    if frontend_dir.is_dir() and backend_dir.is_dir():
        return {"status": "already_organized", "moved": [], "unclassified": []}

    moved: list[dict] = []
    unclassified: list[str] = []

    for entry in sorted(root.iterdir()):
        if entry.name in IGNORED_NAMES or entry.name in ("FRONTEND", "BACKEND"):
            continue

        classification = _classify_entry(entry)
        if classification is None:
            unclassified.append(entry.name)
            continue

        target_dir = frontend_dir if classification == "FRONTEND" else backend_dir
        destination = target_dir / entry.name
        if destination.exists():
            # Cakisma - hangisinin "dogru" oldugunu tahmin etmek riskli, elle cozulmeli.
            unclassified.append(entry.name)
            continue

        target_dir.mkdir(exist_ok=True)
        shutil.move(str(entry), str(destination))
        moved.append({"name": entry.name, "to": classification})

    frontend_dir.mkdir(exist_ok=True)
    backend_dir.mkdir(exist_ok=True)

    return {"status": "organized", "moved": moved, "unclassified": unclassified}
