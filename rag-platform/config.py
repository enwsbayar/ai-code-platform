"""Merkezi konfigurasyon: modeller, Qdrant, dosya filtreleri, dil/tur haritalari."""

import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent

# --- Ollama --------------------------------------------------------------
# Iki ayri Ollama sunucusu kullanilir:
#   - OLLAMA_EMBED_HOST: IPEX-LLM'in Intel GPU (SYCL) destekli Ollama build'i.
#     Embedding modelleri (bert/nomic-bert mimarisi) bu GPU'da sorunsuz calisiyor.
#   - OLLAMA_LLM_HOST: standart (CPU) Ollama. IPEX-LLM'in SYCL backend'i,
#     causal-attention generation modellerinde (llama3 VE qwen2.5-coder:3b'de
#     dogrulandi - ikisi de ayni satirda cakisiyor) "GenXLowering failed"
#     hatasiyla cokuyor - bu surucu/donanim kombinasyonuna ozgu, modelden
#     bagimsiz bir sinirlama. Bu yuzden generation icin ayri, CPU-only bir
#     Ollama sureci kullaniliyor.
OLLAMA_EMBED_HOST = os.getenv("OLLAMA_EMBED_HOST", "http://localhost:11434")
OLLAMA_LLM_HOST = os.getenv("OLLAMA_LLM_HOST", "http://localhost:11435")

# Kod ve dokuman icin ayni cok dilli model (bge-m3). Once kod -> all-minilm,
# dokuman -> nomic-embed-text idi (kucuk/hizli ama agirlikli Ingilizce) -
# canli testte Turkce sorgularla kod aramasi guvenilmezdi (bkz. embeddings/
# ollama_embedder.py basligi), bge-m3'e gecince duzeldi.
CODE_EMBED_MODEL = os.getenv("CODE_EMBED_MODEL", "bge-m3")
DOC_EMBED_MODEL = os.getenv("DOC_EMBED_MODEL", "bge-m3")

LLM_MODEL = os.getenv("LLM_MODEL", "qwen2.5-coder:3b")

# --- Qdrant ----------------------------------------------------------------
QDRANT_HOST = os.getenv("QDRANT_HOST", "localhost")
QDRANT_PORT = int(os.getenv("QDRANT_PORT", "6333"))

# Kod ve dokuman ayni embed modelini (bge-m3, cok dilli) kullansa da ayri
# collection'larda tutulur - filtreleme/metadata (chunk_type, source_type,
# language) ve /chunks izleme ekrani bu ayrimla calisiyor.
# Isimlere embed modeli dahil ("_bgem3"): model degisirse (once all-minilm/
# nomic-embed-text idi, farkli vektor boyutu) ayni isimde kalinirsa
# ensure_collections() eskisini "zaten var" sayip dokunmaz - sessizce boyut
# uyumsuzlugu ve Qdrant 400'u tekrar eder (canli testte bir kez yakalandi).
CODE_COLLECTION = os.getenv("CODE_COLLECTION", "code_chunks_bgem3")
DOC_COLLECTION = os.getenv("DOC_COLLECTION", "doc_chunks_bgem3")

# --- Chunking ----------------------------------------------------------------
TEXT_CHUNK_SIZE = int(os.getenv("TEXT_CHUNK_SIZE", "800"))
TEXT_CHUNK_OVERLAP = int(os.getenv("TEXT_CHUNK_OVERLAP", "100"))
CODE_CHUNK_MAX_LINES = int(os.getenv("CODE_CHUNK_MAX_LINES", "200"))  # cok uzun fonksiyonlar icin guvenlik siniri
CONFIG_INLINE_MAX_CHARS = int(os.getenv("CONFIG_INLINE_MAX_CHARS", "1500"))  # bu boyutun altindaki json/yaml tek chunk

# Metin chunking yontemi: "recursive" (sabit boyut, ayirici hiyerarsisi) veya
# "semantic" (cumleleri embedding benzerligine gore gruplar, konu sinirinda boler)
TEXT_CHUNKING_METHOD = os.getenv("TEXT_CHUNKING_METHOD", "semantic")
SEMANTIC_CHUNK_SIMILARITY_THRESHOLD = float(os.getenv("SEMANTIC_CHUNK_SIMILARITY_THRESHOLD", "0.5"))

# --- Retrieval ----------------------------------------------------------------
TOP_K = int(os.getenv("TOP_K", "5"))

# --- Kimlik / proje izolasyonu ---------------------------------------------
# MCP server disi (backend/ai-code-platform), bare host sureci olarak
# calistigi icin Docker-ici "postgres" host adini degil localhost'u kullanir.
DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://cline_user:cline_password@localhost:5432/cline_db")
# Projeyi isme gore cozer (projects.name UNIQUE); varsayilan yok - zorunlu.
RAG_PROJECT = os.getenv("RAG_PROJECT")
# Projeye ozel workspace_path disinda, tum projelerin ortak erisebildigi
# kurumsal dokuman koku (opsiyonel).
CORPORATE_DOCS_ROOT = os.getenv("CORPORATE_DOCS_ROOT")

# --- Dosya kesfi / guvenlik filtresi ----------------------------------------
DEFAULT_EXCLUDE_DIRS = {
    ".git", "node_modules", "__pycache__", "dist", "build", ".venv", "venv",
    ".next", ".turbo", "out", ".cache", "target", ".pytest_cache", ".mypy_cache",
    # .clinerules: proje icerigi degil, Cline'in kendi kural/hook tooling'i - ozellikle
    # .clinerules/hooks/.auth_token (backend'in mint ettigi uzun omurlu JWT) buraya
    # dahilse asla indekslenmemeli. Canli entegrasyon testinde bu token'in gercekten
    # indekslendigi (SECURITY_EXCLUDE_PATTERNS onu yakalamiyordu) tespit edildi.
    ".clinerules",
}

# .gitignore'dan bagimsiz, her zaman uygulanan guvenlik disi tutma kaliplari.
# Kritik kural: .env ve benzeri secret icren dosyalar RAG'e asla dahil edilmez.
SECURITY_EXCLUDE_PATTERNS = [
    ".env", ".env.*", "*.pem", "*.key", "id_rsa", "id_rsa.pub", "*.pfx", "*.p12",
    "*.crt", "*credentials*", "*secret*", "*.keystore", "*.jks",
    # Defense-in-depth: .clinerules DEFAULT_EXCLUDE_DIRS'ta da haric tutuluyor, ama
    # birisi .auth_token'i baska bir dizine kopyalarsa/tasirsa yine de yakalanmali.
    ".auth_token", "*.token", "*_token",
]

# Dosya boyutu siniri (bayt) - cok buyuk / muhtemelen binary dosyalari atla.
MAX_FILE_SIZE_BYTES = int(os.getenv("MAX_FILE_SIZE_BYTES", str(15 * 1024 * 1024)))

# --- Uzanti -> kategori haritalari -------------------------------------------
# Kod: uzanti -> tree-sitter dil adi (tree_sitter_languages ile uyumlu isimler)
LANGUAGE_MAP = {
    ".py": "python",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".ts": "typescript",
    ".tsx": "tsx",
    ".go": "go",
    ".java": "java",
    ".c": "c",
    ".h": "c",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".hpp": "cpp",
    ".cs": "csharp",
    ".rb": "ruby",
    ".php": "php",
    ".rs": "rust",
    ".kt": "kotlin",
    ".swift": "swift",
    ".scala": "scala",
    ".sh": "bash",
    ".bash": "bash",
    ".lua": "lua",
}

CONFIG_EXTENSIONS = {".json", ".yaml", ".yml"}
TEXT_EXTENSIONS = {".txt", ".md", ".markdown", ".rst"}
PDF_EXTENSIONS = {".pdf"}
DOCX_EXTENSIONS = {".docx"}

# Kurumsal dokuman turleri: dizin adi -> source_type. Yol icinde bu isimlerden
# biri gecen dokumanlar ilgili source_type'a atanir (case-insensitive).
# Eslesme yoksa DEFAULT_DOC_SOURCE_TYPE kullanilir. Kod dosyalari her zaman
# "codebase" olarak isaretlenir.
DOC_SOURCE_TYPE_DIR_MAP = {
    "coding-standards": "coding_standard",
    "coding_standards": "coding_standard",
    "adr": "adr",
    "adrs": "adr",
    "architecture-decisions": "adr",
    "security": "security_rule",
    "security-rules": "security_rule",
    "security_rules": "security_rule",
    "api-standards": "api_standard",
    "api_standards": "api_standard",
    "naming-rules": "naming_rule",
    "naming_rules": "naming_rule",
}
DEFAULT_DOC_SOURCE_TYPE = "project_document"
CODEBASE_SOURCE_TYPE = "codebase"

ALL_DOC_SOURCE_TYPES = set(DOC_SOURCE_TYPE_DIR_MAP.values()) | {DEFAULT_DOC_SOURCE_TYPE}
