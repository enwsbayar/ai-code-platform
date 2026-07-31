# Boolean Adlandırma Kuralı

Boolean değişkenler, alanlar ve fonksiyon dönüş değerleri `is_`, `has_` veya
`can_` önekiyle başlamalıdır:

- `is_active`, `is_password_set`, `is_manager`
- `has_permission`, `has_pending_requests`
- `can_read`, `can_write`

Çıplak isim (örn. sadece `active` veya `password_set`) code review'da
otomatik olarak reddedilir. `not_` gibi olumsuz önekler kullanılmaz — bunun
yerine `is_` ile pozitif bir isim seçilip mantık tersine çevrilir (örn.
`is_valid`, `not_valid` değil).

TypeScript tarafında da aynı kural geçerlidir: React state'lerinde
`isLoading`, `isSubmitting`, `hasError` gibi camelCase karşılıkları kullanılır
— snake_case yalnızca backend/Python tarafına özgüdür.
