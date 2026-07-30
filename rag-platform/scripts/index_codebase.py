"""CLI: verilen dizini (kod tabani / kurumsal dokumanlar) Qdrant'a indexler.

Kullanim:
    python scripts/index_codebase.py <dizin>
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from ingestion.pipeline import run  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Kod tabani / kurumsal dokuman dizinini indexler.")
    parser.add_argument("path", help="Indexlenecek kok dizin")
    args = parser.parse_args()

    stats = run(args.path)
    print("Indexleme tamamlandi:")
    for key, value in stats.items():
        print(f"  {key}: {value}")


if __name__ == "__main__":
    main()
