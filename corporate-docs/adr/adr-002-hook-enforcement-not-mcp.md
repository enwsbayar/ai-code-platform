# ADR-002: Yazma izinlerini zorlamak hook'un işi, MCP'nin değil

**Durum:** Kabul edildi

## Bağlam

RAG MCP server'ı (`rag-platform/mcp_server/server.py`) hem kurumsal
standartları arayan hem kod tabanını arayan tool'lar sağlıyor. İlk taslakta
yazma izni kontrolünün de MCP tarafında yapılması düşünülmüştü.

## Karar

Yazma izni kontrolü tamamen `PreToolUse` hook script'ine (`hook-scripts/`)
ve arkasındaki `POST /internal/permissions/check` endpoint'ine bırakıldı.
MCP server hiçbir zaman bir yazma işlemini engellemiyor/onaylamıyor —
yalnızca retrieval yapıyor.

## Gerekçe

- Kullanıcı kendi `mcp.json` yapılandırmasından RAG server'ı kaldırırsa
  (ya da `hooksEnabled` ayarını kapatırsa) bunun cezası kendisine — hook
  RAG'e/backend'e ulaşamadığında fail-open davranıp geçici olarak izin
  vermek yerine, asıl duvar olan OS dosya izinlerine (Faz 2.2) düşülüyor.
- MCP tool'ları modelin isteğe bağlı çağırdığı şeyler; bir güvenlik
  kontrolünün "model bunu çağırmayı seçerse" koşuluna bağlı olması kabul
  edilemez — hook her `editor`/`apply_patch` çağrısında **kesin** olarak
  çalışıyor, modelin insiyatifine bırakılmıyor.

## Sonuç

Bu ayrım Faz 0'ın kendi bulgusuyla (küçük modellerin tool'ları güvenilir
şekilde kendiliğinden çağırmaması) doğrudan ilişkili — zorlama katmanının
modelin davranışına bağımlı olmaması bilinçli bir tasarım kararı.
