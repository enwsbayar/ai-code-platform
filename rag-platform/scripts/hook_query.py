"""UserPromptSubmit hook'unun cagirdigi, generation'siz retrieval-only CLI.

Cline'in kendi kendine search_* MCP tool'larini cagirmasina guvenmek yerine
(Faz 0.3'te bulunan "model tool'u kendiliginden cagirmiyor" sorunu), garantili
baglam enjeksiyonu icin kullanilir. stdout'a yalnizca duz metin (chunk'lar) yazar -
hook script bunu contextModification olarak Cline'a doner.

Kod chunk'lari varsayilan olarak DAHIL DEGIL (include_code=False) - sadece
kurumsal dokuman turleri icin tasarlandi. Ancak proje bir (veya birden fazla)
referans projeye bagliysa (project_references), kod aramasi da zorunlu
olarak acilir: aksi halde referans projelerin RAG'e indexlenmis kodu hicbir
zaman otomatik enjekte edilmiyor, ve TaskStart'taki REFERANS_PROJE hatirlatmasi
tek basina yetersiz kaliyor - modelin kendiliginden search_codebase cagirmasina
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

# Windows'ta stdout/stderr varsayilani cp1252 gibi dar bir codepage olabilir -
# indekslenmis chunk'lar (Turkce karakterler, unicode yorum basliklari vb.)
# bu kodlamada temsil edilemeyen bir karakter icerirse print() UnicodeEncodeError
# ile cokerdi. Hook bu scripti "2>$null" ile cagirdigi icin hata sessizce
# yutuluyor, sonuc: context hic Cline'a ulasmiyordu (canli testte, box-drawing
# "-" karakteri iceren bir kod chunk'inda yakalandi).
sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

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

    include_code = bool(identity.reference_workspace_paths)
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

    # Talimat, TaskStart'taki tek seferlik hatirlatmadan ayri bir yerde
    # kalmasin diye kodun TAM YANINA basiliyor - model bunu gordugu anda
    # kuralı da görsün. Sadece kod chunk'lari varsa (source_type=="codebase")
    # eklenir; salt dokuman sonuclarinda gereksiz gurultu olur. Canli testte
    # (xhigh-tier bir model, search_codebase'i kendiliginden cagirdigi ve
    # TaskStart'taki keskin REFERANS_PROJE metnine ragmen) model referans
    # kodu "arka plan bilgisi" gibi ele alip kendi best-practice/Ingilizce
    # isimlendirme onyargisina donuyordu - yalnizca yorum dili Turkce'ye
    # uyuyordu, degisken/fonksiyon adlari degil. Bu yuzden talimat artik
    # somut ve zorunlu: "bunu ORNEK AL" degil "buradaki isimleri/deseni AYNEN KULLAN".
    has_code_chunk = any(c["metadata"].get("source_type") == "codebase" for c in chunks)
    if has_code_chunk:
        print(
            "ASAGIDA REFERANS PROJEDEN GERCEK KOD PARCALARI VAR. Bunlari arka "
            "plan bilgisi gibi degil, UYULMASI ZORUNLU somut ornek olarak kullan: "
            "yeni kod yazarken buradaki degisken/fonksiyon/sinif isimlerini, "
            "adlandirma dilini (ornegin Turkce isimler kullanilmissa SEN DE "
            "Turkce kullan - genel Ingilizce isimlendirme onyargina donme), "
            "tarama/islem sirasini ve genel kod tarzini BIREBIR koru. Sadece "
            "istegin gerektirdigi mantiksal farkliligi (ornegin farkli boyut/"
            "parametre) uygula, geri kalan her seyi ayni birak."
        )
        print("---")

    for c in chunks:
        meta = c["metadata"]
        location = meta.get("file_path", "?")
        print(f"[{location}] (skor: {c['score']:.3f})")
        print(c["text"])
        print("---")


if __name__ == "__main__":
    main()
