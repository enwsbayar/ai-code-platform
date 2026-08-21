"""LLM-destekli FRONTEND/BACKEND siniflandirmasi.

Eski project_organizer.py'nin kural-tabanli/sezgisel yaklasimini (ör.
"package.json var -> FRONTEND" - Node.js/Express backend'leri de package.json
kullandigi icin bunlari da yanlislikla FRONTEND'e atiyordu, canli testte
yakalandi) tamamen yerine alir.

Akis iki asamali - hicbir dosya, yonetici onayi olmadan TASINMAZ:
  1. plan_classification(): ust seviye her giris icin LLM'den FRONTEND/BACKEND/
     belirsiz onerisi + kisa gerekce alir, DOSYAYA DOKUNMAZ.
  2. apply_classification(): yoneticinin panelde onayladigi (istedigi gibi
     duzenleyebildigi) alt kumeyi fiilen tasir.
"""

import json
import os
import shutil
from pathlib import Path

import requests

# path_analyzer.py ile ayni Ollama ayrimi/host deseni.
OLLAMA_LLM_HOST = os.getenv("OLLAMA_LLM_HOST", "http://host.docker.internal:11435")
LLM_MODEL = os.getenv("PATH_ANALYSIS_MODEL", "qwen2.5-coder:3b")
OLLAMA_TIMEOUT_S = 180

IGNORED_NAMES = {
    ".git", "node_modules", "__pycache__", ".venv", "venv", ".DS_Store", "FRONTEND", "BACKEND",
    # .clinerules: bizim sistemimizin kendi urettigi provizyon klasoru (bkz.
    # provisioning.py) - kullanicinin projesinin bir parcasi degil, siniflandirma
    # listesine gereksiz gurultu olarak girmesin.
    ".clinerules",
}
MAX_LISTING_FILES = 40  # giris basina LLM'e gosterilen dosya sayisi ust siniri (prompt boyutu icin)
MAX_LISTING_DEPTH = 3
# Tek LLM cagrisinda gonderilen ust-seviye giris sayisi. Cline gibi gercek,
# buyuk repolarda (30+ ust-seviye giris - cogu nokta-klasor) tek dev bir
# prompt'ta hepsini birden istemek kucuk yerel modelleri (qwen2.5-coder:3b)
# "kaybettiriyordu": bazi girisleri (ozellikle nokta-klasorleri) yanit
# JSON'undan tamamen atliyor, kalanlar icin de gercek analiz yerine ayni
# tembel/genel gerekceyi ("Markdown dosyasi... arayuz kodu icermez") tekrar
# tekrar donduruyordu - canli testte Cline reposuyla yakalandi. Kucuk
# gruplar halinde ayri cagrilar, her grup icin modelin gercekten dikkatini
# dagitmadan cevap vermesini sagliyor.
BATCH_SIZE = 6


def _list_entry_files(path: Path) -> list[str]:
    """path bir dizinse icindeki dosyalarin gorece yollarini (sinirli sayida,
    sinirli derinlikte) doner - LLM'e "bu klasorde ne var" fikri vermek icin.
    Tum dosya icerigini DEGIL, yalnizca dosya adlarini/yollarini gonderiyoruz -
    siniflandirma icin cogunlukla yeterli ve prompt'u kucuk tutuyor.
    """
    if path.is_file():
        return [path.name]

    results: list[str] = []
    try:
        for p in sorted(path.rglob("*")):
            rel_parts = p.relative_to(path).parts
            if any(part in IGNORED_NAMES for part in rel_parts):
                continue
            if p.is_file() and len(rel_parts) <= MAX_LISTING_DEPTH:
                results.append("/".join(rel_parts))
            if len(results) >= MAX_LISTING_FILES:
                results.append("... (devamı var)")
                break
    except OSError:
        pass
    return results


def _describe_entries(root: Path) -> list[dict]:
    entries = []
    try:
        top_level = sorted(root.iterdir())
    except OSError:
        return []
    for entry in top_level:
        if entry.name in IGNORED_NAMES:
            continue
        entries.append({
            "name": entry.name,
            "is_dir": entry.is_dir(),
            "files": _list_entry_files(entry),
        })
    return entries


def _build_prompt(entries: list[dict]) -> str:
    listing_lines = []
    for e in entries:
        kind = "klasör" if e["is_dir"] else "dosya"
        files_str = "\n    ".join(e["files"]) if e["files"] else "(boş ya da okunamadı)"
        listing_lines.append(f'- "{e["name"]}" ({kind}):\n    {files_str}')
    listing_text = "\n".join(listing_lines)

    return (
        "Bir proje klasörünü FRONTEND/ ve BACKEND/ alt klasörlerine ayırmaya "
        "çalışıyoruz. Aşağıda projenin üst seviye girişleri ve içindeki "
        "dosyaların (sınırlı sayıda örnek) listesi var. Her giriş için bunun "
        "bir web/mobil FRONTEND (React/Vue/Angular/Svelte/düz HTML-CSS-JS "
        "arayüz kodu) mu, yoksa bir BACKEND (API sunucusu, veritabanı, iş "
        "mantığı - Node/Express, Python/FastAPI-Django-Flask, Java, Go, vb.) "
        "mu olduğunu belirle.\n\n"
        "ÖNEMLİ: \"package.json\" TEK BAŞINA frontend anlamına gelmez - "
        "Node.js/Express backend'leri de package.json kullanır. İçindeki "
        "dosyalara bak: controllers/, routes/, models/, app.js/server.js -> "
        "BACKEND işareti; App.jsx/App.tsx, components/, pages/, index.html -> "
        "FRONTEND işareti.\n\n"
        f"Girişler:\n{listing_text}\n\n"
        "SADECE geçerli JSON döndür (başka metin yazma):\n"
        '{"items": [{"name": "...", "destination": "FRONTEND"|"BACKEND"|"belirsiz", '
        '"reason": "kısa Türkçe gerekçe"}]}\n\n'
        "Her giriş için TAM OLARAK bir öge olmalı, hiçbirini atlama. Emin "
        "olamadığın girişler için \"belirsiz\" de - tahmin etmek yerine açıkça "
        "belirsiz olarak işaretlemek daha iyidir."
    )


def _call_ollama(prompt: str) -> str:
    resp = requests.post(
        f"{OLLAMA_LLM_HOST}/api/generate",
        json={"model": LLM_MODEL, "prompt": prompt, "stream": False, "format": "json"},
        timeout=OLLAMA_TIMEOUT_S,
    )
    resp.raise_for_status()
    return resp.json()["response"]


def plan_classification(root: Path) -> dict:
    """Hiçbir dosyaya dokunmaz - sadece LLM'den öneri toplar.

    Döner:
      {"status": "already_organized", "items": []} ya da
      {"status": "needs_review", "items": [{"name","destination","reason"}]}
    """
    frontend_dir = root / "FRONTEND"
    backend_dir = root / "BACKEND"
    if frontend_dir.is_dir() and backend_dir.is_dir():
        return {"status": "already_organized", "items": []}

    entries = _describe_entries(root)
    if not entries:
        return {"status": "needs_review", "items": []}

    entry_names = {e["name"] for e in entries}
    # Gruplar halinde ayri cagrilar (bkz. BATCH_SIZE basligi) - bir grubun
    # basarisiz olmasi digerlerini engellemez, sadece o gruptaki girisler
    # "belirsiz" kalir.
    items: list[dict] = []
    for i in range(0, len(entries), BATCH_SIZE):
        batch = entries[i : i + BATCH_SIZE]
        try:
            raw = _call_ollama(_build_prompt(batch))
            parsed = json.loads(raw)
            items.extend(parsed.get("items", []))
        except (requests.RequestException, json.JSONDecodeError, KeyError):
            # Ollama'ya ulasilamadi ya da gecersiz JSON dondu - bu gruptaki
            # girisler asagida "belirsiz" olarak manager'a gosterilecek,
            # hicbiri otomatik/sessizce bir yere atanmayacak.
            continue

    # LLM'in uydurmadigini dogrula: gercek olmayan bir "name" ya da gecersiz
    # bir "destination" donerse o ogeyi guvenilir sayma.
    valid_by_name: dict[str, dict] = {}
    for item in items:
        name = item.get("name")
        if name not in entry_names:
            continue
        destination = item.get("destination")
        if destination not in ("FRONTEND", "BACKEND"):
            destination = "belirsiz"
        valid_by_name[name] = {
            "name": name,
            "destination": destination,
            "reason": item.get("reason", ""),
        }

    # LLM'in atladigi (ya da tum cagrinin basarisiz oldugu) girisleri de
    # "belirsiz" olarak ekle - manager'in onune tum girisler eksiksiz cikmali.
    result_items = [
        valid_by_name.get(e["name"], {
            "name": e["name"],
            "destination": "belirsiz",
            "reason": "LLM önerisi alınamadı, elle seçilmeli.",
        })
        for e in entries
    ]

    return {"status": "needs_review", "items": result_items}


def apply_classification(root: Path, decisions: list[dict]) -> dict:
    """decisions: [{"name": str, "destination": "FRONTEND"|"BACKEND"}] -
    yoneticinin onayladigi/duzenledigi alt kume. "belirsiz" ya da listede
    olmayan girisler workspace kokunde OLDUGU GIBI birakilir (project_organizer.py
    ile ayni "belirsizlikte dokunma" ilkesi).
    """
    frontend_dir = root / "FRONTEND"
    backend_dir = root / "BACKEND"
    frontend_dir.mkdir(exist_ok=True)
    backend_dir.mkdir(exist_ok=True)

    moved: list[dict] = []
    skipped: list[dict] = []
    for decision in decisions:
        name = decision.get("name")
        destination = decision.get("destination")
        if destination not in ("FRONTEND", "BACKEND"):
            continue
        if not name or name in ("FRONTEND", "BACKEND"):
            continue

        source = root / name
        if not source.exists():
            skipped.append({"name": name, "reason": "Kaynak bulunamadı."})
            continue

        target_dir = frontend_dir if destination == "FRONTEND" else backend_dir

        if source.is_dir():
            # Klasorun KENDISINI degil, ICINDEKI ogeleri hedefe tasi - "dosya1/"
            # gibi anlamsiz/gecici bir isim sarmalayici olarak kalmasin, hedef
            # (FRONTEND/BACKEND) projenin gercek koku olsun. Her cocuk ayri ayri
            # cakisma kontrolunden gecer; cakisan cocuklar kaynak klasorde kalir.
            any_moved = False
            any_conflict = False
            for child in sorted(source.iterdir()):
                dest_child = target_dir / child.name
                if dest_child.exists():
                    skipped.append({
                        "name": f"{name}/{child.name}",
                        "reason": "Hedefte aynı isimde bir öğe zaten var.",
                    })
                    any_conflict = True
                    continue
                shutil.move(str(child), str(dest_child))
                any_moved = True
            if any_moved:
                moved.append({"name": name, "to": destination})
            if not any_conflict:
                try:
                    source.rmdir()  # tum cocuklar tasindiysa artik bos, kalinti klasoru birakma
                except OSError:
                    pass
        else:
            dest_path = target_dir / name
            if dest_path.exists():
                skipped.append({"name": name, "reason": "Hedefte aynı isimde bir öğe zaten var."})
                continue
            shutil.move(str(source), str(dest_path))
            moved.append({"name": name, "to": destination})

    return {"moved": moved, "skipped": skipped}
