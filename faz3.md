# Faz 3 — Akış ve Operasyon: Uygulama Planı

## Context

Kullanıcı kararı: Faz 3, **sunucu + Remote-SSH** modeline göre tasarlanacak (`workspace/<proje>`
tek bir sunucuda, kullanıcılar VS Code Remote-SSH ile bağlanıyor) — taslağın/Faz 0.4'ün kendi
varsaydığı model, ve Faz 1/2'nin `workspace_path` tasarımıyla (sunucu tarafında hesaplanan mutlak
yol, RAG `index_root`'uyla eşleşmesi gereken) tutarlı.

**Bu, halihazırda commit edilmiş bir prototiple doğrudan çelişiyor.** `frontend/src/lib/vscode.ts`
(zaten `DeveloperDashboard.tsx`/`ManagerDashboard.tsx`'e bağlı, backend'e hiç sormadan) tamamen
farklı bir modelle yazılmış: her geliştiricinin kendi `frontend/.env`'indeki `VITE_WORKSPACE_PATH`
ile kendi yerel makinesindeki bir klasörü `vscode://file/` URI'siyle açıyor. Bu plan, kullanıcının
seçtiği sunucu modeline göre bu prototipi **kaldırıp yeniden yazıyor**.

**Faz 0.4 hiç test edilmedi** ("VS Code Remote SSH" — `FAZ0-SONUCLAR.md`'de "İnsan adımı,
yapılmadı"). Bu plan bunun üzerine kuruluyor; doğrulama planının ilk adımı bilerek bunu test ediyor
— başarısız olursa taslağın kendi riskler tablosundaki "code-server (tarayıcıda VS Code)
alternatifi" gündeme gelir.

---

## KRİTİK bulgu: `workspace_path`'in üç bağlamda tutarsız fiziksel karşılığı

Faz 1'de fark edilmemiş, Faz 3'ün "launch" akışıyla ilk kez yüzeye çıkan bir sorun:

1. **Backend** (`docker-compose.yml`'de çalışırken): `WORKSPACE_ROOT: /workspace` (container-içi,
   `docker-compose.yml:34`). `create_project` bunu kullanıp DB'ye `/workspace/<proje>` gibi bir
   **container-mutlak** yol yazıyor (`backend/main.py:310`).
2. **RAG** (`rag-platform`, Faz 1'de bilinçli olarak bare-host süreci olarak tasarlandı — Docker
   dışında çalışıyor): `workspace_path`'i DB'den olduğu gibi okuyup `index_root` olarak kullanıyor.
   `docker-compose.yml`'in `./workspace:/workspace` volume mount'u sayesinde bu **fiziksel olarak
   aynı dizin** ama **string olarak farklı** — host'ta gerçek yol `<repo>/workspace/<proje>`,
   container'da `/workspace/<proje>`. RAG bare-host sürecinin `/workspace/<proje>` diye bir dizini
   yoktur (host'ta böyle bir mutlak yol genelde mevcut değildir).
3. **VS Code Remote-SSH**: SSH ile bağlanacağı sunucudaki **gerçek host yolunu** bilmesi gerekiyor
   — `/workspace/<proje>` değil.

Yani şu an DB'ye yazılan `workspace_path`, RAG'in gerçekte taradığı host yoluyla **ve** Remote-SSH
URI'sinin ihtiyaç duyduğu host yoluyla eşleşmiyor. Bu, canlı bir `docker compose up` + RAG indexleme
zinciri hiç uçtan uca çalıştırılmadığı için Faz 1'de yakalanamadı (Faz 1'in kendi doğrulama planı da
henüz çalıştırılmadı — bkz. önceki oturum).

### Çözüm: `HOST_WORKSPACE_ROOT` ayrımı (Stage 3.0, önkoşul)

Backend'e **yeni bir env değişkeni**: `HOST_WORKSPACE_ROOT` — host'taki gerçek mutlak yol (örn.
`/srv/ai-code-platform/workspace` ya da bu makinede `C:\Users\ASUS\Desktop\ai-code-platform\workspace`).
Mevcut `WORKSPACE_ROOT` (container-içi, `/workspace`) **kalır** — backend kendi container'ı içinde
`os.makedirs()` çağırırken hâlâ ona ihtiyaç duyuyor. Ayrım şu:

```python
# backend/main.py — create_project icinde
container_path = Path(WORKSPACE_ROOT, request.name).resolve()      # mkdir icin (container-ici)
workspace_path = str(Path(HOST_WORKSPACE_ROOT, request.name).resolve())  # DB'ye yazilan (host-native)
os.makedirs(os.path.join(container_path, "FRONTEND"), exist_ok=True)
os.makedirs(os.path.join(container_path, "BACKEND"), exist_ok=True)
```

Bu sayede DB'deki `workspace_path` her zaman **host-native** bir yol olur: RAG bare-host süreci
(Faz 1) bunu doğrudan kullanabilir, Faz 2'nin `provisioning.py`'si (host'ta CLI'dan çağrılabilir
olacak şekilde tasarlandı) bunu doğrudan kullanabilir, ve Remote-SSH URI'si de bunu doğrudan
kullanabilir — üç taraf da artık aynı string üzerinde anlaşıyor.

**Doğrulama gerekiyor:** `docker-compose.yml`'e `HOST_WORKSPACE_ROOT` env'i eklenmeli (backend
container'ına geçirilecek, kendisi kullanmayacak ama DB'ye yazacağı değer bu). Compose dosyasında
zaten sabit kodlu `/workspace` yerine, `.env`'den okunan bir host yolu enjekte edilmeli.

---

## 3.1 Proje açma (launch) akışı

### Backend: `GET /projects/{id}/launch`

Taslağın kendi metninde bile `(Faz 3)` diye işaretliydi, Faz 1'in guardrail'i onu bilinçli olarak
dışarıda bırakmıştı — şimdi sırası geldi.

```python
@app.get("/projects/{project_id}/launch")
def launch_project(project_id: int, user: dict = Depends(get_current_user)):
    # 1. Uyelik kontrolu: manager veya project_members'ta satiri olan kullanici (list_projects'teki ayni desen)
    # 2. project.workspace_path (host-native), project.name cek
    # 3. provisioning.provision_workspace(project_id, int(user["sub"])) cagir
    #    -> .clinerules/hooks/* + .clinerules/*.md workspace_path'e yazilir (Faz 2, zaten var)
    # 4. os_username'i user["sub"] uzerinden coz (users.os_username)
    # 5. SSH_HOST (yeni env) ile Remote-SSH URI'sini kur
    ssh_target = f"{os_username}@{SSH_HOST}"
    vscode_uri = f"vscode://vscode-remote/ssh-remote+{ssh_target}{workspace_path}"
    return {"vscode_uri": vscode_uri, "ssh_host": SSH_HOST, "remote_path": workspace_path}
```

`os_username` boşsa (Faz 2'nin OS hesap provizyonu henüz o kullanıcı için çalışmadıysa) `404`/açık
bir hata dönmeli — "SSH erişiminiz henüz kurulmadı, yöneticinize bildirin" gibi.

### Frontend: `vscode.ts` yeniden yazımı

Mevcut `openProjectInVSCode(projectName)` (senkron, `VITE_WORKSPACE_PATH` okuyan, doğrudan
`window.location.href` atayan) kaldırılır. Yerine:

```typescript
// api.ts'e eklenir
launchProject: (projectId: number, token: string) =>
    request<{ vscode_uri: string }>(`/projects/${projectId}/launch`, {}, token),

// vscode.ts
export async function openProjectInVSCode(projectId: number, token: string) {
    const { vscode_uri } = await api.launchProject(projectId, token)
    window.location.href = vscode_uri
}
```

`DeveloperDashboard.tsx:263` ve `ManagerDashboard.tsx:346`'daki `onClick={() =>
openProjectInVSCode(p.name)}` çağrıları `onClick={() => openProjectInVSCode(p.id, user.token)}`
olarak güncellenir (proje adı yerine id + token gerekiyor artık). `frontend/.env.example`'daki
`VITE_WORKSPACE_PATH` satırı kaldırılır — artık backend'in bileceği bir şey.

### `API_BASE` düzeltmesi (taslağın 3.1'i, hâlâ geçerli/yapılmamış)

`frontend/src/lib/api.ts:1` — `const API_BASE = "http://localhost:8000"` hâlâ hardcoded (taslak
bunu doğru tespit etmişti, Faz 1/2 boyunca değişmedi). `import.meta.env.VITE_API_BASE ??
"http://localhost:8000"` yapılır; `frontend/.env.example`'a `VITE_API_BASE=http://localhost:8000`
eklenir.

### `ProjectSelectPage.tsx` — taslakta var, gerçekte gerek yok

Taslak, giriş sonrası araya bir proje seçim ekranı girmesini öneriyor (`ProjectSelectPage.tsx`,
`AuthContext.tsx`'e seçili proje state'i). Gerçek kodda bu zaten **var** — `DeveloperDashboard.tsx`
ve `ManagerDashboard.tsx` kullanıcının projelerini (Faz 1'in membership filtresiyle zaten
kısıtlanmış) listeliyor ve her satırda "VS Code'da Aç" butonu bulunduruyor. Ayrı bir sayfa/route
eklemek gereksiz bir soyutlama olur — bu madde **iptal**.

---

## 3.2 İndeksleme tetikleyicileri

Taslağın 3.2'si doğru yönde, hiçbir tetikleyici şu an mevcut değil (`index_codebase.py` yalnızca
CLI'dan elle çalıştırılıyor — doğrulandı).

- **Asıl: `workspace/<proje>/.git/hooks/post-commit`.** Provizyon script'i (`provisioning.py`)
  genişletilir: proje ilk oluşturulduğunda (ya da `launch` sırasında, git repo'su varsa) şu script
  workspace köküne yazılır:
  ```bash
  #!/bin/bash
  "$RAG_PYTHON" "$RAG_INDEX_SCRIPT" "$(git rev-parse --show-toplevel)"
  ```
  (`RAG_PYTHON`/`RAG_INDEX_SCRIPT` — Faz 2'nin `hook-scripts` config dosyalarıyla aynı desen.)
- **Emniyet ağı: gecelik cron** (`scripts/reindex_all.py`, yeni) — `projects` tablosundaki tüm
  `workspace_path`'leri + `CORPORATE_DOCS_ROOT`'u sırayla `ingestion.pipeline.run()`'a verir.
  Incremental hash sayesinde (Faz 1'den önce zaten vardı, doğrulandı) değişmeyen dosyalar atlanır.
- **`corporate-docs`: merge sonrası.** Ayrı bir repo olduğu için (bkz. Faz 2.4,
  `C:\Users\ASUS\Desktop\corporate-docs`) kendi `post-receive` hook'u ya da CI adımı gerekir —
  bu makinede bare bir Git sunucusu yok, bu adım **gerçek sunucu dağıtımını bekliyor**, şimdilik
  yalnızca gecelik cron (emniyet ağı) ile kapatılıyor.
- **İlk indeksleme ilerleme göstergesi:** taslağın notu doğru (dakikalar sürebilir) ama panel
  UI'ı Faz 3.3 kapsamında; `ingestion/pipeline.py`'nin `run()`'ı zaten `print(f"[ingest {i}/{total}
  ...]")` ile satır satır ilerleme basıyor — panel bunu `POST /projects/{id}/reindex` gibi bir
  arka plan görevine bağlayıp `GET /projects/{id}/reindex-status` ile pollayabilir (yeni, küçük
  bir iş kuyruğu gerektirir — bu planın kapsamı dışına, "Açık konular"a not edildi).

---

## 3.3 Panel ekranları

Taslağın 3 önerdiği ekrandan ikisi backend'i **zaten hazır** buluyor (Faz 1/2), yalnızca frontend
eksik:

| Ekran | Backend durumu | Frontend işi |
|---|---|---|
| **Audit görünümü** | `GET /audit` zaten var (Faz 1, `manager`-only, `user_id`/`project_id` filtreli) | Yeni `AuditPage.tsx` — tablo, filtre inputları, "reddedilen yazma denemeleri" (`result != 'ok'`) vurgusu |
| **İzin talebi** | `permission_requests` akışı zaten var (Faz 0 öncesi); Faz 2'nin hook'u artık `errorMessage` ile kullanıcıyı buraya yönlendiriyor | Değişiklik gerekmiyor — Faz 2.1'in notuyla tutarlı: hook'un ürettiği gerekçe metni, kullanıcının panelde açacağı talebin `note` alanına elle kopyalanıyor (otomatik doldurma, küçük bir iyileştirme, bu planın kapsamında değil) |
| **Doküman görünümü** | **Yok** — hangi `source_type`'ların yürürlükte olduğu, chunk sayısı, indeksleme durumu için backend'de hiçbir endpoint yok | Yeni: `GET /rag/status` (backend'de yeni, Qdrant'a `client.get_collection(...).points_count` sorup `source_type` bazlı kırılım döner) + `DocumentsPage.tsx` |

`GET /rag/status`'un backend'den Qdrant'a erişmesi gerekiyor — Faz 1'de backend'e hiç Qdrant bağlantısı
eklenmedi (Stage C'nin kendi notu: "backend hiçbir Qdrant/Ollama çağrısı yapmıyor"). Bu, o kararı
bilinçli olarak **bozan** ilk endpoint — `backend/requirements.txt`'e `qdrant-client` eklenmesi,
`QDRANT_HOST`/`QDRANT_PORT` env'lerinin backend'e de geçirilmesi gerekiyor.

---

## Doğrulama planı

1. **Faz 0.4'ün geç doğrulaması (önkoşul, insan adımı):** Bu sunucuya (varsa gerçek bir Linux
   sunucu; yoksa bu makineye SSH ile kendi kendine bağlanarak simüle edilebilir) VS Code Remote-SSH
   ile bağlan, `code --remote ssh-remote+<host> /path` ya da `vscode://vscode-remote/...` URI'sini
   elle dene. **Başarısız olursa bu planın 3.1'i code-server alternatifine göre yeniden yazılmalı.**
2. **`HOST_WORKSPACE_ROOT`:** `docker compose up` sonrası bir proje oluştur, DB'deki `workspace_path`
   host'ta gerçekten var olan bir dizine mi işaret ediyor doğrula (`ls <workspace_path>`).
3. **RAG-backend tutarlılığı:** O projeye bir dosya ekle, RAG'i (`hook_query.py` ya da
   `query_test.py`) aynı proje adıyla çalıştır, dosyanın indexlenip indexlenmediğini doğrula (host
   yolu tutarlıysa çalışmalı, tutarsızsa sessizce boş sonuç döner — Faz 1'in kendi bilinen riski).
4. **Launch akışı:** `GET /projects/{id}/launch`'ı çağır, dönen URI'nin adım 1'de doğrulanan
   Remote-SSH bağlantısını gerçekten açtığını doğrula; `.clinerules/hooks/`'un o an workspace'e
   yazıldığını (Faz 2'nin `provision_workspace` çağrısı) doğrula.
5. **İndeksleme tetikleyicisi:** `post-commit` hook'unu workspace'e provizyonla, bir commit at,
   RAG'de yeni chunk'ların göründüğünü doğrula.
6. **Panel ekranları:** `GET /audit`, `GET /rag/status` uçlarını curl ile, sonra frontend
   sayfalarını tarayıcıda doğrula.

---

## Kritik dosyalar

- `ai-code-platform/backend/main.py` — `HOST_WORKSPACE_ROOT`, `GET /projects/{id}/launch`, `GET /rag/status`
- `ai-code-platform/backend/provisioning.py` — `post-commit` hook yazımı eklenir
- `ai-code-platform/docker-compose.yml` — `HOST_WORKSPACE_ROOT` env'i backend'e geçirilir
- `ai-code-platform/frontend/src/lib/api.ts` — `VITE_API_BASE`, `launchProject`
- `ai-code-platform/frontend/src/lib/vscode.ts` — yeniden yazılır (yerel-dosya modeli kaldırılır)
- `ai-code-platform/frontend/src/pages/DeveloperDashboard.tsx`, `ManagerDashboard.tsx` — `onClick` güncellenir
- `ai-code-platform/frontend/.env.example` — `VITE_WORKSPACE_PATH` kaldırılır, `VITE_API_BASE` eklenir
- `ai-code-platform/scripts/reindex_all.py` — yeni
- `ai-code-platform/frontend/src/pages/AuditPage.tsx`, `DocumentsPage.tsx` — yeni

---

## Riskler / açık noktalar

| Konu | Not |
|---|---|
| **Faz 0.4 doğrulanmamış** | Bu planın temel varsayımı; başarısızsa 3.1 code-server'a göre yeniden yazılmalı |
| **`HOST_WORKSPACE_ROOT` bu makinede tam doğrulanamaz** | Docker gerçekten ayakta değilken (bkz. önceki oturum, doğrulama ertelendi) bu ayrımın gerçekten çalıştığı test edilemedi |
| **SSH_HOST / SSH erişimi** | `provision_user.sh` (Faz 2.2) zaten SSH key dağıtımını AD/LDAP kararına bağlı bırakmıştı — bu açık konu Faz 3'ü de engelliyor: `os_username` DB'de olsa bile gerçek SSH erişimi yoksa launch URI'si açılmaz |
| **`GET /rag/status`** | Backend'e ilk kez Qdrant bağımlılığı ekliyor — Faz 1 Stage C'nin "backend Qdrant'a hiç dokunmuyor" ayrımını kasıtlı olarak bozuyor, küçük ama not edilmesi gereken bir mimari sapma |
| **İndeksleme ilerleme göstergesi** | Gerçek bir arka plan iş kuyruğu gerektiriyor — bu planın kapsamı dışına bırakıldı |
| **`permission_requests.note` otomatik doldurma** | Hook'un ürettiği gerekçenin panelin izin formuna otomatik aktarılması küçük bir iyileştirme, kapsamda değil |
