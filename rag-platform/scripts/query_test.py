"""CLI: MCP olmadan, dogrudan Python ile retriever + generation manuel testi.

Kullanim:
    python scripts/query_test.py "soru metni" [--top-k 8] [--source-types codebase adr]
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from generation.ollama_generator import answer  # noqa: E402
from identity import get_identity  # noqa: E402
from retrieval.retriever import retrieve  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Retriever + generation manuel test scripti.")
    parser.add_argument("question", help="Sorulacak soru")
    parser.add_argument("--top-k", type=int, default=8)
    parser.add_argument("--source-types", nargs="*", default=None)
    args = parser.parse_args()

    identity = get_identity()
    chunks = retrieve(
        args.question, identity.index_roots, top_k=args.top_k, source_types=args.source_types
    )

    print("=" * 70)
    print("RETRIEVED CHUNKS:")
    for c in chunks:
        meta = c["metadata"]
        print(f"  - [{meta.get('file_path')}] score={c['score']:.4f} type={meta.get('source_type')}")

    print("\nCEVAP:")
    print(answer(args.question, chunks))


if __name__ == "__main__":
    main()
