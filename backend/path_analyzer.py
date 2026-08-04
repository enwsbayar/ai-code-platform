"""Ice aktarilan (organize_project ile FRONTEND/BACKEND'e dagitilmis) bir
projede, tasima nedeniyle kirilmis olabilecek path referanslarini yerel bir
LLM'e (Ollama) buldurur. Sonuc, manager'in panelde tek tek (ya da hepsini
birden) onaylayip UYGULAYABILECEGI bir oneri listesidir - hicbir dosya burada
DOGRUDAN degistirilmez (bkz. apply_path_fixes, ayri ve acik bir onay adimi).

SINIRLAMA (bilerek): LLM yanlis/eksik oneri uretebilir - bu yuzden hicbir
oneri manager onayi olmadan uygulanmaz. Iki kademeli tarama yapiyoruz:
  1. Kok seviyesindeki ve FRONTEND/BACKEND kokundeki bilinen config dosyalari
     (her zaman LLM'e gonderilir - ucuz, kucuk sayida dosya).
  2. Gercek kod dosyalari (moved_names ile bilinen eski ust-seviye klasor
     adlari verildiyse): tum FRONTEND/BACKEND agaci ucuz bir string aramasiyla
     (LLM'siz) taranir, icinde eski isimlerden biri gecen dosyalar bulunur -
     SADECE bunlar (tum kod tabani degil) LLM'e gonderilir. Boylece "dosya1
     klasorundeki bir backend URL'i hala 'dosya2' diye referans veriyor" gibi
     kod-ici kirilmalar da yakalanir, her dosyayi LLM'e gondermenin maliyeti
     olmadan.
"""

import json
import os
from pathlib import Path

import requests

# rag-platform/config.py ile ayni ikili Ollama ayrimi (embed vs generation
# sunucusu) - backend Docker container icinde calisirken Ollama host'ta (bare)
# calisiyor, bu yuzden QDRANT_HOST'taki ayni "host.docker.internal" deseni
# kullanilir.
OLLAMA_LLM_HOST = os.getenv("OLLAMA_LLM_HOST", "http://host.docker.internal:11435")
LLM_MODEL = os.getenv("PATH_ANALYSIS_MODEL", "qwen2.5-coder:3b")
OLLAMA_TIMEOUT_S = 120

CANDIDATE_FILENAMES = (
    "docker-compose.yml",
    "docker-compose.yaml",
    "package.json",
    "tsconfig.json",
    "vite.config.ts",
    "vite.config.js",
    "webpack.config.js",
    "next.config.js",
    "next.config.ts",
    ".env",
    ".env.example",
    "Makefile",
)

MAX_FILE_BYTES = 20_000  # bu boyuttan buyuk dosyalar (ör. kilitli lockfile'lar) atlanir

SOURCE_CODE_EXTENSIONS = {
    ".js", ".jsx", ".ts", ".tsx", ".py", ".java", ".go", ".rb", ".php", ".cs",
    ".json", ".yml", ".yaml", ".html", ".css",
}
IGNORED_SCAN_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", ".clinerules"}
MAX_SOURCE_CANDIDATES = 15  # eski-isim gecen dosyalardan LLM'e gonderilecek ust sinir (maliyet/sure)


def _candidate_files(project_root: Path) -> list[Path]:
    found = []
    search_dirs = [project_root, project_root / "FRONTEND", project_root / "BACKEND"]
    for d in search_dirs:
        if not d.is_dir():
            continue
        for name in CANDIDATE_FILENAMES:
            candidate = d / name
            if candidate.is_file() and candidate.stat().st_size <= MAX_FILE_BYTES:
                found.append(candidate)
    return found


def _source_code_candidates(project_root: Path, moved_names: list[str]) -> list[Path]:
    """FRONTEND/BACKEND agacinda, icinde eski (tasima-oncesi) ust-seviye
    klasor adlarindan biri GECEN dosyalari bulur - LLM'siz, ucuz bir string
    aramasi. Bu, "dosya2 icindeki bir dosya hala 'dosya1'e referans veriyor"
    turu kod-ici kirilmalarin yakalanmasini saglar, tum agaci LLM'e gondermeden.
    """
    if not moved_names:
        return []

    found: list[Path] = []
    for base_name in ("FRONTEND", "BACKEND"):
        base = project_root / base_name
        if not base.is_dir():
            continue
        for file_path in base.rglob("*"):
            if len(found) >= MAX_SOURCE_CANDIDATES:
                return found
            if not file_path.is_file():
                continue
            if any(part in IGNORED_SCAN_DIRS for part in file_path.relative_to(project_root).parts):
                continue
            if file_path.suffix not in SOURCE_CODE_EXTENSIONS:
                continue
            try:
                if file_path.stat().st_size > MAX_FILE_BYTES:
                    continue
                content = file_path.read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            if any(name in content for name in moved_names):
                found.append(file_path)
    return found


def _build_prompt(rel_path: str, content: str) -> str:
    return (
        "Bir proje FRONTEND/ ve BACKEND/ klasorlerine yeniden organize edildi: "
        "eskiden kok dizinde duran her sey artik FRONTEND/ ya da BACKEND/ altinda. "
        "Asagidaki dosya bu tasimadan ETKILENMIS OLABILIR - icindeki path/yol "
        "referanslarini incele, tasima yuzunden artik YANLIS olan (var olmayan "
        "bir yere isaret eden) satirlari bul.\n\n"
        f"Dosya yolu (yeni, tasima sonrasi): {rel_path}\n\n"
        "Dosya icerigi:\n```\n" + content + "\n```\n\n"
        "SADECE gecerli JSON dondur (baska hicbir metin yazma), su sekilde:\n"
        '{"issues": [{"description": "kisa aciklama (Turkce)", '
        '"old_text": "dosyada birebir gecen, degisecek satir/parca", '
        '"new_text": "onerilen duzeltme"}]}\n\n'
        "Hicbir sorun yoksa: {\"issues\": []}\n"
        "old_text, dosyada TAM OLARAK gectigi sekilde olmali (birebir string "
        "eslesme icin kullanilacak) - baglam eklemeden, tek satir/ifade."
    )


def _call_ollama(prompt: str) -> str:
    resp = requests.post(
        f"{OLLAMA_LLM_HOST}/api/generate",
        json={"model": LLM_MODEL, "prompt": prompt, "stream": False, "format": "json"},
        timeout=OLLAMA_TIMEOUT_S,
    )
    resp.raise_for_status()
    return resp.json()["response"]


def analyze_path_issues(project_root: Path, moved_names: list[str] | None = None) -> list[dict]:
    """project_root: organize_project'in calistigi kok (host/container-ici
    gorunum - _candidate_files zaten sadece bu surecin kendi dosya sistemi
    uzerinden okuyor, _host_join'deki host/container ayrimina burada gerek yok).

    moved_names: llm_organizer.apply_classification'in tasidigi eski ust-seviye
    isimler (ör. ["dosya1", "dosya2"]) - verilirse kod dosyalari da taranir
    (bkz. _source_code_candidates). Verilmezse (ör. proje zaten organize
    edilmisti, hic tasima olmadi) yalnizca bilinen config dosyalari taranir.
    """
    issues: list[dict] = []
    next_id = 1

    all_candidates = _candidate_files(project_root) + _source_code_candidates(project_root, moved_names or [])

    for file_path in all_candidates:
        rel_path = str(file_path.relative_to(project_root)).replace("\\", "/")
        try:
            content = file_path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue

        try:
            raw = _call_ollama(_build_prompt(rel_path, content))
            parsed = json.loads(raw)
        except (requests.RequestException, json.JSONDecodeError, KeyError):
            # LLM'e ulasilamadi ya da gecersiz JSON dondu - bu dosyayi
            # sessizce atla, tum analiz cagrisini dusurme.
            continue

        for item in parsed.get("issues", []):
            old_text = item.get("old_text")
            new_text = item.get("new_text")
            if not old_text or new_text is None:
                continue
            # LLM'in uydurmadigini dogrula: onerdigi old_text dosyada
            # gercekten birebir geciyor mu? Gecmiyorsa apply asamasinda
            # zaten sessizce atlanacak ama burada hic listelememek daha iyi -
            # manager'a hicbir zaman uygulanamayacak bir oneri gostermeyelim.
            if old_text not in content:
                continue
            issues.append({
                "id": next_id,
                "file_path": rel_path,
                "description": item.get("description", ""),
                "old_text": old_text,
                "new_text": new_text,
            })
            next_id += 1

    return issues


def apply_path_fixes(project_root: Path, fixes: list[dict]) -> list[dict]:
    """Manager'in onayladigi oneri alt kumesini uygular. Her fix icin dosyayi
    okur, old_text -> new_text degistirir (ilk esleseni), yazar. old_text artik
    dosyada yoksa (baska bir degisiklikle cakismis olabilir) o fix 'skipped'
    olarak isaretlenir, hata firlatilmaz - digerlerinin uygulanmasini engellemez.
    """
    results = []
    for fix in fixes:
        file_path = project_root / fix["file_path"]
        entry = {"file_path": fix["file_path"], "old_text": fix["old_text"]}
        try:
            content = file_path.read_text(encoding="utf-8")
        except OSError:
            entry["status"] = "skipped"
            entry["reason"] = "Dosya okunamadi."
            results.append(entry)
            continue

        if fix["old_text"] not in content:
            entry["status"] = "skipped"
            entry["reason"] = "Belirtilen metin dosyada bulunamadi (baska bir degisiklik olmus olabilir)."
            results.append(entry)
            continue

        new_content = content.replace(fix["old_text"], fix["new_text"], 1)
        file_path.write_text(new_content, encoding="utf-8")
        entry["status"] = "applied"
        results.append(entry)

    return results
