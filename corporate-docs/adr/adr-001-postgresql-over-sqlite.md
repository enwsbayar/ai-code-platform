# ADR-001: Panel veritabanı için PostgreSQL, RAG audit için de aynısı

**Durum:** Kabul edildi

## Bağlam

Panel backend'i (kullanıcılar, projeler, izinler) ve RAG audit logu
(`ai_audit_log`) başlangıçta ayrı depolama katmanları kullanıyordu — panel
PostgreSQL, RAG audit'i yerel bir SQLite dosyası (`audit/audit.db`).

## Karar

Faz 1 ile RAG audit'i de panelin PostgreSQL veritabanına taşındı
(`ai_audit_log` tablosu). Tek bir veritabanı, tek bir `GET /audit`
endpoint'i üzerinden hem dosya-yazma denemelerini hem RAG sorgularını
gösterebiliyor.

## Gerekçe

- Manager panelinden "bu kullanıcı bugün ne yaptı" sorusuna tek sorguyla
  cevap verebilmek, iki ayrı veritabanını birleştirmekten (join) daha basit.
- SQLite, aynı anda birden fazla süreçten (backend + RAG bare-host süreci)
  yazma altında kilitlenme riski taşıyor; PostgreSQL bunu native olarak
  çözüyor.
- Tek eksi: RAG bare-host süreci artık PostgreSQL'e ağ üzerinden bağlanmak
  zorunda (`DATABASE_URL=postgresql://...@localhost:5432/...`) — SQLite'ın
  "dosyaya yaz, bitir" basitliği kayboldu. Kabul edilebilir bulundu.
