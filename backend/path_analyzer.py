"""Ice aktarilan (organize_project ile FRONTEND/BACKEND'e dagitilmis) bir
projede, tasima nedeniyle kirilmis olabilecek path referanslarini yerel bir
LLM'e (Ollama) buldurur. Sonuc, manager'in panelde tek tek (ya da hepsini
birden) onaylayip UYGULAYABILECEGI bir oneri listesidir - hicbir dosya burada
DOGRUDAN degistirilmez (bkz. apply_path_fixes, ayri ve acik bir onay adimi).

SINIRLAMA (bilerek, project_organizer.py'nin ayni ilkesiyle tutarli): LLM
yanlis/eksik oneri uretebilir - bu yuzden hicbir oneri manager onayi olmadan
uygulanmaz. Analiz yalnizca kok seviyesindeki ve FRONTEND//BACKEND kokundeki
bilinen config dosyalarini tarar (tum kod tabanini taramak hem pahali hem de
gercek path kirilmalarinin buyuk cogunlugu zaten bu dosyalarda olur).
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


def analyze_path_issues(project_root: Path) -> list[dict]:
    """project_root: organize_project'in calistigi kok (host/container-ici
    gorunum - _candidate_files zaten sadece bu surecin kendi dosya sistemi
    uzerinden okuyor, _host_join'deki host/container ayrimina burada gerek yok).
    """
    issues: list[dict] = []
    next_id = 1

    for file_path in _candidate_files(project_root):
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
