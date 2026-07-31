# Log Formatı

Tüm log satırları servis adını köşeli parantez içinde önek olarak alır:

```
[AUTH] Token dogrulama basarisiz, userId=42
[PROJECTS] Yeni proje olusturuldu, projectId=17
[HOOK] Yazma denemesi reddedildi, path=BACKEND/main.py
```

Servis adı her zaman büyük harf, alt çizgisiz tek kelime olmalıdır (örn.
`AUTH`, `PROJECTS`, `HOOK`, `RAG`). Bu önek olmadan yazılan log satırları
merkezi log toplayıcı tarafından "unrouted" kategorisine düşer ve alarm
kurallarına dahil edilmez.

PowerShell/Bash hook script'lerinde (`hook-scripts/`) `stderr`'e yazılan
uyarılar da aynı kurala tabidir — `Write-Error` çağrılarının önüne servis adı
eklenmelidir.
