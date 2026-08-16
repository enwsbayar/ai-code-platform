# Yeni/farklı bir makinede bu platformu ayağa kaldırma

Bu dosya, `git pull` sonrası **kodun** güncellenmesiyle **makinenin** çalışır
duruma gelmesinin AYNI ŞEY OLMADIĞINI** unutmamak için var. Docker durumu,
Python venv'leri, `.env` dosyaları, veritabanı içeriği/şeması ve kurulu Cline
extension'ı git'in parçası değil — her biri o makineye özel, ayrı ayrı
doğrulanması/kurulması gerekiyor. Bu liste, 2026-08-12'de "kendi PC"de RAG'in
hiç çalışmadığı bir oturumda üst üste bulunan gerçek arızalardan çıkarıldı.

## 1. Kodu çek

**Dikkat**: 2026-08-16 itibarıyla en güncel çalışma (dark mode, canvas
pan/zoom, çoklu-referans, dosya-sistemi prototipi) `main`'de DEĞİL,
`feature/ui-polish` dalında — henüz merge edilmedi. `main`'i çekmek bunların
hiçbirini getirmez.

```bash
git fetch origin
git checkout feature/ui-polish
git pull origin feature/ui-polish
```

(`main`'e geçmek istersen `git checkout main && git pull origin main` — ama
o zaman bugünkü UI/canvas çalışması yok.)

Bu, `backend/`, `rag-platform/*.py`, `hook-scripts/*.ps1`, `cline/` kaynağı,
`database/init.sql` dahil her şeyi günceller. **Ama aşağıdakilerin hiçbiri
otomatik güncellenmez.**

## 2. Docker

- Docker Desktop'ı elle başlat (otomatik açılmıyor).
- `docker compose up -d --build` — **`--build` şart.** Sade `up -d` var olan
  eski image'ı kullanmaya devam eder; backend'de yeni endpoint eklendiyse
  (`git log backend/main.py` ile kontrol et) o image'da hiç olmaz, sessizce
  eski davranışa döner.

## 3. Veritabanı şeması

`database/init.sql` **SADECE boş bir Postgres volume'unda** çalışır —
mevcut bir veritabanına sonradan eklenen `ALTER TABLE`/`CREATE TABLE`
satırları otomatik uygulanmaz. Kontrol et:

```bash
docker exec cline_db psql -U cline_user -d cline_db -c "\dt"
docker exec cline_db psql -U cline_user -d cline_db -c "\d projects"
```

`project_references` tablosu **olmalı** (proje çoklu-referans ilişkisi,
bkz. `CLAUDE.md`). Yoksa iki durum var:

- **`projects` tablosunda hâlâ `based_on_project_id` kolonu varsa** (eski
  tek-referans şeması) — aşağıdaki migration'ı çalıştır, mevcut veriyi
  taşır ve eski kolonu kaldırır:
  ```sql
  BEGIN;
  CREATE TABLE project_references (
    project_id           INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    reference_project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    created_at           TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, reference_project_id),
    CHECK (project_id <> reference_project_id)
  );
  INSERT INTO project_references (project_id, reference_project_id)
  SELECT id, based_on_project_id FROM projects WHERE based_on_project_id IS NOT NULL;
  ALTER TABLE projects DROP COLUMN based_on_project_id;
  COMMIT;
  ```
- **`based_on_project_id` kolonu da yoksa** (hiç referans şeması hiç
  kurulmamış) — sadece yukarıdaki `CREATE TABLE project_references` bloğunu
  (INSERT/DROP COLUMN olmadan) çalıştır.

Bunun dışında `database/init.sql`'i baştan sona okuyup başka eksik
`ALTER TABLE` satırı olup olmadığını da kontrol et (yeni sütun eklenmiş
olabilir) — eksik olan varsa elle çalıştır.

## 4. `rag-platform/.venv`

```bash
cd rag-platform
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

`requirements.txt`'e yeni paket eklenmiş olabilir (bu oturumda `fastapi`
venv'de hiç kurulu değildi, `api_server.py` `ModuleNotFoundError` ile
çöküyordu). Bu venv yoksa `python -m venv .venv` ile oluştur.

## 5. `rag-platform/.env`

`.env` git'te değil (gitignored) — makineye özel, elle taşınmalı/kontrol
edilmeli. `.env.example` ile karşılaştır, özellikle:

- `CODE_EMBED_MODEL` / `DOC_EMBED_MODEL` — güncel: `bge-m3`. Eski
  (`all-minilm`, `nomic-embed-text`) kalmışsa Türkçe sorgularda retrieval
  kalitesi düşer.
- `CODE_COLLECTION` / `DOC_COLLECTION` — embed modeliyle **eşleşmeli**
  (`code_chunks_bgem3` / `doc_chunks_bgem3`). Uyuşmazsa Qdrant'ta sessizce
  boyut çakışması olur.
- `OLLAMA_LLM_HOST` — **makineye göre değişir.** Bazı makinelerde ayrı bir
  CPU-only generation sunucusu (11435) olabilir, bazılarında (örn. "kendi
  PC") tek Ollama örneği var (11434) — o makinede iki ayrı Ollama sürecinin
  gerçekten çalışıp çalışmadığını kontrol et, körü körüne kopyalama.
- `RAG_PROJECT` — bu alan bir proje adına sabitlenmiş olabilir (manuel
  test/script kullanımı için). Artık var olmayan bir projeyi gösteriyorsa
  MCP server hiç açılmaz (`identity.IdentityError`).

Ollama'da gereken modellerin çekili olduğunu doğrula: `ollama list` →
`bge-m3`, ve `LLM_MODEL`'de neyse o (örn. `qwen2.5-coder:3b`).

## 6. Cline extension'ı yeniden kur

**`git pull` VS Code'daki kurulu extension'ı GÜNCELLEMEZ.** Kaynak
(`cline/apps/vscode/`) güncellenir ama derlenip paketlenip yeniden
kurulmadıkça VS Code eski (belki hâlâ gerçek Marketplace sürümü, hiç bizim
fork değil) build'i kullanmaya devam eder.

```powershell
cd cline\apps\vscode
.\scripts\reinstall-local.ps1
```

Gerekli: `bun` kurulu olmalı, ve **Git'in `bash.exe`'i PATH'te olmalı**
(`proto-lint.sh` adımı bunu arıyor — bulamazsa `bun: command not found:
bash` ile build'in tam sonunda patlar; `$env:PATH = "C:\Program
Files\Git\bin;" + $env:PATH` ile geçici olarak ekleyip tekrar dene).

Bittiğinde VS Code'da `Ctrl+Shift+P` → "Developer: Reload Window".
Kurulumu doğrulamak için: kurulu extension klasöründe (`%USERPROFILE%\
.vscode\extensions\saoudrizwan.claude-dev-X.X.X\`) "Kurumsal Giriş"
metnini ara — bulunamıyorsa hâlâ stock/Marketplace sürümü kurulu demektir.

## 7. Cline'ın kendi ayarları (bu da git'te değil)

- **`%APPDATA%\Code\User\globalStorage\saoudrizwan.claude-dev\settings\
  cline_mcp_settings.json`** — `command`/`args` alanlarının
  `rag-platform\.venv\Scripts\python.exe` ve `rag-platform\mcp_server\
  server.py`'yi gösterdiğini doğrula (bu oturumda eski bir klasör yapısına
  — `backend\venv`, `backend\mcp_server\` — işaret ediyordu, ikisi de artık
  yok).
- Cline Settings → API Provider'da bir "Ollama" base URL'i varsa portu
  kontrol et (makineye göre 11434/11435 farklı olabilir).
- `hooksEnabled` ayarı açık olmalı (varsayılan `true`, ama kapatılmış
  olabilir).

## 8. Uçtan uca doğrulama

```bash
curl http://localhost:8000/health      # backend
curl http://localhost:8100/health      # rag-platform api_server
curl http://localhost:6333/collections # qdrant
```

Panelden (`localhost:5173`) giriş yapıp bir projede "Analizle" çalıştır,
sonra o projeye bağlı başka bir projede Cline'a bir şey yazdırıp referans
projenin konvansiyonlarını (isimlendirme, yapı) gerçekten kullanıp
kullanmadığına bak — bu, tüm zincirin (kimlik → retrieval → hook →
`beforeModel` enjeksiyonu) çalıştığının en güvenilir kanıtı.

## Canvas "dosya sistemi" prototipi — kurulum gerekmiyor, ama dikkat

Manager panelinin Canvas görünümüne eklendi: proje kartlarını bir "Dosya"nın
içine gruplama, dosya içine dosya (sonsuz iç-içe), renklendirilebilir/
boyutlandırılabilir yorum kutuları, dosya içindeyken Giriş/Çıkış modülleriyle
dışarıdan referans proje ekleme.

**Tamamen tarayıcı-yerel** — `localStorage` (`cline_canvas_prototype`),
backend'e/DB'ye hiç kaydedilmiyor (bilinçli karar: önce etkileşim modeli
otursun, sonra istenirse kalıcı hale getirilir). Bunun makine kurulumu
açısından anlamı:

- Yeni bir makinede bu özellik için **hiçbir kurulum/migration gerekmiyor** -
  kod `git pull` ile gelir gelmez çalışır.
- Ama **bu PC'de canvas'a kurduğun dosya/yorum/renk düzeni staj yerindeki
  PC'ye (ya da başka bir tarayıcıya) taşınmaz** - her tarayıcı kendi
  localStorage'ında ayrı bir durum tutar. Gerçek proje verisi (projeler,
  referanslar) elbette DB'den geldiği için heryerde aynı; sadece canvas'taki
  görsel gruplama/yerleşim o bilgisayara/tarayıcıya özel kalıyor.

Bilinen sınırlamalar (henüz yapılmadı, ileride istenirse eklenir):
- Gerçek `project_references` bağlantısı iki proje farklı dosyalardaysa
  hiçbir kartta görünmüyor (Giriş/Çıkış'taki "dışarıdan referans" rozetine
  benzer bir şey proje-proje referansları için yok).
- Yorum kutusu silme onay istemiyor (dosya siliniyor, bilinçli fark - gerçek
  veri değil).
- "Tüm bağlantıları kaldır" rozeti bir projenin sadece GİDEN referanslarını
  sayıyor.
- Seçili birden fazla kartı birlikte sürükleyip taşıma yok, klavye
  kısayolları yok, zoom yüzdesi göstergesi yok.

## Bu oturumda (2026-08-12) sırayla bulunan gerçek arızalar

Referans için — aynı sınıf hatalar başka bir makinede de çıkabilir:

1. Docker Desktop çalışmıyordu.
2. `backend/main.py`'de HEAD'de syntax hatası vardı (yanlışlıkla
   commit'lenmiş bozuk calculator kodu) — düzeltildi, artık `main`'de yok.
3. Backend Docker image'ı 5 gün eskiydi, o haftaki tüm RAG/referans-proje
   endpoint'leri image'da yoktu.
4. DB şeması `based_on_project_id` migration'ından önceydi.
5. `rag-platform/.venv`'de `fastapi` kurulu değildi.
6. `rag-platform/.env` eski embedding config'i taşıyordu.
7. Kullanıcı temizliğinde yeni hesaba `os_username` atanmamıştı — kimlik
   çözümü kırıldı.
8. `hook_query.py` Windows cp1252 konsol kodlamasında Unicode karakterlerde
   çöküyordu (sessizce, `2>$null` yüzünden).
9. `cline_mcp_settings.json` eski bir klasör yapısına işaret ediyordu.
10. `rag-platform/.env`'deki `RAG_PROJECT` silinmiş bir projeyi gösteriyordu.
11. **En büyüğü**: Cline'ın `hooks-adapter.ts`'i `TaskStart`/
    `UserPromptSubmit`'in `contextModification`'ını hiçbir zaman modele
    iletmiyordu (`AgentStopControl` tipi bunu taşımıyor) — `beforeModel`
    hook'u eklenip gerçek mesaj enjeksiyonu yapılana kadar "garantili RAG
    enjeksiyonu" hiç çalışmamıştı. Bu artık `cline/apps/vscode/src/sdk/
    hooks-adapter.ts`'de düzeltildi ve commit'lendi.

Hiçbiri birbirine bağlı değildi — hepsi ayrı ayrı, üst üste birikmiş
"bu platform hâlâ tek-makine varsayımıyla yazılmış" sorunlarıydı.
