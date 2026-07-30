# Faz 1 — Temeller: Uygulama Planı

## Context

Faz 0 doğrulaması tamamlandı (bkz. `spike/FAZ0-SONUCLAR.md`): model güvenilirliği sorunlu çıktı ama hook ve MCP altyapısının **kendisi** sağlam, sadece bağlanacağı gerçek backend/DB/repo yapısı henüz yok. `UYGULAMA-PLANI.md`'nin Faz 2'si (zorlama katmanı) doğrudan Faz 1'in ürettiği şeylere (backend endpoint'leri, DB tabloları, birleşik repo yapısı) bağımlı — bu yüzden şimdi Faz 1'e geçiyoruz.

Bu, Faz 0'dan farklı bir risk kategorisinde: orada ayrı, atılabilir bir `spike/` klasöründeydik; burada **gerçek** `ai-code-platform` ve `rag_experiment` (rag-platform) repolarını değiştiriyoruz — dosya taşıma, git geçmişi yeniden yazma, DB şema migration'ı dahil. İki keşif ajanı ve bir plan ajanıyla mevcut kod/şema/git durumu satır satır doğrulandı; plan bu doğrulanmış gerçekliğe dayanıyor, `UYGULAMA-PLANI.md`'nin taslak metnine değil (birkaç yerde ikisi ayrışıyor, aşağıda not edildi).

**Kullanıcı kararları (bu planın önkoşulu):**
- `rag-platform` → `ai-code-platform`'a **taşınacak/birleştirilecek** (submodule değil)
- `users.json`'daki gerçek e-postalar → git **geçmişinden de** temizlenecek (`git filter-repo`)

**Hedef:** Faz sonunda "doğru kullanıcı, doğru projenin verisini görüyor" — membership filtresi, dosya izin kuralları, RAG kimlik/proje izolasyonu ve merkezi audit çalışır durumda olacak.

---

## Sıralama ve neden

```
A. PII temizliği (git geçmişi)  →  B. Repo ayrıştırma  →  C. docker-compose birleştirme
   →  D. DB migration  →  E. Backend değişiklikleri  ⟷  F. RAG/kimlik değişiklikleri  →  G. MCP config dokümantasyonu
```

**A önce gelmeli:** `git filter-repo` her commit hash'ini değiştirir. B'den sonra çalıştırılırsa taşıma commit'leri de yeniden yazılır (zararsız ama gereksiz) ve `cline/` → submodule dönüşümü gibi ileride yapılacak bir `git subtree split` varsa onu geçersiz kılıp tekrarlatır. Ayrıca `users.json` şu an tek bir yolda (`cline/apps/backend/users.json`) var — B'den sonra ikinci bir yolda (`backend/users.json`) da görünür hale gelir, temizlik hedefi karmaşıklaşır.

**E ve F birbirine bağımlı değil**, ikisi de sadece D'ye bağımlı — E önce (curl ile hızlı doğrulanır), sonra F (venv/Ollama/Qdrant zinciri kurulumu gerektirir).

**Faz 1 kapsamı dışı bırakılan:** `GET /projects/{id}/launch` — doğrulanan `UYGULAMA-PLANI.md` metninde bile `(Faz 3)` diye işaretli, şu an hiçbir tüketicisi yok, ve şu an commit edilmemiş duran VS Code açma prototipiyle (`frontend/src/lib/vscode.ts`) kavramsal olarak çakışabilir. **Faz 1, `frontend/` klasörüne hiç dokunmuyor** — planın hiçbir adımı orada değişiklik gerektirmiyor.

---

## Stage A — PII temizliği (`users.json`)

Gerçek e-postalar (kullanıcının kendi kişisel maili dahil) hem şu anki dosyada hem git geçmişinde duruyor.

1. **Güvenlik yedeği (repo dışı):** `git bundle create ../ai-code-platform-pre-purge.bundle --all`
2. `git-filter-repo` kur (bu makinede kurulu değil, doğrulandı): `pip install git-filter-repo`
3. Dosyayı düzelt: gerçek e-postaları `user01@example.com`…`userNN@example.com` gibi placeholder'larla değiştir, gerçek listeyi git dışında (parola yöneticisi / yerel dosya) sakla. Commit et.
4. Değiştirilecek adresleri **elle yazmadan**, git geçmişinden programatik çıkar (script: geçmişteki tüm `users.json` diff'lerinden regex ile e-posta topla → `expressions.txt` üret).
5. **Fresh clone üzerinde** çalıştır (filter-repo'nun kendi önerdiği, "gerçekten temiz klon mu" güvenlik kontrolünü `--force` ile atlamaya gerek bırakmayan yöntem):
   ```
   git clone ai-code-platform ai-code-platform-purge
   cd ai-code-platform-purge
   git filter-repo --replace-text ../expressions.txt
   ```
6. Doğrula: `git log -p --all -- cline/apps/backend/users.json` çıktısında `@example.com` dışında hiçbir adres kalmamalı.
7. Gerçek remote'a force-push (repo private, tek geliştirici — döngüsel klon/collaborator riski yok).
8. Orijinal çalışma dizinini yeni geçmişle senkronize et: `git fetch && git reset --hard origin/main` (yalnızca adım 6 doğrulandıktan sonra).

**Not:** `ai-code-platform` ve `rag` (github.com/enwsbayar) repoları doğrulandı — kimliksiz erişimde 404 dönüyor, yani **private**. Bu, temizliğin aciliyetini azaltır (herkese açık crawler riski yok) ama GitHub'ın kendi önbellekleri veya unutulmuş bir yerel klon garantiyi bozabilir — mutlak bir garanti değil, sadece doğru şeyi yapmak.

---

## Stage B — Repo ayrıştırma

```bash
git mv cline/apps/backend backend
git mv cline/database database
git mv cline/docker-compose.yml docker-compose.yml
git commit -m "Move backend, database, and compose file out of vendored cline/"
```

**`rag-platform` taşıması — kopyala, `git mv` değil.** Sebep: `rag_experiment/rag_platform_adapter.py` ve `rag-platform/scripts/query_test.py`, `rag-platform/`'un **aynı yerde fiziksel olarak var olduğunu** varsayan `sys.path` hack'leri içeriyor (deney harness'i için). Bir "taşıma" bunu anında kırar. Doğru işlem: `rag_experiment/rag-platform/`'u **kopyala**, kaynağa hiç dokunma:

```bash
SRC_SHA=$(git -C /c/Users/BAYO/Desktop/rag_experiment rev-parse HEAD)
mkdir rag-platform
git -C /c/Users/BAYO/Desktop/rag_experiment ls-files rag-platform | while read -r f; do
  mkdir -p "$(dirname "rag-platform/${f#rag-platform/}")"
  cp "/c/Users/BAYO/Desktop/rag_experiment/$f" "rag-platform/${f#rag-platform/}"
done
git add rag-platform
git commit -m "Import rag-platform from rag_experiment@${SRC_SHA} (retrieval/ingestion/MCP layer)"
```

Git geçmişi taşınmıyor (bilinçli tercih — `ai-code-platform` zaten `cline/` için aynı "tek vendor-import commit'i, geçmiş yok" desenini kullanıyor; rag-platform'un kendi geçmişi zaten `rag_experiment` reposunda sonsuza dek yaşamaya devam ediyor, sadece yeni konumda fiziksel olarak yok). Commit mesajındaki kaynak SHA, meraklısı için izlenebilirlik sağlıyor.

`cline/` → submodule dönüşümü **Faz 1 kapsamı dışı**: kurumsal fork hedefi henüz yok (`gh` kurulu değil, mevcut `origin` kişisel hesaba işaret ediyor), ve 1.2–1.6'nın hiçbiri `cline/`'ın submodule olmasına bağımlı değil. Hazır olunduğunda `git subtree split --prefix=cline` ile yapılabilir (o zamana kadar `cline/` backend/database'den zaten temizlenmiş olacak).

Sonra top-level `.gitignore` (aşağıda) ve:
```bash
git rm -r --cached backend/__pycache__
git commit -m "Untrack compiled .pyc files"
```

---

## Stage C — docker-compose birleştirme

`cline/docker-compose.yml`'deki postgres+backend+adminer servislerine Qdrant eklenir:

- `build: ./apps/backend` → `./backend`, `env_file: ./apps/backend/.env` → `./backend/.env` (compose dosyası köke taşındığı için)
- `database/init.sql` yolu **değişmiyor** — dosya ve compose birlikte köke taşındığı için göreli yol geçerli kalıyor
- Qdrant servisi eklenir (`qdrant/qdrant:v1.9.4`, port 6333/6334, volume `./rag-platform/qdrant_storage`)
- `rag_experiment/rag-platform/docker-compose.yml`'e **dokunulmuz** — harness onu hâlâ kullanıyor
- **Doğrulanmış düzeltme:** `UYGULAMA-PLANI.md`'nin "backend'e Qdrant/Ollama host'ları env olarak geçirilecek" notu gerçek kodla uyuşmuyor — `QDRANT_HOST`/`OLLAMA_EMBED_HOST` `rag-platform/config.py`'de yaşıyor, backend hiçbir Qdrant/Ollama çağrısı yapmıyor. **Faz 1'de `backend/.env`'e yeni anahtar eklenmiyor.**

---

## Stage D — DB şema migration'ı

`database/init.sql`'e eklenecek (mevcut şema doğrulandı, sütun adları/tipleri birebir eşleşiyor):

```sql
ALTER TABLE users ADD COLUMN os_username VARCHAR(64) UNIQUE;
ALTER TABLE projects ADD COLUMN workspace_path VARCHAR(512);
ALTER TABLE projects ADD CONSTRAINT projects_name_unique UNIQUE (name);  -- YENİ: plan dokümanında yok

CREATE TABLE project_members (
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  assigned_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE ai_audit_log (
  id BIGSERIAL PRIMARY KEY, ts TIMESTAMP NOT NULL DEFAULT NOW(),
  user_id INTEGER REFERENCES users(id), project_id INTEGER REFERENCES projects(id),
  event_type VARCHAR(32) NOT NULL, tool_name VARCHAR(64), file_path VARCHAR(512),
  query_text TEXT, result VARCHAR(16), detail JSONB, latency_ms REAL
);
CREATE INDEX idx_audit_user_ts ON ai_audit_log (user_id, ts DESC);
CREATE INDEX idx_audit_project_ts ON ai_audit_log (project_id, ts DESC);
```

**Neden `projects_name_unique` eklendi:** `RAG_PROJECT` env değişkeni projeyi **isme göre** çözüyor (1.6: `"RAG_PROJECT": "ERP"`) — isim benzersiz değilse bu çözümleme belirsizleşir. Eklemeden önce `SELECT name, COUNT(*) FROM projects GROUP BY name HAVING COUNT(*) > 1` ile çakışma olmadığı kontrol edilmeli.

**Önemli operasyonel not:** Postgres, `docker-entrypoint-initdb.d/*.sql`'i yalnızca **boş** bir data volume'da çalıştırır. Bu makinede zaten dolu bir `postgres_data` volume'ü var (mevcut "ERP Projesi" test verisi). `init.sql`'i düzenleyip `docker compose up` yeniden çalıştırmak migration'ı **uygulamaz**. Bu, yerel/atılabilir dev verisi olduğu için (git geçmişi temizliğinde uygulanan aynı mantıkla): `docker compose down -v && docker compose up -d` ile temiz uygula, `sync_users.py`'ı tekrar çalıştır, test projesini API üzerinden yeniden oluştur. (Gerçek prod dağıtımında bu tek-dosya yaklaşımı yerine numaralı migration dosyaları + `psql -f` gerekir — şimdilik gerekli değil.)

---

## Stage E — Backend değişiklikleri

**`backend/main.py` — `list_projects`:** manager'lar için filtresiz kalır (mevcut davranış), diğer roller için `project_members` join'i eklenir:

```python
cursor.execute("SELECT name FROM roles WHERE id = %s", (user["role_id"],))
is_manager = cursor.fetchone()["name"] == "manager"
# is_manager ise mevcut sorgu aynen kalır; değilse JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = %s eklenir
```

**`create_project`:** `workspace_path`'i **mutlak, resolve edilmiş** yol olarak hesapla (`str(Path(WORKSPACE_ROOT, request.name).resolve())`) — bu, `ingestion/pipeline.py`'de aynı şekilde hesaplanan `index_root` ile birebir eşleşmesi gereken bir string, aksi halde RAG filtresi sessizce boş sonuç döner. `role_file_patterns`'i rol adına göre (ID'yi hardcode etmeden) 5 satırla doldur: frontend→FRONTEND(rw)/BACKEND(r), backend→BACKEND(rw)/FRONTEND(r), manager→*(rw).

**Bulunan gerçek boşluk (plan dokümanında hiçbir fazda çözülmemiş):** `project_members`'ı dolduran hiçbir mekanizma yok — membership filtresi açılınca hiçbir developer hiçbir projede görünmez hale gelir. **Öneri:** mevcut endpoint deseniyle birebir uyumlu, küçük bir `POST /projects/{id}/members` (manager-only, body `{user_id}`) eklensin. Doğrulama için en az bir satır bu şekilde (ya da elle SQL ile) seed edilmeli.

**Yeni endpoint'ler** (`GET /projects/{id}/launch` **hariç** — Faz 3'e ait):
- `GET /audit` (manager) → `ai_audit_log`'dan filtreli liste
- `POST /internal/permissions/check` → `role_file_patterns` (varsayılan kural, en-uzun-eşleşen-prefix) + `permission_requests` (onaylı, `expires_at > NOW()` override) sırasıyla kontrol edilir, deny-by-default
- `POST /internal/audit` → `ai_audit_log`'a insert

**Auth notu:** `/internal/*`'ın gerçek çağrıcısı (Faz 2 hook'u) henüz yok — şimdilik mevcut JWT (`get_current_user`) ile korunuyor; hook'un çağrı biçimi (servis token'ı mı, kullanıcı JWT'si mi) Faz 2'de netleşince değişebilir, şimdiden üzerine tasarlamıyoruz.

**`sync_users.py` / `users.json`:** her kayda `os_username` alanı eklenir. Gerçek OS hesap provisioning'i (Faz 2) henüz yok, çoğu satır `null` kalır — doğrulama için tek bir test kullanıcısının `os_username`'ını kendi Windows kullanıcı adına elle ayarla.

---

## Stage F — RAG kimlik + retrieval filtreleme

**Yeni: `rag-platform/identity.py`**

```python
def _resolve_os_username() -> str:
    if sys.platform != "win32":
        return pwd.getpwuid(os.getuid()).pw_name   # gerçek güvenlik sınırı (Linux prod)
    return getpass.getuser()                        # Windows dev fallback — GÜVENLİK SINIRI DEĞİL

def get_identity() -> Identity:
    # os_username → users+roles JOIN → user_id, role_id, role_name
    # RAG_PROJECT (env) → projects.name → project_id, workspace_path
    # role_name != "manager" ise project_members'ta satır var mı kontrol et (yoksa IdentityError)
    # index_roots = [workspace_path] + ([CORPORATE_DOCS_ROOT] varsa)
```

Kritik noktalar:
- `pwd.getpwuid(os.getuid())` gerçek güvenlik sınırıdır (spoof etmek zaten o kullanıcı olarak shell erişimi gerektirir); Windows'taki `getpass.getuser()` env-var tabanlı ve gerçekten spoof edilebilir — kod içinde bunun bir güvenlik sınırı **olmadığı** açıkça yorumlanmalı. **Bu makinede Linux/`pwd` dalı hiç test edilemiyor** (WSL'de yalnızca `docker-desktop` dağıtımı kayıtlı, genel amaçlı Linux userspace yok) — gerçek doğrulama bir Linux sunucusuna bırakılmalı.
- `get_identity()` her tool çağrısında değil, **MCP server başlangıcında bir kez** çağrılmalı (`RAG_PROJECT` ve OS kullanıcısı süreç boyunca değişmiyor); hata varsa Cline'a anlaşılır bir init hatası olarak yansır.
- `rag-platform/.env`'deki `DATABASE_URL`, Docker-içi `postgres` host adını değil **`localhost:5432`**'yi kullanmalı — MCP server, backend konteynerinin dışında, çıplak bir host süreci olarak çalışıyor (1.6'nın kendi örneği de böyle: `command: .venv/bin/python`).

**`retrieval/retriever.py`:** `index_roots` zorunlu parametre olur (varsayılan yok — filtresiz çağrı devre dışı):
```python
def retrieve(query, index_roots, top_k=TOP_K, source_types=None, include_code=None, include_docs=True):
    if not index_roots:
        raise ValueError("index_roots is required")
```
Bu imza kırılımı `mcp_server/server.py` ve `rag-platform/scripts/query_test.py`'ye yansıtılır (her ikisi de `get_identity()` çağırır). `rag_experiment/rag_platform_adapter.py` **etkilenmez** — kendi dokunulmamış kopyasını kullanıyor (Stage B'deki "kopyala, taşıma" kararının somut faydası).

**`audit/logger.py`:** SQLite → Postgres, `ai_audit_log`'a doğrudan `psycopg2` ile yazar (backend'in `/internal/audit` HTTP endpoint'i üzerinden **değil** — o, DB kimlik bilgisi olmayan gelecekteki Faz 2 TypeScript hook'u için ayrı bir yol).

**Qdrant payload index — retrofit olarak, sadece create-time değil:** `code_chunks`/`doc_chunks` şu an zaten var ve dolu (doğrulandı, canlı Qdrant'ta) — index oluşturmayı "koleksiyon yoksa" koşuluna bağlamak bunları sessizce atlar. Koşulsuz uygulanmalı:
```python
def ensure_collections():
    for collection in (CODE_COLLECTION, DOC_COLLECTION):
        # yoksa oluştur
        client.create_payload_index(collection, "index_root", field_schema=PayloadSchemaType.KEYWORD)
        client.create_payload_index(collection, "source_type", field_schema=PayloadSchemaType.KEYWORD)
```
Not: mevcut indexlenmiş içerik eski/ad-hoc `index_root` değerleriyle yazılmış — yeni `workspace_path` değerleriyle eşleşmeyecek, filtre altında sessizce boş sonuç dönecek. Atılabilir dev verisi olarak kabul edilip küçük bir test projesi yeniden indexlenerek doğrulanmalı.

**`config.py`/`.env.example`:** `RAG_PROJECT` (zorunlu, varsayılan yok), `CORPORATE_DOCS_ROOT`, `DATABASE_URL` eklenir; `psycopg2-binary==2.9.9` (backend'le aynı pin) `requirements.txt`'e eklenir — şu an RAG tarafında hiç Postgres bağlantısı yok. Yan not: `.env.example`'da `config.py`'nin hiç okumadığı ölü bir `OLLAMA_HOST` anahtarı var (`OLLAMA_EMBED_HOST` olmalı) — düzeltilir.

`generation/ollama_generator.py` **silinmez** (plan dokümanıyla aynı karar) — `rag-platform/scripts/query_test.py` hâlâ kullanıyor, ve `.env`'den `LLM_MODEL`/`OLLAMA_LLM_HOST` kaldırılması `config.py`'deki hardcoded fallback'ler sayesinde hiçbir şeyi kırmıyor.

---

## Stage G — Cline MCP config (dokümantasyon)

Bu, her geliştiricinin kendi yerel dosyası (`~/.cline/mcp.json`) — repoya commit edilmez. `rag-platform/README.md`'nin mevcut kurulum bölümüne örnek JSON blok olarak eklenir (1.6'daki örnekle aynı, `command`/`args` mutlak yol).

---

## Yeni top-level `.gitignore`

```gitignore
__pycache__/
*.pyc
.venv/
venv/
.env
node_modules/
/workspace/
rag-platform/qdrant_storage/
rag-platform/audit/audit.db
.clinerules/00-stack.md
.DS_Store
Thumbs.db
```

(4 kaçan `.pyc` dosyasının kök nedeni: `cline/.gitignore`'da `__pycache__`/`*.pyc` deseni hiç yok — upstream Cline Python içermediği için hiç gerekmemiş. Kendi Python backend'imiz hiçbir seviyede kapsanmamıştı.)

---

## Dokunulmayacaklar (guardrail)

**`frontend/` klasörüne Faz 1'de hiç girilmiyor** — plan dokümanının kendi dosya-değişiklik tablosunda `api.ts`/`App.tsx`/`AuthContext.tsx`/`ProjectSelectPage.tsx` hepsi Faz 3'e ait. Şu an commit edilmemiş duran VS Code açma prototipi (`frontend/src/lib/vscode.ts`, `.env.example`, `DeveloperDashboard.tsx`/`ManagerDashboard.tsx`/`.gitignore` değişiklikleri, `cline/apps/vscode/.../Navbar.tsx`) bu planın hiçbir adımıyla çakışmıyor, olduğu gibi bırakılıyor. `list_projects`'in dönen veri şekli değişmediği için (aynı sütunlar, sadece farklı `WHERE`) frontend zaten kırılmıyor.

---

## Doğrulama planı

Ortam doğrulandı: Git 2.51.0, Python 3.13.7, Docker 29.6.2 + Compose v5.3.1, WSL2 `docker-desktop` çalışıyor. **Kurulu değil:** `gh`, `psql`, `git-filter-repo` (Stage A'dan önce kurulmalı). Native Postgres kurulumu yok — tamamen docker-compose üzerinden (`postgres:16`); DB incelemesi için `docker compose exec postgres psql -U cline_user -d cline_db` ya da Adminer (`localhost:8080`) kullanılacak. Docker daemon bağlantı hatası verirse: `wsl -d docker-desktop`.

1. **Compose:** `docker compose up -d` → `docker compose ps` (postgres/backend/adminer/qdrant hepsi ayakta) → `curl localhost:8000/health` → `curl localhost:6333/collections`
2. **Migration:** `docker compose down -v && docker compose up -d` → `\d users` / `\d projects` / `\dt` ile yeni sütun/tabloları doğrula → `sync_users.py` tekrar çalıştır
3. **Membership filtresi:** manager olarak proje oluştur, 5 `role_file_patterns` satırı ve resolve edilmiş `workspace_path` doğrula. Üye olmayan developer için `GET /projects` → `[]`; bir `project_members` satırı eklenince aynı çağrı projeyi içerir. Manager için hep filtresiz.
4. **İzin/audit:** `/internal/permissions/check`'i frontend geliştiricisi için `BACKEND/main.py`'ye karşı (deny beklenir) ve `FRONTEND/App.tsx`'e karşı (allow beklenir) çağır; bir `permission_requests` onayla ve override'ın çalıştığını doğrula; `/internal/audit` ve `GET /audit`'i doğrula.
5. **RAG kimlik:** bir test kullanıcısının `os_username`'ını kendi Windows kullanıcı adına ayarla, `rag-platform/.env`'i doldur (`DATABASE_URL`, `RAG_PROJECT`), `python -c "from identity import get_identity; print(get_identity())"` çalıştır. Negatif testler: eşlenmemiş `os_username`, üye olunmayan `RAG_PROJECT` — ikisi de `IdentityError` vermeli. (Linux/`pwd` dalı bu makinede test edilemiyor — bilinen sınırlama.)
6. **Uçtan uca retrieval izolasyonu:** küçük bir test klasörünü gerçek `workspace_path` değeriyle yeniden indexle, `index_roots` ile sorgula, alakalı sonuç al; `RAG_PROJECT`'i farklı/boş içerikli başka bir projeye çevir, aynı sorgu boş/alakasız dönmeli (filtrenin gerçekten etkili olduğunun kanıtı); `ai_audit_log`'a doğru `user_id`/`project_id` ile satır düştüğünü doğrula.
7. **MCP uçtan uca:** yerel Cline'ı `mcp_server/server.py`'ye bağla, yalnızca test projesinin içeriğinden cevaplanabilecek bir soru sor, tool'un kendiliğinden çağrıldığını + doğru kapsamlı sonuç + audit satırı doğrula.

---

## Kritik dosyalar

- `ai-code-platform/backend/main.py` (taşımadan sonra) — `list_projects`, `create_project`, yeni endpoint'ler
- `ai-code-platform/database/init.sql` — migration
- `ai-code-platform/docker-compose.yml` (birleşik) — Qdrant servisi
- `ai-code-platform/rag-platform/retrieval/retriever.py` — zorunlu `index_roots`
- `ai-code-platform/rag-platform/identity.py` — yeni, kimlik çözümleme
- `ai-code-platform/rag-platform/mcp_server/server.py` — `get_identity()` entegrasyonu
- `ai-code-platform/rag-platform/audit/logger.py` — SQLite → Postgres
- `ai-code-platform/rag-platform/vectorstore/qdrant_store.py` — payload index retrofit
- `ai-code-platform/backend/users.json` — PII temizliği (Stage A)
