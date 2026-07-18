"""Text -> vector (embedding) using a small local model. No internet, no API key needed."""

from sentence_transformers import SentenceTransformer

# Small, fast model: downloaded once on first run (~90 MB), then loaded from disk.
_model = SentenceTransformer("all-MiniLM-L6-v2")


def embed(text: str) -> list[float]:
    vector = _model.encode(text)
    return vector.tolist()


if __name__ == "__main__":
    result = embed("hello world")
    print(f"Vector length: {len(result)}")
    print(f"First 5 num: {result[:5]}")
