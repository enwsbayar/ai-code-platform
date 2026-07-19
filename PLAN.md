# Plan — Yapılacaklar

Bu dosya, projenin haftalara bölünmüş görev listesi. Her madde: **Ne / Neden / Nasıl**. Gerçekte ne yapıldığının ayrıntılı kaydı için [ENES-SETUP-LOG.md](ENES-SETUP-LOG.md)'ye bak.

---

## Hafta 1 — Kurulum + Temel

**1. Cline kurulumu**
- Ne: VS Code'a kurulan AI asistan eklentisi
- Neden: Tüm proje bunun üzerine kurulacak
- Nasıl: Extensions → "Cline" ara → Install

**2. Örnek proje üzerinde deneme**
- Ne: Cline'ı gerçek bir projede deneyip nasıl çalıştığını görmek
- Neden: Aracı tanımadan üzerine bir şey inşa edemeyiz
- Nasıl: Bir proje aç, Cline'a basit bir soru sor

**3. MCP nedir, "hello world" MCP server**
- Ne: Cline'ın dış servislere bağlanmasını sağlayan protokol
- Neden: Bizim yazacağımız işler (arama, kayıt) ayrı bir programda çalışıp Cline'a bağlanacak
- Nasıl: Basit bir "hello" tool'u yazıp Cline'a tanıtmak

**4. Docker ve docker-compose (kavram)**
- Ne: İzole "kutucuk programlar" çalıştırma aracı
- Neden: Qdrant ve Postgres'i elle kurmak yerine hazır indirip çalıştırmak için
- Nasıl: Docker Desktop kur, `docker-compose.yml` dosyası hazırla

**5. Qdrant nedir**
- Ne: Anlamca yakın metinleri bulan vektör veritabanı
- Neden: Şirket dokümanlarını burada arayacağız

**6. Postgres nedir**
- Ne: Klasik satır-sütun veritabanı
- Neden: "Kim ne sordu" kaydını burada tutacağız

**7. Python sanal ortam (venv)**
- Ne: Bu proje için ayrı, temiz kütüphane kutusu
- Nasıl: `python -m venv venv` → `venv\Scripts\activate` → `pip install -r requirements.txt`

**8. server.py'yi çalıştırma**
- Ne: Yazdığımız MCP server'ın kendisi
- Neden: Server'ın ayakta durduğunu görmek

**9. Embedding modeli kararı**
- Ne: Metni sayıya çeviren model seçimi
- Neden: Qdrant aramaları bu sayılar üzerinden çalışıyor
- Karar: Yerel/ücretsiz model (sentence-transformers)

**10. .env dosyası**
- Ne: Şifre/API key gibi gizli bilgileri ayrı, GitHub'a gitmeyen bir dosyada tutmak
- Neden: Güvenlik

**11. Cline'ın bizim aracı görebildiğini test etmek**
- Ne: Cline'a "hello" tool'unu çağırt, cevap geldi mi bak
- Neden: Bağlantının gerçekten çalıştığının kanıtı — projenin en kritik adımı

**12. Docker'ı gerçekten çalıştırma**
- Ne: `docker-compose up` komutunu çalıştırıp Qdrant ve Postgres'i gerçekten ayağa kaldırmak
- Neden: Hafta 2'nin her adımı Qdrant'ın çalışıyor olmasına bağlı
- Nasıl: Proje klasöründe terminalde `docker-compose up`, sonra `localhost:6333/dashboard` kontrol

**13. Mentor'a kısa özet sunma**
- Ne: Yapılanları ve verilen kararları (Cline seçimi, Python backend, yerel embedding modeli) kısaca anlatıp onay almak
- Neden: Yanlış yöne zaman kaybetmemek için erken onay şart

---

## Hafta 2 — Gerçek Doküman Arama (RAG)

Not: Bu haftaya başlamadan önce 12. madde (Docker'ı çalıştırma) tamamlanmış olmalı.

**14. Doküman kaydetme fonksiyonu yazma (`index_document`)**
- Ne: `rag.py`'ye, bir metni alıp embed eden ve Qdrant'a kaydeden yeni bir fonksiyon eklemek
- Neden: Hafta 1'de sadece embed ettik ama hiçbir yere kaydetmedik, kaydetmezsek aramada bulacak bir şey olmaz
- Nasıl: `qdrant-client` ile bir koleksiyon oluşturup embed edilen vektörü oraya eklemek

**15. Örnek dokümanlar hazırlama**
- Ne: Test için birkaç kısa örnek kural metni
- Neden: Gerçek dokümana gerek yok, mekanizmayı kanıtlamak yeterli
- Nasıl: Python dosyasında birkaç string olarak yazılabilir

**16. Örnek dokümanları Qdrant'a kaydetme**
- Ne: 14. maddedeki fonksiyonu 15. maddedeki metinlerle çalıştırmak
- Neden: Artık aranabilir veri Qdrant'ta duracak
- Nasıl: Küçük bir test scripti çalıştırıp Qdrant dashboard'da veriyi kontrol etmek

**17. `search_context` adında yeni MCP tool yazma**
- Ne: Soruyu embed edip Qdrant'ta en yakın dokümanı bulan gerçek bir tool
- Neden: Cline'ın "dokümanlarda ara" diyebilmesi için
- Nasıl: `server.py`'ye `@mcp.tool()` ile yeni bir fonksiyon eklemek

**18. Cline üzerinden uçtan uca test**
- Ne: Cline'a örnek dokümanla ilgili soru sorup doğru sonucu görmek
- Neden: Tüm sistemin (embedding + Qdrant + MCP + Cline) birlikte çalıştığını kanıtlamak — Hafta 2'nin ana hedefi
- Nasıl: Cline sohbet kutusuna "search_context tool'unu kullanarak [örnek konu] hakkında bilgi bul" yazmak

---

## Hafta 3 — Giriş Kontrolü (Auth) + Kayıt Tutma (Audit)

**19. JWT nedir, giriş sistemi kavramı**
- Ne: JWT (JSON Web Token) — bir kullanıcının "giriş yapmış" olduğunu kanıtlayan, şifreli bir bilet gibi bir metin parçası
- Neden: Şu an herkes `search_context` tool'unu çağırabilir; sadece yetkili kullanıcıların kullanabilmesini istiyoruz
- Nasıl: Bir kullanıcı "giriş" yapınca ona bu bileti (token) vereceğiz, her istekte kontrol edeceğiz

**20. İki sabit rol tanımlama (admin / developer)**
- Ne: İki kullanıcı tipi — `admin` (dokümanları yönetebilir), `developer` (sadece soru sorabilir)
- Neden: Tam, karmaşık bir yetki sistemi yerine basit 2 rollü bir sistem MVP için yeterli
- Nasıl: JWT'nin içine "bu kişi admin mi developer mı" bilgisi gömülecek

**21. `auth.py` dosyasını yazma**
- Ne: Token üreten (`create_token`) ve token'ın geçerli olup olmadığını kontrol eden (`verify_token`) iki fonksiyon
- Neden: Bundan sonraki her adım bu iki fonksiyona dayanacak
- Nasıl: `python-jose` adlı bir kütüphane kullanılacak

**22. `search_context` tool'unu koruma altına alma**
- Ne: `search_context` tool'una, çağıran kişinin geçerli bir token'ı var mı kontrolü eklemek
- Neden: Token'sız/yanlış token'lı istekleri reddetmek
- Nasıl: Tool'a bir `token` parametresi eklenip, en başta doğrulanacak; geçersizse hata dönecek

**23. Geçersiz token ile test etme**
- Ne: Token olmadan veya bozuk bir token ile `search_context`'i çağırıp reddedildiğini görmek
- Neden: Güvenlik kontrolünün gerçekten çalıştığının kanıtı

**24. Audit log tablosu oluşturma**
- Ne: "Kim, ne zaman, ne sordu" bilgisinin saklanacağı bir Postgres tablosu
- Neden: Projenin "kurumsal" tarafının temeli — hiçbir sorgunun iz bırakmadan geçmemesi
- Nasıl: `audit.py` dosyası, `psycopg` kütüphanesiyle Postgres'e bağlanıp tabloyu oluşturacak

**25. Her sorguyu otomatik kaydetme**
- Ne: `search_context` her çağrıldığında, kim sorduğunu, neyi sorduğunu, hangi dokümanların döndüğünü otomatik olarak tabloya yazmak
- Neden: Manuel kayıt tutmak güvenilmez — sistemin kendisi kayıt tutmalı

**26. Audit kayıtlarını doğrulama**
- Ne: Birkaç soru sorduktan sonra Postgres'teki tabloyu kontrol edip kayıtların gerçekten oluştuğunu görmek
- Neden: Uçtan uca kanıt — Hafta 3'ün ana hedefi bu
