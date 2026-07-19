# Plan — Yapılacaklar

Bu dosya, projenin haftalara bölünmüş görev listesi. Her madde: **Ne / Neden / Nasıl**. Bir madde tamamlanınca **silinmez**, sadece durumu ✅ olarak işaretlenir. Gerçekte ne yapıldığının ayrıntılı kaydı için [SETUP-LOG.md](SETUP-LOG.md)'ye bak.

---

## Hafta 1 — Kurulum + Temel

**1. Cline kurulumu**
- Ne: VS Code'a kurulan AI asistan eklentisi
- Neden: Tüm proje bunun üzerine kurulacak
- Nasıl: Extensions → "Cline" ara → Install
- Durum: ✅ Yapıldı

**2. Örnek proje üzerinde deneme**
- Ne: Cline'ı gerçek bir projede deneyip nasıl çalıştığını görmek
- Neden: Aracı tanımadan üzerine bir şey inşa edemeyiz
- Nasıl: Bir proje aç, Cline'a basit bir soru sor
- Durum: ✅ Yapıldı

**3. MCP nedir, "hello world" MCP server**
- Ne: Cline'ın dış servislere bağlanmasını sağlayan protokol
- Neden: Bizim yazacağımız işler (arama, kayıt) ayrı bir programda çalışıp Cline'a bağlanacak
- Nasıl: Basit bir "hello" tool'u yazıp Cline'a tanıtmak
- Durum: ✅ Yapıldı

**4. Docker ve docker-compose (kavram)**
- Ne: İzole "kutucuk programlar" çalıştırma aracı
- Neden: Qdrant ve Postgres'i elle kurmak yerine hazır indirip çalıştırmak için
- Nasıl: Docker Desktop kur, `docker-compose.yml` dosyası hazırla
- Durum: ✅ Yapıldı (dosya hazır)

**5. Qdrant nedir**
- Ne: Anlamca yakın metinleri bulan vektör veritabanı
- Neden: Şirket dokümanlarını burada arayacağız
- Durum: ✅ Anlatıldı

**6. Postgres nedir**
- Ne: Klasik satır-sütun veritabanı
- Neden: "Kim ne sordu" kaydını burada tutacağız
- Durum: ✅ Anlatıldı

**7. Python sanal ortam (venv)**
- Ne: Bu proje için ayrı, temiz kütüphane kutusu
- Nasıl: `python -m venv venv` → `venv\Scripts\activate` → `pip install -r requirements.txt`
- Durum: ✅ Yapıldı

**8. server.py'yi çalıştırma**
- Ne: Yazdığımız MCP server'ın kendisi
- Neden: Server'ın ayakta durduğunu görmek
- Durum: ✅ Yapıldı (Cline üzerinden dolaylı)

**9. Embedding modeli kararı**
- Ne: Metni sayıya çeviren model seçimi
- Neden: Qdrant aramaları bu sayılar üzerinden çalışıyor
- Karar: Yerel/ücretsiz model (sentence-transformers)
- Durum: ✅ Yapıldı ve test edildi (384 sayılık vektör)

**10. .env dosyası**
- Ne: Şifre/API key gibi gizli bilgileri ayrı, GitHub'a gitmeyen bir dosyada tutmak
- Neden: Güvenlik
- Durum: ⬜ Henüz gerek yok (gizli bilgi yok)

**11. Cline'ın bizim aracı görebildiğini test etmek**
- Ne: Cline'a "hello" tool'unu çağırt, cevap geldi mi bak
- Neden: Bağlantının gerçekten çalıştığının kanıtı — projenin en kritik adımı
- Durum: ✅ Yapıldı, test edildi

**12. Docker'ı gerçekten çalıştırma**
- Ne: `docker-compose up` komutunu çalıştırıp Qdrant ve Postgres'i gerçekten ayağa kaldırmak
- Neden: Hafta 2'nin her adımı Qdrant'ın çalışıyor olmasına bağlı
- Nasıl: Proje klasöründe terminalde `docker-compose up`, sonra `localhost:6333/dashboard` kontrol
- Durum: ⬜ Henüz yapılmadı

**13. Mentor'a kısa özet sunma**
- Ne: Yapılanları ve verilen kararları (Cline seçimi, Python backend, yerel embedding modeli) kısaca anlatıp onay almak
- Neden: Yanlış yöne zaman kaybetmemek için erken onay şart
- Durum: ⬜ Henüz yapılmadı

---

## Hafta 2 — Gerçek Doküman Arama (RAG)

Not: Bu haftaya başlamadan önce 12. madde (Docker'ı çalıştırma) tamamlanmış olmalı.

**14. Doküman kaydetme fonksiyonu yazma (`index_document`)**
- Ne: `rag.py`'ye, bir metni alıp embed eden ve Qdrant'a kaydeden yeni bir fonksiyon eklemek
- Neden: Hafta 1'de sadece embed ettik ama hiçbir yere kaydetmedik, kaydetmezsek aramada bulacak bir şey olmaz
- Nasıl: `qdrant-client` ile bir koleksiyon oluşturup embed edilen vektörü oraya eklemek
- Durum: ⬜ Henüz yapılmadı

**15. Örnek dokümanlar hazırlama**
- Ne: Test için birkaç kısa örnek kural metni
- Neden: Gerçek dokümana gerek yok, mekanizmayı kanıtlamak yeterli
- Nasıl: Python dosyasında birkaç string olarak yazılabilir
- Durum: ⬜ Henüz yapılmadı

**16. Örnek dokümanları Qdrant'a kaydetme**
- Ne: 14. maddedeki fonksiyonu 15. maddedeki metinlerle çalıştırmak
- Neden: Artık aranabilir veri Qdrant'ta duracak
- Nasıl: Küçük bir test scripti çalıştırıp Qdrant dashboard'da veriyi kontrol etmek
- Durum: ⬜ Henüz yapılmadı

**17. `search_context` adında yeni MCP tool yazma**
- Ne: Soruyu embed edip Qdrant'ta en yakın dokümanı bulan gerçek bir tool
- Neden: Cline'ın "dokümanlarda ara" diyebilmesi için
- Nasıl: `server.py`'ye `@mcp.tool()` ile yeni bir fonksiyon eklemek
- Durum: ⬜ Henüz yapılmadı

**18. Cline üzerinden uçtan uca test**
- Ne: Cline'a örnek dokümanla ilgili soru sorup doğru sonucu görmek
- Neden: Tüm sistemin (embedding + Qdrant + MCP + Cline) birlikte çalıştığını kanıtlamak — Hafta 2'nin ana hedefi
- Nasıl: Cline sohbet kutusuna "search_context tool'unu kullanarak [örnek konu] hakkında bilgi bul" yazmak
- Durum: ⬜ Henüz yapılmadı
