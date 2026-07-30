"""Her chunk'a eslik eden metadata (payload) semasi."""

from dataclasses import dataclass, field
from typing import Any, Optional


@dataclass
class ChunkMetadata:
    source_type: str            # codebase, coding_standard, adr, security_rule, api_standard,
                                 # naming_rule, project_document
    file_path: str              # dosyanin (indexlenen kok dizine gore) goreli yolu
    index_root: str = ""        # bu dosyanin indexlendigi kok dizinin tam yolu - farkli
                                 # root'larin ayni goreli yola sahip dosyalarla karismamasi
                                 # ve pruning'in sadece kendi root'unu etkilemesi icin
    language: Optional[str] = None       # programlama dili (kod ise) ya da None
    chunk_type: str = "text"    # function, class, import, config, text
    name: Optional[str] = None  # fonksiyon/class adi (varsa)
    start_line: Optional[int] = None
    end_line: Optional[int] = None
    updated_at: Optional[str] = None     # dosyanin son degisiklik tarihi (ISO 8601)
    content_hash: Optional[str] = None   # dosyanin icerik hash'i (incremental indexing icin)

    def to_payload(self, text: str) -> dict[str, Any]:
        payload: dict[str, Any] = {"text": text}
        for key, value in self.__dict__.items():
            if value is not None:
                payload[key] = value
        return payload


@dataclass
class Chunk:
    text: str
    metadata: ChunkMetadata
