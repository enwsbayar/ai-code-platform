"""RAG MCP server.

Cline (veya baska bir MCP client) bu server'a stdio uzerinden baglanir ve
search_* tool'larini cagirir. Tool'lar sadece retrieval yapar (chunk +
kaynak bilgisi doner); nihai cevabi Cline'in kendi LLM'i uretir - boylece
RAG katmani ajandan bagimsiz kalir (brief'teki "ajan degisse bile RAG
katmani ayni kalir" prensibi).
"""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from mcp.server.fastmcp import FastMCP  # noqa: E402

from audit.logger import log_query  # noqa: E402
from identity import get_identity  # noqa: E402
from retrieval.retriever import retrieve  # noqa: E402

mcp = FastMCP("rag-platform")

# RAG_PROJECT ve OS kullanicisi surec boyunca degismiyor - kimlik cozumlemesi
# bir kez, server baslarken yapilir; hata varsa Cline'a anlasilir bir init
# hatasi olarak yansir (server hic baslamaz).
_IDENTITY = get_identity()


def _format_results(
    tool_name: str,
    query: str,
    source_types: list[str] | None,
    include_code: bool,
    include_docs: bool,
    top_k: int,
) -> str:
    start = time.time()
    results = retrieve(
        query, _IDENTITY.index_roots, top_k=top_k,
        source_types=source_types, include_code=include_code, include_docs=include_docs,
    )
    latency_ms = (time.time() - start) * 1000
    log_query(
        tool_name, query, source_types, results, latency_ms,
        user_id=_IDENTITY.user_id, project_id=_IDENTITY.project_id,
    )

    if not results:
        return "Alakali bir sonuc bulunamadi."

    parts = []
    # hook_query.py'deki ayni gerekce: talimat kodun tam yaninda olmali,
    # ayri bir sistem hatirlatmasinda kaybolmasin. search_codebase modelin
    # kendi karariyla cagirdigi bir tool oldugu icin, sonuc metnine
    # bakmasi kesin - talimati burada gormesi TaskStart'takinden daha guvenilir.
    if any(r["metadata"].get("source_type") == "codebase" for r in results):
        parts.append(
            "ASAGIDAKI KOD PARCALARINI arka plan bilgisi gibi degil, UYULMASI "
            "ZORUNLU somut ornek olarak kullan: yeni kod yazarken buradaki "
            "degisken/fonksiyon/sinif isimlerini, adlandirma dilini (ornegin "
            "Turkce isimler kullanilmissa SEN DE Turkce kullan - genel Ingilizce "
            "isimlendirme onyargina donme), tarama/islem sirasini ve genel kod "
            "tarzini BIREBIR koru. Sadece istegin gerektirdigi mantiksal "
            "farkliligi uygula, geri kalan her seyi ayni birak."
        )
    for r in results:
        meta = r["metadata"]
        location = meta.get("file_path", "?")
        name = meta.get("name")
        lines = f" (satir {meta.get('start_line')}-{meta.get('end_line')})" if meta.get("start_line") else ""
        header = f"[{location}]" + (f" :: {name}" if name else "") + lines + f" (skor: {r['score']:.3f})"
        parts.append(f"{header}\n{r['text']}")
    return "\n\n---\n\n".join(parts)


@mcp.tool()
def search_codebase(query: str, top_k: int = 8) -> str:
    """Proje kod tabaninda (fonksiyon/class/metod seviyesinde) alakali kod parcalarini arar."""
    return _format_results("search_codebase", query, None, True, False, top_k)


@mcp.tool()
def search_coding_standards(query: str, top_k: int = 8) -> str:
    """Kurumsal coding standards dokumanlarinda arama yapar."""
    return _format_results("search_coding_standards", query, ["coding_standard"], False, True, top_k)


@mcp.tool()
def search_security_rules(query: str, top_k: int = 8) -> str:
    """Kurumsal guvenlik kurallari (security rules) dokumanlarinda arama yapar."""
    return _format_results("search_security_rules", query, ["security_rule"], False, True, top_k)


@mcp.tool()
def search_adr(query: str, top_k: int = 8) -> str:
    """Mimari karar kayitlarinda (ADR) arama yapar."""
    return _format_results("search_adr", query, ["adr"], False, True, top_k)


@mcp.tool()
def search_api_standards(query: str, top_k: int = 8) -> str:
    """API standartlari dokumanlarinda arama yapar."""
    return _format_results("search_api_standards", query, ["api_standard"], False, True, top_k)


@mcp.tool()
def search_naming_rules(query: str, top_k: int = 8) -> str:
    """Naming rules (adlandirma kurallari) dokumanlarinda arama yapar."""
    return _format_results("search_naming_rules", query, ["naming_rule"], False, True, top_k)


@mcp.tool()
def search_project_documents(query: str, top_k: int = 8) -> str:
    """Ozel bir kategoriye girmeyen genel proje dokumanlarinda arama yapar."""
    return _format_results("search_project_documents", query, ["project_document"], False, True, top_k)


@mcp.tool()
def search_all(query: str, top_k: int = 8) -> str:
    """Hem kod tabaninda hem tum kurumsal dokumanlarda, kategori filtresi olmadan arama yapar."""
    return _format_results("search_all", query, None, True, True, top_k)


if __name__ == "__main__":
    mcp.run()
