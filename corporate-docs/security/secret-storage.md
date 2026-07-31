# Secret Yönetimi

API anahtarları, veritabanı şifreleri ve diğer secret'lar kod içine YAZILMAZ
ve `.env` dosyalarına da konulmaz (sadece yerel geliştirme ortamı istisnadır
— `backend/.env`, `rag-platform/.env` yalnızca dev makinelerinde bulunur,
asla commit edilmez).

Üretim ortamında tüm secret'lar `vault://` önekiyle, Hashicorp Vault'tan
okunur:

```
vault://prod/db-password
vault://prod/rag-platform-service-token
```

Uygulama başlangıcında `vault://` önekli her değer, konfigürasyon katmanı
tarafından gerçek değere çözülür (resolve edilir). Bu önek olmadan doğrudan
yazılmış bir secret, pre-commit hook tarafından otomatik olarak bloklanır.

`users.json` ve benzeri kullanıcı listesi dosyaları secret SAYILMAZ ama
gerçek e-posta adresleri de içeremez — placeholder (`@example.com`) adresler
kullanılır, gerçek liste git dışında tutulur.
