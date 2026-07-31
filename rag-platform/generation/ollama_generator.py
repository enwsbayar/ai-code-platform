"""Generation: retrieval sonuclarini bir prompt'a gomup Ollama LLM'den cevap alma."""

import requests

from config import LLM_MODEL, OLLAMA_LLM_HOST


def generate(prompt: str, model: str = LLM_MODEL) -> str:
    # Generation icin ayri bir standart (CPU) Ollama sunucusu (OLLAMA_LLM_HOST)
    # kullanilir. IPEX-LLM'in GPU/SYCL sunucusu, causal-attention generation
    # modellerinde (llama3 ve qwen2.5-coder:3b ile dogrulandi - ikisi de ayni
    # satirda cakisiyor) "GenXLowering failed" hatasiyla cokuyor; per-request
    # num_gpu=0 secenegi de bu build'de saygi gormedigi icin, guvenilir olmasi
    # adina ayri bir CPU-only surece yonlendiriliyor.
    resp = requests.post(
        f"{OLLAMA_LLM_HOST}/api/generate",
        json={"model": model, "prompt": prompt, "stream": False},
        timeout=900,
    )
    resp.raise_for_status()
    return resp.json()["response"]


def build_prompt(question: str, chunks: list[dict]) -> str:
    context_parts = [f"[Kaynak: {c['metadata'].get('file_path', '?')}]\n{c['text']}" for c in chunks]
    context = "\n\n---\n\n".join(context_parts)
    return (
        "Asagidaki kurumsal baglami kullanarak soruyu cevapla. Kurallar:\n"
        "1. SADECE asagidaki baglamda yazan bilgiyi kullan, kendi genel bilgini veya "
        "tahminini KATMA.\n"
        "2. Baglamda cevap yoksa veya yetersizse, bunu acikca belirt "
        "(orn. 'Bu bilgi verilen kaynaklarda yok'). Uydurma, tahmin etme.\n"
        "3. Cevabini kisa ve net tut, sadece soruyla dogrudan ilgili bilgiyi ver, "
        "baglamdaki alakasiz detaylari tekrarlama.\n\n"
        f"Baglam:\n{context}\n\n"
        f"Soru: {question}\n"
        "Cevap:"
    )


def answer(question: str, chunks: list[dict]) -> str:
    return generate(build_prompt(question, chunks))
