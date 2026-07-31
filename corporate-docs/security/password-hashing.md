# Parola Hashleme Kuralı

Parolalar SADECE `argon2id` algoritmasıyla hashlenir. `bcrypt`, `md5`,
`sha256` veya başka bir algoritma parola hashleme için KULLANILMAZ ve
güvenlik denetiminde otomatik reddedilir.

Zorunlu parametreler:

- Minimum salt uzunluğu: 16 byte
- Minimum iterasyon (time cost): 3
- Bellek maliyeti (memory cost): en az 64 MB

`backend/auth.py` içindeki `hash_password`/`verify_password` fonksiyonları bu
kuralı uygulamalıdır. Mevcut `bcrypt` ile hashlenmiş eski parolalar,
kullanıcı bir sonraki girişinde şeffaf biçimde `argon2id`'ye migrate edilir —
kullanıcıya ayrıca bir şifre sıfırlama zorunluluğu getirilmez.
