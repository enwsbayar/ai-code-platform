# API Hata Gövdesi Formatı

Tüm API hata gövdeleri şu üç alanı içermelidir:

```json
{
  "code": "ERR_NOT_FOUND",
  "message": "Proje bulunamadi",
  "traceId": "a1b2c3d4-0000-0000-0000-000000000000"
}
```

- `code`: `ERR_` önekiyle başlayan, SCREAMING_SNAKE_CASE bir hata kodu
  (örn. `ERR_NOT_FOUND`, `ERR_PERMISSION_DENIED`, `ERR_INVALID_CODE`).
- `message`: Son kullanıcıya gösterilebilecek, Türkçe, insan-okunabilir açıklama.
- `traceId`: Bu isteğe ait UUID v4, `ai_audit_log` kayıtlarıyla eşleştirmek
  için kullanılır.

FastAPI'de bu, `HTTPException(status_code=..., detail=...)` çağrılarının
`detail` alanına yalnızca `message` metni değil, yukarıdaki üç alanı içeren
bir sözlük geçirilerek sağlanır. Bu üç alan dışında ekstra alan eklenebilir
ama bu üçü hiçbir zaman eksik olamaz.
