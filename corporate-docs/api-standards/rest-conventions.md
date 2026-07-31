# REST API Konvansiyonları

## Endpoint isimlendirme

- Kaynak isimleri her zaman çoğuldur: `/projects`, `/permission-requests`,
  değil `/project`, `/permission-request`.
- İç kullanım (yalnızca hook/servisler arası) endpoint'ler `/internal/`
  önekiyle başlar: `/internal/permissions/check`, `/internal/audit`. Bu önek,
  panele değil yalnızca sunucu-içi çağrılara açık olduğunu belirtir —
  frontend kodu `/internal/` altında bir çağrı yapmamalıdır.

## HTTP metodları

- Listeleme/okuma → `GET`, oluşturma → `POST`, tam güncelleme → `PUT`,
  kısmi güncelleme → `PATCH`, silme → `DELETE`.
- Bir kaynağı "onaylama/reddetme" gibi durum değiştiren ama CRUD olmayan
  işlemler `POST /{kaynak}/{id}/{eylem}` şeklinde alt-yol olarak modellenir
  (örn. `POST /permission-requests/{id}/approve`) — ayrı bir HTTP metodu
  icat edilmez.

## Sayfalama

50'den fazla kayıt dönebilecek her `GET` listesi `limit` (varsayılan 50,
maksimum 200) ve `offset` query parametrelerini desteklemelidir. Yanıt
gövdesi `{"items": [...], "total": N}` şeklinde sarmalanır — çıplak dizi
dönülmez. İstisna: `role_file_patterns`, `permission-requests/pending` gibi
doğası gereği küçük kalan (tek proje/tek kullanıcı kapsamlı) listeler
sayfalama gerektirmez.

## Versiyonlama

Şu an tek bir API versiyonu var, yol öneki (`/v1/...`) kullanılmıyor. Kırıcı
bir değişiklik gerektiğinde önce `/v2/` altında yeni endpoint eklenir, eski
endpoint en az bir sürüm boyunca (`approved-versions.yml`'deki sürüme göre)
paralel çalışmaya devam eder.
