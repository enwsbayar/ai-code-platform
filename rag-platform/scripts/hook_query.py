"""UserPromptSubmit hook'unun cagirdigi, generation'siz retrieval-only CLI.

Cline'in kendi kendine search_* MCP tool'larini cagirmasina guvenmek yerine
(Faz 0.3'te bulunan "model tool'u kendiliginden cagirmiyor" sorunu), garantili
baglam enjeksiyonu icin kullanilir. stdout'a yalnizca duz metin (chunk'lar) yazar -
hook script bunu contextModification olarak Cline'a doner.

Kod chunk'lari varsayilan olarak DAHIL DEGIL (include_code=False) - sadece
kurumsal dokuman turleri icin tasarlandi. Ancak proje bir referans projeye
bagliysa (based_on_project_id), kod aramasi da zorunlu olarak acilir: aksi
halde referans projenin RAG'e indexlenmis kodu hicbir zaman otomatik
enjekte edilmiyor, ve TaskStart'taki REFERANS_PROJE hatirlatmasi tek
basina yetersiz kaliyor - modelin kendiliginden search_codebase cagirmasina
guvenmek gerekiyor, bu da ayni Faz 0.3 sorununun bir baska gorunumu (canli
testte dogrulandi: model hic search_codebase cagirmadan referans projeyle
alakasiz bir kod uretti).

Kullanim:
    python hook_query.py "kullanicinin promptu"

RAG_PROJECT ortam degiskeni (proje adi) zorunludur - identity.get_identity()
uzerinden workspace_path'e cozulur, retrieval o kok ile sinirlanir.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from identity import IdentityError, get_identity  # noqa: E402
from retrieval.retriever import retrieve  # noqa: E402


def main() -> None:
    if len(sys.argv) < 2:
        return

    query = sys.argv[1]

    try:
        identity = get_identity()
    except IdentityError as exc:
        print(f"[hook_query] kimlik cozulemedi: {exc}", file=sys.stderr)
        return

    include_code = bool(identity.reference_workspace_path)
    try:
        chunks = retrieve(
            query, identity.index_roots, top_k=5,
            include_code=include_code, include_docs=True,
        )
    except Exception as exc:  # Qdrant/Ollama erisilemezse hook fail-open kalmali
        print(f"[hook_query] retrieval basarisiz: {exc}", file=sys.stderr)
        return

    if not chunks:
        return

    for c in chunks:
        meta = c["metadata"]
        location = meta.get("file_path", "?")
        print(f"[{location}] (skor: {c['score']:.3f})")
        print(c["text"])
        print("---")


if __name__ == "__main__":
    main()
