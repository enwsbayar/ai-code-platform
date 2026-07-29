# Faz 0 — Doğrulama Görevi

Bu dosya Claude Code'a verilecek görev tanımıdır.

---

## Görevin amacı

Kurumsal bir AI kod geliştirme platformu kuruyoruz: Cline (VS Code AI ajanı) +
yerel RAG katmanı + merkezi yetki/audit paneli. Mimari kararlar alındı
(`MIMARI-KARARLAR.md`), uygulama planı çıkarıldı (`UYGULAMA-PLANI.md`).

**Ama inşaata başlamadan önce dört varsayımın doğru olduğunu kanıtlamamız
gerekiyor.** Bu varsayımlardan biri yanlışsa mimarinin bir kısmını değiştirmek
zorunda kalacağız — bunu üç ay sonra değil, şimdi öğrenmek istiyoruz.

Senin işin bu dördünü test etmek ve **bulguları raporlamak**. Sistemi inşa
etmek değil.

---

## Çalışma kuralları — ÖNEMLİ

1. **Mevcut repolara dokunma.** `ai-code-platform/` ve `rag/` klasörlerindeki
   hiçbir dosyayı değiştirme, taşıma, yeniden düzenleme. Sadece okuyabilirsin.
   Yeniden yapılandırma ayrı bir görevin konusu.

2. **Tüm çalışmanı `spike/` klasöründe yap.** Bu klasörü `ai-code-platform/`
   dışında, ayrı bir yerde oluştur (örn. `~/faz0-spike/`). Buradaki kod
   **atılacak** — temizlik, mimari, test kapsamı umurumuzda değil. Hız ve
   doğru cevap önemli.

3. **Refactor yapma, iyileştirme önerme.** Bir şey kötü yazılmış görürsen not
   al, düzeltme.

4. **Takıldığında dur ve sor.** Bir test çalışmıyorsa 3 denemeden fazla
   uğraşma; ne denediğini ve neyle karşılaştığını yaz, bana sor. Yanlış bir
   workaround'la "çalıştı" demek, hiç denememekten kötü.

5. **Her testin sonunda ölçüm kaydet.** "Çalıştı" yeterli değil — kaç tur
   sürdü, kaç tool çağrısı yapıldı, ne kadar zaman aldı, hangi hatalar çıktı.

6. **Bazı adımlar insan gerektiriyor.** Aşağıda `[İNSAN]` ile işaretledim.
   Bunlara geldiğinde dur, bana ne yapmam gerektiğini söyle, sonucu bekle.

---

## Ortam

| Öğe | Konum / durum |
|---|---|
| Panel reposu | `ai-code-platform/` (FastAPI + React, çalışıyor) |
| RAG reposu | `rag/rag-platform/` (Qdrant + Ollama embedding + MCP server) |
| RAG MCP server | `rag/rag-platform/mcp_server/server.py` |
| Qdrant | `rag/rag-platform/docker-compose.yml` ile ayağa kalkıyor |
| GPU | NVIDIA (mevcut) |
| Cline CLI | `npm i -g cline` ile kurulacak |

**Ön koşullar** (yoksa kur, kuramıyorsan bana söyle):

- Docker çalışıyor, Qdrant ayakta (`cd rag/rag-platform && docker compose up -d`)
- Ollama kurulu ve çalışıyor
- Embedding modelleri çekili: `nomic-embed-text`, `all-minilm`
- `rag/rag-platform/requirements.txt` kurulu
- Node.js + npm

---

## Görev 0.1 — Yerel model Cline'ı sürebiliyor mu?

**En kritik test.** Cline yoğun biçimde agentic: her adım bir tool çağrısı
(dosya oku, düzenle, terminal çalıştır), bir görev onlarca tur sürebiliyor.
Küçük modeller bu döngüde tool argümanını bozuyor, aynı adımı tekrarlıyor ya
da yarım JSON üretip akışı kilitliyor.

### Hazırlık

1. Ollama kütüphanesinde şu modellerin **güncel tag adlarını bul** (tahmin
   etme, `ollama` üzerinden doğrula):
   - Devstral Small 2 (24B) — Q4_K_M civarı bir kuantizasyon, ~14GB
   - Qwen3-Coder 30B-A3B — MoE, 24GB GPU için uygun
   Bulamazsan mevcut olanları listele ve bana sor.

2. GPU'nun VRAM miktarını ölç (`nvidia-smi`) ve rapora yaz.

3. İkisini de çek. Karşılaştırma yapacağız.

4. `spike/testproj/` altında küçük bir test projesi oluştur: basit bir FastAPI
   uygulaması (2-3 endpoint, bir Pydantic model, bir test dosyası). Gerçekçi
   olsun ama küçük kalsın.

### Test

Cline CLI'ın headless modunu kullan — tekrarlanabilir ve çıktısı işlenebilir:

```bash
cline --json --auto-approve true "<görev>"
```

Her model için aşağıdaki üç görevi ayrı ayrı çalıştır:

| # | Görev | Ölçtüğü şey |
|---|---|---|
| A | "`main.py` dosyasını oku ve hangi endpoint'lerin tanımlı olduğunu özetle" | Temel tool kullanımı (1-2 çağrı) |
| B | "`User` modeline `department` alanı ekle, ilgili endpoint'i ve testi güncelle" | Çok dosyalı düzenleme, `replace_in_file` doğruluğu |
| C | "Yeni bir `/users/{id}/roles` endpoint'i ekle, testini yaz, testleri çalıştır ve hata varsa düzelt" | Uzun döngü + terminal + hata sonrası toparlanma |

### Her çalıştırma için kaydet

- Görevi tamamladı mı? (evet / kısmen / hayır)
- Toplam tur sayısı ve tool çağrısı sayısı
- Bozuk tool çağrısı oldu mu? (hatalı JSON, eksik argüman, var olmayan dosya yolu)
- Aynı adımı tekrarladı mı / döngüye girdi mi?
- Toplam süre
- Ürettiği kod çalışıyor mu (testler geçiyor mu)

### Başarı kriteri

Üç görevin **en az ikisini** insan müdahalesi olmadan tamamlamalı ve C
görevinde en az bir kez hatadan kendi kendine toparlanmalı.

### Başarısızsa

Daha az kuantize sürüm (Q5/Q8) veya daha büyük model dene. İkisi de olmuyorsa
**durma noktası** — bana bildir, donanım/model bütçesini yeniden konuşacağız.

---

## Görev 0.2 — Hook'lar çalışıyor mu?

Zorlama katmanının tamamı buna bağlı: kod yazımı öncesi kurumsal standartların
enjekte edilmesi, izinsiz dosyaya yazmanın engellenmesi, ve audit logu.

Cline SDK'sı gerekli hook aşamalarını dokümante ediyor:
`before_agent_start` (bağlam enjeksiyonu), `tool_call_before` (tool çağrısını
engelleme), `tool_call_after` (loglama). Doğrulamamız gereken, bunların
pratikte beklendiği gibi çalıştığı.

### Yapılacak

1. `spike/hook-plugin/` altında minimal bir `AgentPlugin` yaz (TypeScript,
   `@cline/sdk`). Referans: `ai-code-platform/cline/docs/sdk/plugins.mdx`

2. Üç davranış uygula:
   - `before_agent_start`: sistem bağlamına sabit bir metin ekle
     (örn. "KURUMSAL KURAL: tüm fonksiyon adları snake_case olacak")
   - `tool_call_before`: `write_to_file` ve `replace_in_file` çağrılarını
     yakala, hedef yolu logla. Yol `FORBIDDEN/` ile başlıyorsa **reddet**
   - `tool_call_after`: başarılı yazma işlemlerini bir dosyaya logla

3. Plugin'i CLI ile yükle ve test et:
   - Enjekte edilen kuralın modelin çıktısını etkilediğini gör
     (snake_case kuralına uyuyor mu?)
   - `FORBIDDEN/test.py` dosyasına yazdırmayı dene — engelleniyor mu?
   - Cline reddi nasıl karşılıyor: anlaşılır bir hata mı alıyor, yoksa
     kafası karışıp döngüye mi giriyor?

4. `[İNSAN]` Aynı plugin'i VS Code eklentisinde de dene. Dokümantasyon
   SDK/CLI üzerinden anlatıyor; eklenti içinde de çalıştığını doğrulamamız
   gerekiyor. Buraya geldiğinde bana ne yapacağımı yaz.

### Başarı kriteri

Üç hook da tetikleniyor, engelleme gerçekten çalışıyor, ve Cline reddi
anlaşılır bir hata olarak işleyip alternatif bir yol deniyor.

### Başarısızsa

Hangi hook'un çalışmadığını ve nasıl davrandığını ayrıntılı yaz. Zorlama
katmanını yeniden tasarlamamız gerekebilir.

---

## Görev 0.3 — MCP + kimlik

RAG katmanı Cline'a MCP üzerinden bağlanacak. MCP server retrieval-only
tasarlanmış: chunk döndürüyor, cevabı Cline'ın kendi modeli üretiyor.

### Yapılacak

1. `spike/corporate-docs/` altında test dokümanları oluştur. Klasör adları
   önemli — RAG kategoriyi klasör adından çıkarıyor
   (`rag/rag-platform/config.py` → `DOC_SOURCE_TYPE_DIR_MAP`):

   ```
   spike/corporate-docs/
   ├── coding-standards/   (2-3 Markdown dosyası)
   ├── naming-rules/       (1-2 Markdown dosyası)
   └── security/           (1-2 Markdown dosyası)
   ```

   İçerikler **spesifik ve uydurma** olsun — modelin genel bilgisinden
   bilemeyeceği kurallar koy. Örnek: *"Tüm repository sınıfları `Repo`
   son ekiyle biter"*, *"API hata gövdeleri `{code, message, traceId}`
   şeklinde olmalıdır"*. Böylece cevabın gerçekten RAG'den geldiğini
   ayırt edebiliriz.

2. Bu klasörü indeksle. **Kendi collection adlarını kullan** —
   `rag/rag-platform/.env` içindeki `CODE_COLLECTION` / `DOC_COLLECTION`
   değerlerini `spike_code` / `spike_doc` yap ki mevcut indeks bozulmasın.
   (Bu uyarı `rag/rag_platform_adapter.py` dosyasının başında da yazıyor.)

3. MCP server'ı Cline'a tanıt:

   ```json
   {
     "mcpServers": {
       "rag-platform": {
         "command": "<venv>/bin/python",
         "args": ["<mutlak yol>/rag/rag-platform/mcp_server/server.py"],
         "disabled": false
       }
     }
   }
   ```

4. Cline'a **yalnızca bu dokümanlardan cevaplanabilecek** sorular sor:
   - "Repository sınıflarını nasıl adlandırmalıyım?"
   - "API hata gövdesi hangi alanları içermeli?"

5. Kimlik testi: MCP server sürecinin içinden `os.getuid()` ve
   `pwd.getpwuid()` ile hangi kullanıcı göründüğünü logla.

### Kontrol edilecekler

- Cline tool'u **kendiliğinden** çağırdı mı, yoksa söylemek mi gerekti?
- Dönen chunk'ları cevabında gerçekten kullandı mı, yoksa genel bilgiden mi
  uydurdu? (Uydurma kurallar koyduğumuz için bu ayırt edilebilir.)
- `rag/rag-platform/audit/audit.db` içine sorgu kaydı düştü mü?
- OS kullanıcısı doğru görünüyor mu?

### Başarı kriteri

Cline tool'ları kendiliğinden çağırıyor, cevaplar dokümanlara dayanıyor, ve
MCP server doğru OS kullanıcısını görüyor.

---

## Görev 0.4 — VS Code Remote SSH `[İNSAN]`

Bu adımı sen yapamazsın. Bana yapılacakların kontrol listesini yaz, ben
uygulayıp sonucu getireyim. Listede en az şunlar olsun:

- VS Code Remote-SSH ile sunucuya bağlanma
- Cline eklentisinin remote'ta kurulması ve açılması
- Webview (sohbet paneli) düzgün çalışıyor mu
- Terminal entegrasyonu çalışıyor mu
- Checkpoint (git tabanlı geri alma) çalışıyor mu
- MCP server'a `localhost` üzerinden erişebiliyor mu
- Hook plugin'i remote'ta da tetikleniyor mu

---

## Çıktı

Çalışman bittiğinde `spike/FAZ0-SONUCLAR.md` dosyasını şu yapıda oluştur:

```markdown
# Faz 0 Sonuçları

## Özet
Dört testin durumu tek tabloda: GEÇTİ / KISMEN / KALDI / TEST EDİLEMEDİ

## 0.1 Model testi
### Ortam
GPU, VRAM, denenen modeller ve tag'leri
### Sonuçlar
Model × görev matrisi: tamamlandı mı, tur sayısı, süre, hata sayısı
### Değerlendirme
Hangi model önerilir, neden
### Karşılaşılan sorunlar

## 0.2 Hook testi
(aynı yapı)

## 0.3 MCP testi
(aynı yapı)

## 0.4 Remote SSH
İnsan tarafından yapılacaklar listesi

## Mimariyi etkileyen bulgular
Tasarımın değişmesi gereken yerler — varsa

## Yan tespitler
Test sırasında fark edilen ama görev kapsamı dışındaki şeyler
```

Ayrıca ham çıktıları (`cline --json` logları, hata mesajları) `spike/logs/`
altında sakla — sonuçlara itiraz olursa oraya bakacağız.

---

## Sırayla mı, paralel mi?

0.1 önce yapılmalı — çalışan bir model olmadan 0.2 ve 0.3 anlamlı test
edilemez. 0.2 ve 0.3 birbirinden bağımsız, sırası fark etmez. 0.4 en sonda.

**0.1 başarısız olursa dur ve bana sor.** Diğer testlere geçme.
