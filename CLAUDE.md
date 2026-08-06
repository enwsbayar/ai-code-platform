# ai-code-platform

Kurumsal bir "governance" katmani: Cline'in (vendored fork, `cline/`) etrafina
RBAC dosya izinleri, RAG-indexlenmis kurumsal dokumanlar/kod, ve audit log
ekliyor. Amac: bir gelistirici/misafir Cline ile kod yazarken hem kurumsal
standartlara hem de (varsa) referans bir projenin konvansiyonlarina uysun,
izinsiz dosyalara yazamasin.

## Mimari

- **`backend/`** - FastAPI + Postgres (Docker). Kullanici/rol/proje/izin
  yonetimi, JWT auth, hook'lara ACL bilgisi servis eder (`/internal/*`).
  `main.py` tek dosya, buyuk (~1700 satir).
- **`frontend/`** - React/Vite, manager paneli (`ManagerDashboard.tsx` en
  buyuk dosya: proje/kullanici/rol yonetimi, dosya-erisim editoru, canvas
  view).
- **`rag-platform/`** - Qdrant + Ollama tabanli RAG. **Docker disinda, bare
  host sureci** olarak calisir (kod degisiklikleri rebuild gerektirmez, ama
  `backend/` Docker image'ina gomulu - degisiklik icin rebuild+restart
  lazim). Detaylar icin `rag-platform/README.md`.
- **`cline/`** - vendored Cline fork. Ozel "Kurumsal Giris" webview'i,
  gercek workspace cwd'sine gore hook discovery, custom `run_commands` tool.
  Degisiklik sonrasi `apps/vscode/scripts/reinstall-local.ps1` ile
  rebuild+reinstall gerekir (version otomatik bump edilir, ayni versiyon
  sessizce no-op'lar).
- **`hook-scripts/`** - PowerShell hook'lari (`TaskStart`, `PreToolUse`,
  `PostToolUse`, `UserPromptSubmit`), her projeye `.clinerules/hooks/`
  altina `provisioning.py` tarafindan taze kopyalanir.

## Guvenlik modeli - gercek durum

Hook'lar (`PreToolUse`/`PostToolUse`) sadece **uyari** verebiliyor - Cline
4.0.12 tek bir tool cagrisini durduramiyor, sadece tum task'i iptal
edebiliyor. Gercek engelleme katmani OS-seviyesi NTFS ACL olmali
(`apply_acl.ps1`, `provision_user.ps1`) ama **bu gelistirme makinesinde
kurulu degil** (tek hesap) - yani su an hicbir sey gercekten engellenmiyor,
sadece modele "buraya yazma" diye hatirlatiliyor. Canli testte bu bosluk
somut olarak gozlemlendi: bir Cline session'i kendi proje klasorunun disina
cikip platformun kendi `backend/main.py`'sine kadar okuyup yazabildi.
Gercek coklu-kullanicili kuruluma gecmeden once bu mutlaka kurulmali.

## Bilinen tuzaklar

- **Docker networking**: backend container'dan host'taki Qdrant/Ollama/
  rag-platform-api_server'a `host.docker.internal` ile eris, `localhost`
  degil (backend'in kendi icini gosterir).
- **Postgres portu 5433**, 5432 degil - bu makinede native Windows Postgres
  zaten 5432'yi tutuyor.
- **Host/container path ikiligi**: `WORKSPACE_ROOT` (container-ici) vs
  `HOST_WORKSPACE_ROOT` (host-native, DB'ye yazilir, RAG bare-host sureci ve
  `vscode://file/` URI'leri bunu kullanir). `Path.resolve()` KULLANMA - yanlis
  OS'un path kurallarini uygular, `_host_join()`/`_container_path_from_
  workspace()` kullan.
- **VS Code named profile'larin kendi ayri `extensions.json` registry'si**
  var - `code --install-extension` sadece default profili gunceller.
  `sync-profile-extension.js` (Node, PowerShell'in JSON cmdlet'leri bu
  dosyalarda sessizce basarisiz oluyor) hepsini senkronize eder.
- **PowerShell `-replace` 3. bir count argumani almiyor** - `[regex]::
  Replace(...)` kullan.
- **rag-platform Qdrant collection isimlerine embed model dahil**
  (`code_chunks_bgem3`, `doc_chunks_bgem3`) - embed modeli degisirse
  (farkli vektor boyutu) ayni isimde kalinirsa `ensure_collections()`
  eskisini "zaten var" sayip sessizce boyut uyumsuzlugu/Qdrant 400'una yol
  acar (bir kere canli yakalandi).

## Su an uzerinde calisilan: referans-proje ozelligi (`feature/reference-project`)

Bir proje (`projects.based_on_project_id`, pure mantiksal DB linki) baska,
onceden RAG-indexlenmis bir projeyi **salt-okunur referans** olarak
kullanabiliyor - Cline yazarken o projenin kod konvansiyonlarina bakabiliyor
ama asla ona yazamiyor (yazma yetkisi ayri, `role_file_patterns`'tan gelir).

**Onemli bulgu (canli test ile dogrulandi)**: linke eklemek ya da
`TaskStart.ps1`'e "hatirlatma" metni koymak YETMIYOR - Cline kendiliginden
`search_codebase` MCP tool'unu cagirmiyor. Isleyen tek yontem: zaten
kurumsal-standart-dokumanlari icin var olan **garantili context enjeksiyonu**
(`UserPromptSubmit.ps1` -> `rag-platform/scripts/hook_query.py`, modelin
karar vermesine guvenmeden her promptta context'e otomatik ekleniyor) -
referans proje varsa artik kod chunk'lari da bu yola dahil ediliyor
(`identity.py`'deki `reference_workspace_path` alani araciligiyla).

**Ikinci bulgu**: Turkce sorgularla kod embedding'i (`all-minilm`) referans
projenin dogru dosyasini bulamiyordu. `bge-m3`'e (hem kod hem dokuman icin)
gecildi - `snowflake-arctic-embed2` ve `qwen3-embedding:0.6b`'ye karsi gercek
verilerle test edildi, bge-m3 en tutarli sonucu verdi.

**Yapilacaklar**:
1. `new-project-1`/`new-project-2` (ve indexlenmis diger projeler) panelden
   **"Analizle"** ile yeniden index'lenmeli - yeni collection'lar
   (`*_bgem3`) su an bos.
2. Referans-proje testini tekrar calistir: `new-project-1`'de kod
   yapistirmadan sade bir prompt ("backend'e bir X yaz") ver, sonucun
   `new-project-2`'nin konvansiyonlarina (fonksiyon stili, hata yonetimi)
   uyup uymadigina bak.
3. `backend/main.py`'de bir onceki canli testten kalma bozuk bir ekleme
   vardi (`from calculator import calculate` + kacis karakterli `\"\"\"`) -
   bu commit'e dahil edilmedi, calisma kopyasinda hala durabilir, kontrol et.
4. Branch pushlandi ama **main'e merge edilmedi** - merge sadece acikca
   istenirse yapilir.

## Calisma tarzi / standing kurallar

- **Sadece istendiginde commit et.** Feature branch pushlanirken **main'e
  merge etme** - merge ayrica acikca istenirse yapilir.
- **DB'de yikici/toplu silme (TRUNCATE vb.) islemini kendin çalıştırma** -
  komutu kullaniciya ver, o calistirsin.
- Manager panelindeki LLM-destekli otomasyonlar (proje siniflandirma,
  bozuk-path tespiti) hep ayni patern: sifir-yazma LLM plani -> kullaniciya
  goster/onaylat -> sadece onaylanan alt kumeyi uygula.
