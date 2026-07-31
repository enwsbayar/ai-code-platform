# Kimlik Doğrulama Konvansiyonu

Tüm korumalı endpoint'ler `Authorization: Bearer <token>` başlığı bekler.
Token, `POST /auth/login` çağrısının döndürdüğü `access_token`'dır.

- Token içeriği (`decode_token` ile çözülen payload): `sub` (kullanıcı id,
  string), `role_id`.
- Token süresi dolduğunda backend `401` döner, gövdede
  `{"code": "ERR_TOKEN_EXPIRED", ...}` (bkz. `error-handling.md`) —
  frontend bu kodu görünce kullanıcıyı otomatik olarak login ekranına
  yönlendirir, ayrıca bir hata mesajı göstermez.
- `require_manager` gibi rol-bazlı koruma fonksiyonları `get_current_user`'ı
  sarmalar (`Depends` zinciri) — rol kontrolü asla route fonksiyonunun
  gövdesinde elle yapılmaz, her zaman bir `Depends(...)` bağımlılığı olarak
  tanımlanır.

`/internal/*` endpoint'leri de aynı Bearer token mekanizmasını kullanır
(Faz 2'de ayrı bir servis-token mekanizmasına geçilmesi planlanıyor —
bkz. `faz2.md`, henüz uygulanmadı).
