# Faz 2 — Zorlama ve İzlenebilirlik: Uygulama Planı

## Context

Faz 1 tamamlandı (`git log`'da Stage A–G commit'leri): `os_username`, `workspace_path`,
`project_members`, `ai_audit_log`, `role_file_patterns` seed'i, `POST /internal/permissions/check`,
`POST /internal/audit`, `GET /audit`, RAG tarafında `identity.py` + zorunlu `index_roots` filtresi —
hepsi hazır ve Faz 2'nin üzerine kod yazacağı temel bu.

`UYGULAMA-PLANI.md`'nin Faz 2 taslağı (`before_agent_start`/`tool_call_before`/`tool_call_after`
hook adları, `write_to_file`/`replace_in_file` tool adları, TypeScript `cline-plugin/` paketi) —
faz1.md'nin Faz 0/Faz 1'de yaptığı gibi gerçek SDK kaynağına karşı **doğrulanmadı**. Bu planı
hazırlarken `cline/sdk/` ve `cline/apps/vscode/src/` kaynağı satır satır okundu; taslakla gerçeklik
arasında biri **mimariyi değiştiren** olmak üzere birkaç yerde ayrışma bulundu — aşağıda.

---

## Taslak ile gerçeklik arasındaki sapmalar

### 1. Hook adları yanlış (Faz 0'ın kendi bulgusu, burada tekrar doğrulandı)

`before_agent_start`, `tool_call_before`, `tool_call_after` `@cline/sdk`'da yok. Gerçek 7'li hook
seti: `beforeRun`, `afterRun`, `beforeModel`, `afterModel`, `beforeTool`, `afterTool`, `onEvent`
(`cline/sdk/packages/shared/src/agent.ts:336`).

### 2. KRİTİK — VS Code, TypeScript `AgentPlugin`'i değil, tamamen ayrı bir **script tabanlı** hook mekanizması kullanıyor

Bu, taslağın hiç bilmediği ve tüm 2.1'i yeniden şekillendiren bir bulgu.

`cline/apps/vscode/src/sdk/hooks-adapter.ts` şunu yapıyor: VS Code eklentisi, workspace kökünde
`.clinerules/hooks/<HookName>` (Unix: çalıştırılabilir dosya; **Windows: `<HookName>.ps1`**,
extensionless dosyalar Windows'ta yok sayılıyor — `hook-factory.ts:948`) altındaki script'leri
`HookFactory` ile keşfedip stdin/stdout JSON sözleşmesiyle (`{cancel, contextModification,
errorMessage}`) çalıştırıyor, sonucu SDK'nın in-process `beforeTool`/`afterTool`/`beforeRun`/
`afterRun` callback'lerine **kendisi** çeviriyor:

```
TaskStart        -> beforeRun
UserPromptSubmit -> beforeRun (son kullanıcı mesajıyla)
PreToolUse       -> beforeTool
PostToolUse      -> afterTool
TaskComplete     -> afterRun (completed)
TaskCancel       -> afterRun (aborted)
```

Bu, Faz 0.2'nin "plugin'ler VS Code'da çalışmıyor" bulgusunu açıklıyor: çalışmayan, `cline plugin
install` ile kurulan TS `AgentPlugin` sistemiydi. VS Code'un **asıl** genişletme noktası bambaşka
ve aslında **daha basit**: bundle/kurulum gerektirmeyen, workspace'e bırakılan script dosyaları.

**Davranış farkı — kritik:** `PreToolUse` script'inin `{"cancel": true}` dönmesi, TS plugin'in
`{skip: true}`'sundan farklı olarak `hooks-adapter.ts:40-48`'deki `mapStopControl` üzerinden
**`{stop: true}`'a çevriliyor — yani tüm görevi durduruyor**, sadece o tek tool çağrısını değil.
`AgentBeforeToolResult`'ın `skip` alanı (`agent.ts:300-306`) bu adaptörden hiç geçmiyor.

**Sonuç:** "yanlış yola yazma denemesi nazikçe reddedilir, Cline görevine devam eder" UX'i —
taslağın 2.1'deki ve Faz 0.2'nin CLI testindeki (TS plugin, `skip:true` ile çalışıyordu) davranışı —
**VS Code'da mevcut değil**. VS Code'da `PreToolUse` engellemesi kullanıcının o anki görevini
komple sonlandırıyor.

### 3. Gerçek yazma tool adları `editor` ve `apply_patch`

`write_to_file`/`replace_in_file` (`cline/sdk/packages/core/src/extensions/tools/constants.ts`)
gerçek isimler değil — Faz 0'da bulunmuştu, taslak buna göre güncellenmemiş. `editor` girdisinde
`path` alanı düz string; `apply_patch` girdisinde tüm patch metni tek bir string (`*** Update
File: <path>` satırından regex ile çıkarılmalı).

### 4. `os.getuid()`/`pwd.getpwuid()` bu makinede (Windows) çalışmaz

**Düzeltildi (canlı entegrasyon sırasında).** İlk yazıldığında `identity.py`'de `getpass.getuser()`
fallback'i kullanılmıştı, "gerçek güvenlik sınırı değil" notuyla — `getpass.getuser()` `USERNAME`
ortam değişkenini okuyor, `$env:USERNAME = "başkası"` ile trivial şekilde sahtelenebiliyordu. Canlı
testte bu doğrulandı: aynı makinede `getpass.getuser()` sahte değeri döndü, ama `os.getlogin()`
(Win32 `GetUserNameW()` — sürecin gerçek erişim token'ından okuyor, ortam değişkeni değil) aynı
sahtelemeye karşı etkilenmedi. `identity.py` artık `os.getlogin()` kullanıyor — bu, Linux'taki
`os.getuid()` ile **eşdeğer gerçek bir güvenlik sınırı**, Windows dev fallback'i değil. Aynı gerekçeyle
`scripts/provision_user.ps1` (Windows-native, `New-LocalUser`+`icacls`) `provision_user.sh`'ın
(Linux, `useradd`+`setfacl`) tam karşılığı olarak yazıldı — iki bilgisayarda da (bu makine dahil)
Linux userspace olmadığı ortaya çıkınca, Faz 2.2'nin "asıl duvar" hedefi Windows üzerinde de gerçek
bir güvenlik sınırıyla (NTFS ACL + gerçek yerel Windows hesabı) karşılanıyor.

### 5. `hooksEnabled` kullanıcı tarafından kapatılabilen global bir VS Code ayarı (varsayılan `true`)

`state-keys.ts:266`. Taslağın 2.1 sonundaki "kullanıcı `mcp.json`'ını kurcalarsa kendini
standartsız bırakmış olur, cezalandırılır" argümanı MCP için doğruydu; ama hook'ların kendisi de
aynı şekilde (Ayarlar → Hooks Enabled → kapalı) devre dışı bırakılabilir — sunucu tarafında bunu
engelleyen hiçbir şey yok. Taslağın 2.2'deki "asıl duvar OS izinleri, hook yalnızca anlaşılır hata
katmanı" tespiti bunu zaten öngörmüştü; bu planda bu ilke daha da belirleyici hale geliyor (bkz. 2.1
tasarım kararı).

---

## 2.1 tasarım kararı: hook ne zaman "cancel" döner?

Yukarıdaki 2. bulgu nedeniyle üç seçenek var:

- **A — Her ihlalde `cancel:true`:** Taslağın niyetine en yakın, ama her yanlış-klasöre-yazma
  denemesi kullanıcının tüm görevini öldürür (10 adımlık bir görevin 9. adımında scope dışı bir
  dosyaya rastgele bir yardımcı yazma denemesi olursa, tüm görev iptal olur).
- **B — Hiç `cancel` döndürme, yalnızca logla:** Gerçek engelleme tamamen OS ACL'ine (2.2) bırakılır.
  Task kesintisiz devam eder ama OS izin hatası Cline'a ham "permission denied" olarak düşer
  (taslağın kendisinin "anlaşılır hata yerine ham hata" diye risklerde işaretlediği senaryo).
- **C (önerilen) — Hibrit:** `PreToolUse` yalnızca **proje sınırı dışına** (workspace_path'in
  tamamen dışına, örn. başka bir projenin klasörüne) yazma girişiminde `cancel:true` döner — bu
  nadir ve ciddi bir ihlal, "görev iptali" maliyeti kabul edilebilir. **Proje içi ama yetkisiz
  klasöre** (kendi projesinde ama BACKEND yerine FRONTEND'e, salt-okunur izinle) yazma
  girişiminde `cancel:false` + `errorMessage` döner (Cline'a görünür ama görevi durdurmaz) —
  asıl engelleme OS ACL'ine (2.2) bırakılır, hook yalnızca anlaşılır bir uyarı ekler ve audit'e yazar.

Bu plan **C**'yi uyguluyor: taslağın "hook = anlaşılır hata katmanı, OS = asıl duvar" ilkesini,
VS Code'un gerçek `cancel` semantiğine uyarlanmış haliyle koruyor. Kullanıcı bunun yerine A'yı
tercih ederse tek değişen `PreToolUse.ps1` script'indeki karar dalı olur, geri kalan mimari aynı kalır.

---

## Sıralama ve neden

```
2.1 Hook script'leri (PowerShell/Bash)  →  2.2 OS dosya izinleri (asıl duvar)
   →  2.3 .clinerules + hook provisioning  →  2.4 corporate-docs reposu
```

2.1 önce gelmeli çünkü 2.3'ün provizyon script'i 2.1'de yazılan hook dosyalarını workspace'e
kopyalıyor. 2.2 bağımsız bir OS/altyapı işi, paralel ilerleyebilir — hem Windows (`icacls`) hem
Linux (`setfacl`) yolu yazıldı, platforma göre otomatik seçiliyor (bkz. 2.2).

---

## 2.1 Hook script'leri

**Yeni: `ai-code-platform/hook-scripts/`** (proje kökünde, `.clinerules/hooks/` içine kopyalanacak
şablonlar — taslağın `cline-plugin/` TypeScript paketi **yerine**):

```
hook-scripts/
├── PreToolUse.ps1       (Windows)
├── PreToolUse.sh        (Unix — gelecekteki Linux sunucu dağıtımı için)
├── PostToolUse.ps1
├── PostToolUse.sh
├── UserPromptSubmit.ps1
├── UserPromptSubmit.sh
└── common.ps1 / common.sh   (backend'e curl/Invoke-RestMethod ile konuşan paylaşılan fonksiyonlar)
```

Bu makinede (`ASUS`, Windows) yalnızca `.ps1` gerçekten çalışır (`hook-factory.ts:948` — Windows'ta
extensionless script yok sayılıyor); `.sh` şablonları gelecekteki Linux dağıtımı için hazırlanır
ama bu makinede test edilemez (Faz 0/1'in "Linux/`pwd` dalı test edilemiyor" kısıtının devamı).

**`PreToolUse.ps1`:**
1. stdin'den JSON oku (`preToolUse.toolName`, `preToolUse.parameters`)
2. `toolName` `editor` veya `apply_patch` değilse `{"cancel":false}` dön (okuma/diğer araçlara dokunma)
3. Yazılan yolu çıkar: `editor` → `parameters.path`; `apply_patch` → `parameters.input` içinde
   `*** (Add|Update|Delete) File: (.+)` regex'i (birden fazla dosya olabilir, hepsini kontrol et)
4. Script'e provizyon sırasında gömülen `PROJECT_NAME`, `BACKEND_URL` ile
   `POST /internal/permissions/check` çağır: `{os_username: $env:USERNAME, project_name:
   $PROJECT_NAME, file_path: <göreli yol>, mode: "write"}`
5. Backend `{"allowed": false}` dönerse:
   - Yol `workspace_path`'in tamamen dışındaysa (proje kökü prefix testi başarısız) → **karar C:
     `{"cancel": true, "errorMessage": "..."}`**
   - Yol proje içi ama izinsizse → **karar C: `{"cancel": false, "errorMessage": "Bu klasöre
     yazma izniniz yok (rol: ..., dosya: ...). OS izinleri bu denemeyi ayrıca reddedecek."}`**
6. Backend'e ulaşılamazsa (bağlantı hatası, timeout): **fail-open** — `{"cancel": false}` +
   stderr'e uyarı. Gerekçe: `hooks-adapter.ts`'in kendisi hook hatalarını zaten fail-open ele
   alıyor (`catch` bloğu `undefined` dönüyor, `Logger.error` ile loglayıp devam ediyor) — hook
   script'inin backend'i indirdiğinde tüm geliştirme ekibini durdurması, taslağın kendi "asıl
   duvar OS izinleri" ilkesiyle tutarsız olur.

**`PostToolUse.ps1`:** Her `editor`/`apply_patch` çağrısından sonra (başarılı ya da başarısız
fark etmeksizin) `POST /internal/audit` çağırır: `event_type: file_write`, `tool_name`,
`file_path`, `result: postToolUse.success ? "ok" : "error"`. Backend'e ulaşılamazsa sessizce
düşer (audit kaybı, hook zinciri kesilmez).

**`UserPromptSubmit.ps1`:** Kullanıcının promptunu RAG MCP server'ına **değil** — MCP zaten
Cline'a bağlı ve model kendi kendine çağırabiliyor (Faz 0.3'te bulunan "model tool'u kendiliğinden
çağırmıyor" sorunu ayrı bir konu, aşağıda "Açık konular"da) — burada amaç **garantili** enjeksiyon:
script `rag-platform/scripts/query_test.py`'nin retrieval kısmını (generation olmadan) çağırıp
ilgili `coding_standard`/`security_rule` chunk'larını `contextModification` olarak döner. Bu,
taslağın "before_agent_start → RAG'e sor → bağlama enjekte et" niyetini, var olmayan
`before_agent_start` yerine gerçek `UserPromptSubmit` üzerinden karşılar.

**Not — `request_file_access` tool'u (taslak 2.1):** Taslak, hook'un reddettiği bir yazmayı
geliştiricinin onaylayabileceği bir "ek tool" öneriyor. Bu bir `AgentPlugin`'in `registerTool` /
`registerCommand` yeteneği gerektirir — script tabanlı hook'larda karşılığı yok. Bunun yerine:
`PreToolUse.ps1`'in `errorMessage`'ı kullanıcıya panelin izin talebi ekranını (mevcut
`POST /permission-requests`, Faz 1'de zaten var) kullanmasını söyler — otomatik tool çağrısı değil,
yönlendirme. Gerçek bir "tool" ile otomatikleştirmek Faz 3 kapsamına (panel entegrasyonu) bırakılır.

---

## 2.2 OS dosya izinleri

Taslağın kendi ifadesiyle "asıl duvar burası" — 2.1'in `hooksEnabled` ile kapatılabilir olması bunu
daha da kritik yapıyor.

**Düzeltildi (canlı entegrasyon sırasında) — Windows-native, iki bilgisayarda da gerçek Linux
userspace bulunmadığı ortaya çıkınca.** Her iki platform da artık gerçek bir güvenlik sınırı
sağlıyor, biri diğerinin "geçici/eksik" hali değil:

- **Windows: `scripts/provision_user.ps1`** — `New-LocalUser` ile gerçek bir yerel Windows hesabı
  açar (rastgele parola, ilk girişte değiştirilmesi zorunlu — gerçek parola/SSO dağıtımı hâlâ
  AD/LDAP kararına bağlı, bilinçli eksik). `Assign-ProjectGroup`, proje başına
  `proj-<isim>-frontend`/`proj-<isim>-backend` yerel gruplarını oluşturup `icacls` ile
  `(OI)(CI)M` (Modify, alt klasör/dosyalara miras) izni veriyor — Linux'taki `setgid+chgrp`'in NTFS
  karşılığı. `identity.py` artık `os.getlogin()` kullandığı için (bkz. 2.1'in 4. maddesi) bu artık
  **gerçek çok-kullanıcılı izolasyon** — "aynı Windows hesabı altında çalışan herkes aynı haklara
  sahip" kısıtı, her geliştiricinin **kendi** hesabı olduğu için ortadan kalkıyor.
- **Linux: `scripts/provision_user.sh`** — `useradd` + proje grupları, aynı mantık. **Bu makinede
  test edilemez** (Faz 0/1'in aynı kısıtı — genel amaçlı Linux userspace yok), Windows-native yol
  canlı doğrulandı, Linux yolu kod olarak hazır ama doğrulanmamış durumda kalıyor.

**`scripts/revoke_expired_permissions.py`** — platforma göre `icacls /remove:g` (Windows) ya da
`setfacl -x` (Linux) ile onaylanmış `permission_requests`'in süresi dolunca geçici ACL'i geri alır;
her iki araç da idempotent (zaten kaldırılmış bir ACL'de no-op), ayrı bir "revoked" durumu DB'de
tutulmuyor.

---

## 2.3 `.clinerules` üretimi + hook provisioning

Taslağın 2.3'ü doğru yönde ama eksik: yalnızca prosa kural dosyalarından (`00-stack.md` vb.)
bahsediyor, 2.1'in gerçek script'lerinin nasıl workspace'e ulaşacağını atlıyor.

**Yeni: `backend/provisioning.py`** (Faz 3'ün `GET /projects/{id}/launch`'ı henüz yok — bu modül
bağımsız, CLI'dan da çağrılabilir bir fonksiyon olarak yazılır, Faz 3 onu HTTP'ye bağlar):

```python
def provision_workspace(project_id: int, user_id: int) -> None:
    # workspace_path, role_name, role_file_patterns (bu proje+rol için) DB'den çekilir
    # workspace_path/.clinerules/hooks/{PreToolUse,PostToolUse,UserPromptSubmit}.ps1 yazılır
    #   (hook-scripts/*.ps1 şablonları + PROJECT_NAME/BACKEND_URL enjekte edilerek)
    # workspace_path/.clinerules/00-stack.md, 01-tools.md, 02-scope.md yazılır (taslak 2.3 aynen)
```

`.clinerules/hooks/*` (içinde `.auth_token` gibi kullanıcıya özel içerik var) ek bir `.gitignore`
kuralı gerektirmiyor — provizyon her zaman `workspace/<proje>/.clinerules/hooks/` altına yazıyor
ve `/workspace/` zaten kökteki `.gitignore`'da (Faz 1). `hook-scripts/` (repo kökünde, şablonların
kendisi) ise **commit edilir** — bunlar sır içermez, provizyon zamanı kopyalanan kaynak dosyalardır.

**Doğrulama notu:** `provision_workspace` bu makinede tek kullanıcı (`ASUS`) için manuel
çağrılıp `.ps1` dosyalarının gerçekten `.clinerules/hooks/` altına düştüğü ve Cline VS Code
eklentisinin (Ayarlar → Hooks Enabled açıkken) bunları keşfettiği (`hasHook("PreToolUse")` true
dönüyor mu — `hook-factory.test.ts`'deki gibi bir fixture ile de doğrulanabilir) test edilmeli.

---

## 2.4 `corporate-docs` reposu

Taslağın 2.4'ü doğrulanmış durumda, değişiklik gerekmiyor:
`ingestion/pipeline.py`'deki `_resolve_doc_source_type` gerçekten dizin adına göre
`DOC_SOURCE_TYPE_DIR_MAP`'i kullanıyor (`coding-standards/`, `adr/`, `security/`, `api-standards/`,
`naming-rules/` → sırasıyla doğru `source_type`'lar). Format kararı (Markdown, PDF/DOCX'in
başlık-metadata'sından yoksun kalması) `_build_items`'da doğrulandı, taslak doğru.

**Ek not (Faz 1'den miras, taslakta yok):** `identity.py`'deki `CORPORATE_DOCS_ROOT`, `index_roots`
listesine ekleniyor — yani bu repo bir kez indexlenip her projenin `RAG_PROJECT` kimliğinden
bağımsız olarak herkese görünür olacak (`role_file_patterns`'ten farklı, RAG tarafında ayrı bir
"proje bazlı değil, herkese açık" kategori). `faz0-spike/spike/corporate-docs/` içinde 6 kurgusal
"Kernova Yazılım A.Ş." dokümanı zaten var — atılabilir spike verisi, gerçek `corporate-docs/`
reposu için şablon/örnek olarak kullanılabilir ama doğrudan taşınmamalı (spike verisi kurgusal).

---

## Doğrulama planı

1. **Hook keşfi:** `provision_workspace` ile bir test projesine `.clinerules/hooks/PreToolUse.ps1`
   yaz, Cline VS Code eklentisinde (Hooks Enabled açık) bir görev başlat, `editor` tool'unu
   tetikleyecek bir istek ver, hook'un çalıştığını (durum mesajı / `hook_status` event'i) doğrula.
2. **Karar C — proje dışı blok:** `PreToolUse` script'ine workspace dışı bir yol yazdırmayı dene,
   `cancel:true` ile görevin durduğunu doğrula.
3. **Karar C — proje içi izinsiz:** Kendi rolünün salt-okunur olduğu bir klasöre yazmayı dene,
   görevin **devam ettiğini** ama `errorMessage`'ın Cline'a düştüğünü doğrula.
4. **Fail-open:** Backend'i durdurup (`docker compose stop backend`) bir yazma denemesi yap,
   hook'un `cancel:false` ile devam ettiğini doğrula.
5. **Audit:** `PostToolUse` sonrası `GET /audit`'te ilgili `file_write` kaydını doğrula.
6. **UserPromptSubmit:** Kurumsal bir standartla ilgili soru sor, `contextModification`'ın
   model bağlamına gerçekten eklendiğini (Cline'ın cevabında standardın göründüğünü) doğrula.
7. **`hooksEnabled` kapatma:** Ayarlardan hook'ları kapat, izinsiz yazmanın artık hiçbir uyarı
   olmadan (yalnızca OS ACL varsa onun hata mesajıyla) geçtiğini gözlemle — bu, 2.2'nin neden
   "asıl duvar" olması gerektiğinin somut kanıtı.

---

## Kritik dosyalar

- `ai-code-platform/hook-scripts/PreToolUse.ps1`, `PostToolUse.ps1`, `UserPromptSubmit.ps1`, `common.ps1` — yeni
- `ai-code-platform/backend/provisioning.py` — yeni
- `ai-code-platform/rag-platform/scripts/hook_query.py` — yeni (retrieval-only, `UserPromptSubmit.ps1`'in çağırdığı)
- `ai-code-platform/scripts/provision_user.ps1` — yeni, Windows-native, canlı doğrulandı (`New-LocalUser`/`os.getlogin()` spoof testi)
- `ai-code-platform/scripts/provision_user.sh` — yeni, Linux hedefi, bu makinede test edilemez
- `ai-code-platform/scripts/revoke_expired_permissions.py` — yeni, platforma göre `icacls`/`setfacl`
- `ai-code-platform/rag-platform/identity.py` — `getpass.getuser()` → `os.getlogin()` (canlı testte spoof edilebilirlik kanıtlandı, düzeltildi)
- `ai-code-platform/corporate-docs/` — yeni repo (ayrı)

---

## Riskler / açık noktalar

| Konu | Not |
|---|---|
| **Karar C onayı** | Bu plan A/B/C arasından C'yi seçti (bkz. "2.1 tasarım kararı"); kullanıcı A'yı tercih ederse yalnızca `PreToolUse.ps1`'in karar dalı değişir |
| **`hooksEnabled` bypass** | Sunucu tarafında engellenemez; 2.2 (OS ACL) bunun için asıl bağımlılık |
| **AD/LDAP** (taslağın kendi açık konusu) | `os_username` kaynağı — gerçek ortamda dizin servisi var mı henüz belli değil, `provision_user.ps1`/`.sh`'ın gerçek parola/SSO dağıtımı buna bağımlı (bilinçli eksik bırakıldı, rastgele geçici parola atanıyor) |
| **`scripts/provision_user.sh` (Linux) hâlâ test edilemiyor** | Windows-native yol canlı doğrulandı (`New-LocalUser`+`icacls`+`os.getlogin()` spoof testi); Linux yolu kod olarak hazır ama iki makinede de genel amaçlı Linux userspace olmadığı için doğrulanamıyor |
| **MCP tool'u modelin kendiliğinden çağırmaması** (Faz 0.3 KISMEN) | `UserPromptSubmit` hook'u bunu bypass ediyor (garantili enjeksiyon) ama `search_codebase` gibi talep-üzerine tool'lar hâlâ modele bağımlı — Faz 2 kapsamı dışı, model/provider kararına (Faz 0.1 KALDI) bağlı |
| **`request_file_access` tool'u** | Script hook'larda `registerTool` karşılığı yok; Faz 3'e (panel/izin akışı entegrasyonu) bırakıldı |
