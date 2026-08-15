# ai-code-platform

Kurumsal bir "governance" katmani: Cline'in (vendored fork, `cline/`) etrafina
RBAC dosya izinleri ve RAG destekli, projeler-arasi kod farkindaligi ekliyor.
Amac: bir gelistirici Cline ile kod yazarken hem yetkisi olmayan dosyalara
yazamasin, hem de (varsa) referans aldigi bir projenin kod konvansiyonlarina/
implementasyonuna uysun.

## Mimari

- **`backend/`** - FastAPI + Postgres (Docker). Kullanici/rol/proje/izin
  yonetimi, JWT auth, hook'lara ACL bilgisi servis eder (`/internal/*`).
  `main.py` tek dosya, buyuk (~1650 satir).
- **`frontend/`** - React/Vite, manager paneli (`ManagerDashboard.tsx` en
  buyuk dosya: proje/kullanici/rol yonetimi, dosya-erisim editoru, canvas
  view - projeler arasi referans baglantisini surukle-birak ile kurmak icin).
- **`rag-platform/`** - Qdrant + Ollama tabanli RAG. **Docker disinda, bare
  host sureci** olarak calisir (`api_server.py` :8100, kod degisiklikleri
  rebuild gerektirmez, ama `backend/` Docker image'ina gomulu - degisiklik
  icin rebuild+restart lazim). Detaylar icin `rag-platform/README.md`.
- **`cline/`** - vendored Cline fork. Ozel "Kurumsal Giris" webview'i
  (`apps/vscode/webview-ui/src/components/auth/LoginView.tsx` +
  `EnterpriseAuthContext.tsx`, backend'in `/auth/*` uclarina baglanir) ve
  coklu-pencere hook-discovery duzeltmesi (`9970d3c`) gercekten ozel kod.
  **`run_commands` tool'u ozel DEGIL** - stock Cline kodu (`b5ff491`den beri
  degismemis) - bu onemli, cunku `hook-scripts/PreToolUse.ps1` yalnizca dosya
  yazma tool'larini (`editor`, `apply_patch`, ...) kontrol ediyor, shell
  komutlari (`run_commands`) hicbir RBAC kontrolunden gecmiyor. Degisiklik
  sonrasi `apps/vscode/scripts/reinstall-local.ps1` ile rebuild+reinstall
  gerekir (version otomatik bump edilir, ayni versiyon sessizce no-op'lar).
- **`hook-scripts/`** - PowerShell hook'lari (`TaskStart`, `PreToolUse`,
  `PostToolUse`, `UserPromptSubmit`), her projeye `.clinerules/hooks/`
  altina `provisioning.py` tarafindan taze kopyalanir.

## Guvenlik modeli - gercek durum

Hook'lar (`PreToolUse`/`PostToolUse`) sadece **uyari** verebiliyor - Cline
4.0.12 tek bir tool cagrisini durduramiyor, sadece tum task'i iptal
edebiliyor. Gercek engelleme katmani OS-seviyesi NTFS ACL olmali
(`apply_acl.ps1`, `provision_user.ps1`) ama **gelistirme makinelerinde
kurulu degil** (tek hesap) - yani su an hicbir sey gercekten engellenmiyor,
sadece modele "buraya yazma" diye hatirlatiliyor.

Iki bilinen somut boslu:
1. `run_commands` (shell komutlari) hic RBAC kontrolunden gecmiyor (yukarida,
   Mimari/cline).
2. `rag-platform/api_server.py` (:8100) **hicbir authentication yapmiyor**,
   CORS'u da tamamen acik (`allow_origins=["*"]`) - normalde sadece backend
   cagiriyor ama bu portu goren herhangi bir sey manager yetkisiyle
   (rastgele path indeksleme, chunk okuma) davranabilir.

Gercek coklu-kullanicili kuruluma gecmeden once bu ikisi mutlaka ele
alinmali.

## Bilinen tuzaklar

- **Docker networking**: backend container'dan host'taki Qdrant/Ollama/
  rag-platform-api_server'a `host.docker.internal` ile eris, `localhost`
  degil (backend'in kendi icini gosterir).
- **Postgres portu 5433**, 5432 degil - gelistirme makinelerinde native
  Windows Postgres genelde zaten 5432'yi tutuyor.
- **Host/container path ikiligi**: `WORKSPACE_ROOT` (container-ici) vs
  `HOST_WORKSPACE_ROOT` (host-native, DB'ye yazilir, RAG bare-host sureci ve
  `vscode://file/` URI'leri bunu kullanir). `Path.resolve()` KULLANMA - yanlis
  OS'un path kurallarini uygular, `_host_join()`/`_container_path_from_
  workspace()` kullan.
- **`docker compose up -d` image'i otomatik rebuild ETMEZ.** Kod degisse
  bile eski image calismaya devam eder - `docker compose up -d --build
  <servis>` gerekir. Bir sirket PC'sinde backend image'i 5 gun eski kaldigi
  icin o hafta eklenen tum endpoint'ler (`based_on_project_id`, `/reindex`)
  sessizce yoktu.
- **`database/init.sql` sadece BOS bir Postgres volume'unda calisir.** Var
  olan bir veritabanina sonradan eklenen `ALTER TABLE` satirlari otomatik
  uygulanmaz - her ayri deployment'ta (her makine, ileride her sunucu) elle
  tekrar calistirilmali. Migration versiyonlamasi yok, bu tekrar tekrar
  yasanacak bir sinif hata (bkz. asagida "sirket PC notu").
- **`rag-platform/.venv`, `requirements.txt` ile senkron kalmayabilir.**
  `api_server.py`/`mcp_server/server.py` beklenmedik `ModuleNotFoundError`
  ile acilmiyorsa once `pip install -r requirements.txt` dene.
- **`rag-platform/.env` farkli makinelere kopyalanirken eski embedding
  config'i tasiyabilir.** Guncel varsayilan: `CODE_EMBED_MODEL`/
  `DOC_EMBED_MODEL=bge-m3`, `CODE_COLLECTION=code_chunks_bgem3`,
  `DOC_COLLECTION=doc_chunks_bgem3` - `.env.example` ile karsilastir.
  Koleksiyon ismine embed modeli dahil olmasinin sebebi: embed modeli
  degisirse (farkli vektor boyutu) ayni isimde kalinirsa
  `ensure_collections()` eskisini "zaten var" sayip sessizce boyut
  uyumsuzlugu/Qdrant 400'una yol acar - bu kontrol KODDA yok, sadece
  yorumlarda belgelenmis.
- **VS Code named profile'larin kendi ayri `extensions.json` registry'si**
  var - `code --install-extension` sadece default profili gunceller.
  `sync-profile-extension.js` (Node, PowerShell'in JSON cmdlet'leri bu
  dosyalarda sessizce basarisiz oluyor) hepsini senkronize eder.
- **PowerShell `-replace` 3. bir count argumani almiyor** - `[regex]::
  Replace(...)` kullan.

## Su an odak: referans-proje akisi

Kurumsal-standart-dokuman RAG demosu (`corporate-docs/`) kaldirildi - o
yalnizca test icindi. Platformun tek odagi artik **referans-proje** ozelligi:

1. Icinde gercek kod olan bir proje olusturulur/ice aktarilir, panelden
   **"Analizle"** ile RAG'e indekslenir.
2. Ikinci, bos bir proje olusturulur; Canvas gorunumunde kartlar arasi
   surukle-birak (ya da liste gorunumunde "+ Referans proje sec") ile birinci
   projeye **referans** olarak baglanir (`project_references` cok-a-cok join
   tablosu - bir proje birden fazla referans projeye baglanabilir; pure
   mantiksal DB linki - fiziksel olarak workspace/ altinda ayri kardes
   klasorler, ikinci proje birincilere ASLA yazamaz).
3. Ikinci proje VS Code'da acilir, Cline'a bir seyler yazdirilir - model
   referans projenin konvansiyonlarina/implementasyonuna bakip ona uygun kod
   uretmeli.

**Onemli bulgu (canli test ile dogrulandi)**: linke eklemek ya da
`TaskStart.ps1`'e "hatirlatma" metni koymak YETMIYOR - Cline kendiliginden
`search_codebase` MCP tool'unu cagirmiyor. Isleyen tek yontem: garantili
context enjeksiyonu (`UserPromptSubmit.ps1` -> `rag-platform/scripts/
hook_query.py`, modelin karar vermesine guvenmeden her promptta context'e
otomatik ekleniyor). `hook_query.py`, `identity.reference_workspace_path`
doluysa (yani proje bir referansa bagliysa) kod chunk'larini da bu yola
dahil ediyor - referansi olmayan sade bir projede guvenli-enjeksiyon YALNIZCA
proje-ici doc/text chunk'lari icerir, kod icermez (bilincli tasarim - kod
aramasi asil olarak referans-proje senaryosu icin var).

**Ikinci bulgu**: Turkce sorgularla kod embedding'i (eski `all-minilm`)
referans projenin dogru dosyasini bulamiyordu. `bge-m3`'e (hem kod hem
dokuman icin) gecildi - en tutarli sonucu bu verdi.

**Sirket PC notu (bugunun ozeti)**: Bu makinede RAG hicbir zaman calismiyordu
- tek bir sebep degil, ust uste 5 ayri kirikliktan olustu: (1) Docker Desktop
hic calismiyordu, (2) `backend/main.py`'de HEAD'de bir syntax hatasi vardi
(bozuk/yanlislikla commit'lenmis calculator-endpoint denemesi), (3) backend
Docker image'i 5 gun eskiydi - bu haftaki tum reindex/referans-proje
kodu yoktu, (4) `rag-platform/.venv`'de `fastapi` hic kurulu degildi, (5) bu
makinenin veritabani `based_on_project_id` migration'indan once kurulmustu -
`GET /projects` tamamen 500 donuyordu. Hepsi tek tek tespit edilip
duzeltildi; ucdan uca indeksleme + retrieval bizzat test edildi ve calisti.
Ders: bu proje henuz tek-makine varsayimiyla yazilmis, ikinci bir makineye
tasindiginda hicbir "calisir durumda" varsayimi yapma - Docker/venv/DB
sema/embed-config hepsi ayri ayri dogrulanmali.

## Canvas "dosya sistemi" prototipi (frontend-only)

Kullanicinin istegiyle Canvas'a eklendi - **tamamen tarayici-yerel, backend'e
hic kaydedilmiyor** (bilincli karar: once etkilesim modeli oturana kadar
prototip, sonra istenirse kalicilastirilir). Tum state tek bir localStorage
blob'unda (`cline_canvas_prototype`, `ManagerDashboard.tsx` icindeki
`CanvasPrototypeState`): dosyalar (`CanvasFile`), yorum kutulari
(`CanvasComment`), "membership" (hangi dugum hangi uzayda), "positions"
(uzay -> dugum -> konum) ve "links" (dosya/giris-cikis dugumlerini iceren,
salt gorsel baglantilar - gercek `project_references`'tan ayri).

- **Dugum-anahtari (node key) sistemi**: `p<id>` gercek proje, `f<id>`
  prototip dosya, `c<id>` yorum kutusu, `__entry__`/`__exit__` bir dosyanin
  icine girildiginde beliren sabit giris/cikis dugumleri. Surukleme/baglanti
  kodu hepsini ayni sekilde ele aliyor (`data-canvas-node-key` attribute'u).
- **Sonsuz ic-ice gecis**: her dosyanin kendi bagimsiz "uzayi" var
  (`positions[fileKeyOf(id)]`), dosya icine dosya konabiliyor.
- Sol-tik-surukle = marquee-secim (en az ~4px gercek hareket sarti var -
  aksi halde buyuk bir yorum kutusuna DUZ TIKLAMAK bile "sectim" sanilip
  sekme aciyordu, canli testte yakalandi). Orta-tik-surukle = pan. Tekerlek =
  zoom (imlecin altindaki nokta sabit kalacak sekilde).
- Gercek `project_references` baglantilari (proje-proje) hala backend'e
  yaziliyor/API'den siliniyor; dosya/giris-cikis iceren her sey (yerel
  "links") salt gorsel/prototip - hicbir RAG/backend etkisi yok.
- **Bilinen sinirlamalar / eklenebilecekler** (kullanicinin "full analiz"
  talebiyle cikarildi, henuz yapilmadi):
  - Gercek referanslar farkli dosyalardaki projeler arasindaysa hicbir
    kartta bu iliskiye dair gorsel ipucu yok (Giris/Cikis'taki "disaridan
    referans" rozetine benzer bir sey proje-proje icin yok).
  - Yorum kutusu silme onay istemiyor (dosya siliniyor); bilincli tercih
    (gercek veri degil) ama tutarlilik icin eklenebilir.
  - "Tum baglantilari kaldir" rozeti bir projenin sadece GIDEN referanslarini
    sayiyor, baska bir projenin BUNA verdigi referansi degil.
  - Secili birden fazla karti birlikte surukleyip tasima yok (secim su an
    sadece Dosya/Yorum olusturma icin kullaniliyor).
  - Klavye kisayollari yok (Delete ile sil, ok tuslariyla nudge).
  - Zoom yuzdesi gostergesi yok.

## Calisma tarzi / standing kurallar

- **Sadece istendiginde commit et.** Feature branch pushlanirken **main'e
  merge etme** - merge ayrica acikca istenirse yapilir.
- **DB'de yikici/toplu silme (TRUNCATE vb.) islemini kendin çalıştırma** -
  komutu kullaniciya ver, o calistirsin. Sema migration'lari (ADD COLUMN gibi
  ek/geri-alinabilir olanlar) da varsayilan olarak kullaniciya verilir, izin
  verilmeden calistirilmaz.
- Manager panelindeki LLM-destekli otomasyonlar (proje siniflandirma,
  bozuk-path tespiti) hep ayni patern: sifir-yazma LLM plani -> kullaniciya
  goster/onaylat -> sadece onaylanan alt kumeyi uygula.
