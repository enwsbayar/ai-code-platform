# RAG Platform

`rag_project_brief.md`'deki plana gore kurulan, tamamen lokal calisan kurumsal
RAG katmani. Ingestion pipeline (kesif -> parse -> chunk -> embed -> index),
retriever + generation, ve bir MCP server iceriyor.

## Mimari ozeti

- **Embedding**: kod ve dokuman/metin icin ayni cok dilli Ollama modeli ->
  `bge-m3` (1024-dim). Once kod icin `all-minilm`, dokuman icin
  `nomic-embed-text` kullaniliyordu; ikisi de agirlikli Ingilizce - canli
  testte Turkce sorgularla kod aramasi (orn. bir referans projenin
  fonksiyonlarini bulma) guvenilmez cikti, `bge-m3`'e gecince duzeldi.
- **Vector DB**: Qdrant, iki collection (`code_chunks_bgem3`, `doc_chunks_bgem3`)
  - ayni embed modelini kullansalar da metadata/filtreleme (`chunk_type`,
    `source_type`, `language`) ve `/chunks` izleme ekrani icin ayri tutulur.
    Isimlere embed modeli dahil: model degisirse ayni isimde kalmak,
    `ensure_collections()`'in eski (farkli boyuttaki) koleksiyonu "zaten var"
    sayip sessizce boyut uyumsuzlugu/Qdrant 400 hatasina yol acmasi demek.
- **LLM**: Ollama `qwen2.5-coder:3b` (degistirilebilir, `.env` -> `LLM_MODEL`).
- **Iki ayri Ollama sunucusu (Intel GPU + CPU hibrit)**:
  - `OLLAMA_EMBED_HOST` (varsayilan `localhost:11434`) -> IPEX-LLM'in Intel GPU
    (SYCL) destekli Ollama build'i. Embedding modelleri (bert/nomic-bert
    mimarisi) bu GPU'da sorunsuz calisiyor - gercek hizlanma sagliyor.
  - `OLLAMA_LLM_HOST` (varsayilan `localhost:11435`) -> standart (CPU) Ollama.
    IPEX-LLM'in SYCL backend'i, causal-attention generation modellerinde
    (llama3 VE qwen2.5-coder:3b ile dogrulandi) "GenXLowering failed ...
    only f32 native instruction" hatasiyla cokuyor - bu Intel Iris Xe
    surucusune (31.0.101.4255, ASUS'un bu model icin yayinladigi son surum)
    ozgu, model-bagimsiz bir sinirlama. Bu yuzden generation ayri bir
    CPU-only Ollama surecine yonlendiriliyor. Detaylar icin `config.py` ve
    `generation/ollama_generator.py`'deki yorumlara bakin.
- **Parsing/chunking kaynak turune gore**:
  - kod: tree-sitter (cok dilli) AST -> fonksiyon/metod/class seviyesinde chunk + ayri import chunk'i
  - config (json/yaml): kucukse tek chunk, buyukse top-level key'e gore
  - metin/markdown: varsayilan olarak semantic chunking (cumleleri embedding
    benzerligine gore gruplar, konu sinirinda boler) - `TEXT_CHUNKING_METHOD`
    ile `recursive`'e (+ markdown ise header-based) donulebilir
  - pdf/docx: pdfplumber / python-docx ile metin cikarma, sonra recursive splitting
- **Audit**: her sorgu merkezi Postgres `ai_audit_log` tablosuna (`ai-code-platform`
  backend'iyle ayni DB) `user_id`/`project_id` ile loglanir - `DATABASE_URL`.
- **Kimlik / proje izolasyonu**: MCP server baslarken `identity.get_identity()`
  bir kez cagrilir; OS kullanicisini (`os_username`) backend'deki `users` kaydina,
  oradan da `RAG_PROJECT` env degiskeniyle secilen projeye baglar. Butun retrieval
  cagrilari o projenin `workspace_path`'i (+ varsa `CORPORATE_DOCS_ROOT`) ile
  filtrelenir - `index_roots` retriever'da zorunludur, filtresiz sorgu yapilamaz.
- **Dokuman kategorileri** (`source_type`): dosya yolundaki dizin adina gore otomatik
  atanir - `coding_standard`, `adr`, `security_rule`, `api_standard`, `naming_rule`,
  bunlarin disinda kalanlar `project_document`. Kod dosyalari her zaman `codebase`.
  (bkz. `config.py` -> `DOC_SOURCE_TYPE_DIR_MAP`)

## Kurulum

```bash
cd rag-platform
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```

Qdrant'i ayaga kaldir:

```bash
docker compose up -d
```

Gerekli Ollama modellerini indir (ilk calistirmada):

```bash
ollama pull bge-m3
ollama pull qwen2.5-coder:3b
```

**Iki Ollama sunucusunu baslat** (Intel GPU makinelerde; NVIDIA/AMD GPU'su
olanlar veya GPU kullanmak istemeyenler tek bir standart Ollama ile devam
edebilir, `OLLAMA_EMBED_HOST`'u da `OLLAMA_LLM_HOST` ile ayni porta cekerek):

```bash
# 1) IPEX-LLM'in Intel GPU destekli Ollama'si (embedding icin, port 11434)
#    Indirme: https://github.com/ipex-llm/ipex-llm/releases (ollama-ipex-llm-*-win.zip)
cd C:\Users\ASUS\ipex-llm-ollama
start-ollama.bat

# 2) Standart Ollama (generation icin, farkli bir portta, ayni model klasoru)
set OLLAMA_HOST=127.0.0.1:11435
set OLLAMA_MODELS=C:\Users\ASUS\.ollama\models
"C:\Users\ASUS\AppData\Local\Programs\Ollama\ollama.exe" serve
```

## Kullanim

**1. Bir dizini indexle** (kod tabani ve/veya kurumsal dokumanlar):

```bash
python scripts/index_codebase.py "C:\yol\projeye"
```

Incremental'dir: degismeyen dosyalar tekrar indexlenmez, silinen dosyalarin
chunk'lari otomatik budanir (pruning).

**2. Retriever + generation'i MCP olmadan test et:**

```bash
python scripts/query_test.py "X fonksiyonu ne is yapiyor?"
python scripts/query_test.py "Sifre saklama kurali nedir?" --source-types security_rule
```

**3. MCP server'i baslat** (Cline/Continue gibi bir MCP client'a baglamak icin):

```bash
python mcp_server/server.py
```

`identity.get_identity()` `RAG_PROJECT` (proje adi, `projects.name` ile
eslesmeli) ve OS kullanicisi uzerinden calistigi icin, MCP config'inde
`RAG_PROJECT`'in her gelistirici/proje icin **ayarlanmasi zorunludur** -
yoksa server hic baslamaz (`IdentityError`).

Bu, her gelistiricinin **kendi yerel dosyasidir** (`~/.cline/mcp.json` veya
`cline_mcp_settings.json`) - repoya commit edilmez. Ornek:

```json
{
  "mcpServers": {
    "rag-platform": {
      "command": "C:\\...\\ai-code-platform\\rag-platform\\.venv\\Scripts\\python.exe",
      "args": ["C:\\...\\ai-code-platform\\rag-platform\\mcp_server\\server.py"],
      "env": {
        "PYTHONUNBUFFERED": "1",
        "RAG_PROJECT": "ERP",
        "DATABASE_URL": "postgresql://cline_user:cline_password@localhost:5432/cline_db"
      }
    }
  }
}
```

**`PYTHONUNBUFFERED=1` kritik**: Windows'ta Python stdout buffer'li acilir;
bu olmadan MCP `initialize` handshake'i sessizce basarisiz olur ve server,
kullaniciya hicbir hata gostermeden client tarafindan atlanir (Faz 0
doğrulamasinda bulundu). `command`/`args` mutlak yol olmali.

**Tool adi cakismasi**: Cline'in kendi yerlesik `search_codebase` adinda bir
arac olabilir - iki tool ayni isimde ise hangisinin cagrildigi client'a
bagli; belirsizlik varsa bu MCP server'daki tool'u farkli bir adla (orn.
`rag_search_codebase`) sunmak gerekebilir (Faz 1'de degistirilmedi, bilinen
acik nokta).

Sunulan tool'lar: `search_codebase`, `search_coding_standards`,
`search_security_rules`, `search_adr`, `search_api_standards`,
`search_naming_rules`, `search_project_documents`, `search_all`. Her biri
sadece **retrieval** yapar (chunk + kaynak + skor doner); nihai cevabi
Cline'in kendi LLM'i uretir - ajan degisse bile RAG katmani ayni kalir.

## Acik noktalar (brief'ten, henuz karara baglanmadi)

- **source_type bazli RBAC**: proje/workspace izolasyonu Faz 1'de eklendi
  (`identity.py`, `index_roots`), ama kimin hangi `source_type`'a (orn.
  `security_rule`) erisebilecegi ayrica tasarlanmadi - su an bir projenin
  uyesi olan herkes o projenin tum source_type'larini gorebiliyor.
- **Wiki/Confluence loader**: API entegrasyonu eklenmedi; ihtiyac netlesince
  `ingestion/parsers/` altina yeni bir loader eklenebilir (mimari buna uygun).
- **OCR**: taranmis (image) PDF'ler icin OCR yapilmiyor (`pdf_parser.py`'da not var).
- **Reranking**: cross-encoder ile ikinci asama reranking eklenmedi (basit
  cosine top-k + skor birlestirme yeterli gorulup MVP disi birakildi).
