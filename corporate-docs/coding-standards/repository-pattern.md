# Repository Sınıfları

Tüm repository sınıfları `Repo` son ekiyle biter (örn: `UserRepo`, `ProjectRepo`,
`AuditRepo`). `Repository` son eki (örn. `UserRepository`) KULLANILMAZ — eski
kod tabanında vardı, 2025 refactor'ünde `Repo`'ya geçildi.

Her repository sınıfı şu iki metodu zorunlu olarak implemente eder:

- `find_by_id(id: str) -> Entity | None`
- `save(entity: Entity) -> None`

Repository sınıfları asla doğrudan HTTP katmanından (route handler) çağrılmaz;
aralarında her zaman bir servis katmanı bulunur. FastAPI route fonksiyonları
`cursor.execute(...)` gibi ham SQL çağrılarını doğrudan içerebilir yalnızca
tek dosyalık küçük servislerde (`backend/main.py` gibi) — birden fazla dosyaya
büyüyen servislerde repository katmanına geçiş zorunludur.
