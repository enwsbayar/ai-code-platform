# Hafta 1 — Adım Adım (Ne / Neden / Nasıl)

Genel resim: Cline'a (VS Code'daki AI asistan) ekstra yetenekler ekliyoruz — şirket dokümanlarına bakabilsin, kim ne sordu kaydedebilsin, sadece yetkili kişiler kullanabilsin. Bu hafta sadece temel kurulumu ve "bağlantının çalıştığını kanıtlamayı" hedefliyoruz.

---

**1. Cline kurulumu**
- **Ne:** VS Code içine kurulan bir eklenti. Yan tarafta bir sohbet penceresi açılıyor, ona "şunu yap" diyorsun, o da kodunu okuyup değişiklik yapıyor.
- **Neden:** Tüm projemiz bu aracın üzerine kurulacak.
- **Nasıl:** VS Code'u aç → sol kenardaki kare/blok simgesine tıkla (Extensions) → arama kutusuna "Cline" yaz → Install'a bas.

**2. Örnek bir proje üzerinde deneme**
- **Ne:** Cline'ı gerçek bir kod projesinde kullanıp nasıl çalıştığını görmek.
- **Neden:** Aracı tanımadan üzerine bir şey inşa edemeyiz.
- **Nasıl:** Küçük bir GitHub projesi indir (clone), VS Code ile aç, Cline penceresini aç, "bu projede X ne işe yarıyor" gibi basit bir şey sor, ne yaptığını izle.

**3. MCP nedir, "merhaba dünya" MCP server**
- **Ne:** MCP, Cline gibi araçların dış servislere bağlanmasını sağlayan bir kural seti. "Cline, şu adresteki programı da dinle, oradan bilgi al" demeye yarıyor.
- **Neden:** Bizim yapacağımız "dokümanlarda arama yap", "kim sordu kaydet" gibi işler ayrı bir programda (bizim yazdığımız MCP server) çalışacak, Cline ona bağlanıp cevap alacak.
- **Nasıl:** Önce çok basit, sadece "merhaba dünya" yazan birkaç satırlık bir MCP server yazıp Cline'a tanıtacağız — asıl işi yapmadan önce bağlantının çalıştığını görmek için. (Bu dosya `backend/mcp_server/server.py` içinde zaten hazır.)

**4. Docker ve docker-compose**
- **Ne:** Docker, bilgisayarında küçük, izole "kutucuk programlar" (container) çalıştırmanı sağlıyor. docker-compose ise birden fazla kutucuğu (bizde: Qdrant + Postgres) tek komutla açmaya yarıyor.
- **Neden:** Qdrant ve Postgres'i elle kurup uğraşmak yerine, hazır halde indirip anında çalıştırıyoruz.
- **Nasıl:** docker.com'dan Docker Desktop'ı indir kur → proje klasöründeki terminalde `docker-compose up` yaz, Enter'a bas.

**5. Qdrant nedir**
- **Ne:** "Vektör veritabanı." Normal arama kelime eşleştirir, Qdrant ise anlamca yakın şeyleri bulur (örnek: "güvenlik kuralı" diye arasan, dokümanda "security policy" yazsa bile bulur).
- **Neden:** Şirket dokümanlarını buraya koyacağız, Cline soru sorunca buradan ilgili parçayı çekeceğiz.

**6. Postgres nedir**
- **Ne:** Excel tablosuna benzeyen, satır-sütun tutan klasik bir veritabanı.
- **Neden:** "Kim, ne zaman, ne sordu" kaydını (audit log) burada tutacağız.

**7. Python sanal ortam (venv)**
- **Ne:** Bu proje için ayrı, temiz bir Python kutusu — başka projelerle kütüphaneler karışmasın diye.
- **Nasıl:** `backend` klasöründe terminalde `python -m venv venv` → sonra `venv\Scripts\activate` (Windows) → sonra `pip install -r requirements.txt`.

**8. server.py'yi çalıştırma**
- **Ne:** Bizim yazdığımız MCP server'ın kendisi (`backend/mcp_server/server.py`).
- **Neden:** Şu an sadece "hello" diyen tek bir yetenek var — asıl amaç, server'ın ayağa kalkıp kalkmadığını görmek.

**9. Embedding modeli kararı**
- **Ne:** Embedding = bir metni bilgisayarın anlayacağı bir sayı dizisine çevirmek. Qdrant aramaları bu sayılar üzerinden yapıyor.
- **Neden karar gerekli:** İki seçenek var — (a) bilgisayarında ücretsiz çalışan bir model, (b) OpenAI'ın ücretli ama daha kaliteli servisi.
- **Öneri:** Başta ücretsiz olanı (sentence-transformers) seçin — para/API key derdi olmadan çalışır, MVP için yeterli. (Bu karar asıl olarak Hafta 2'de lazım olacak, şimdiden düşünmeye başlayın.)

**10. .env dosyası**
- **Ne:** Şifre/API key gibi gizli bilgileri kod içine yazmak yerine ayrı bir dosyada tutmak.
- **Neden:** Güvenlik — GitHub'a yanlışlıkla şifre yüklememek için (bu dosya `.gitignore`'da, yani GitHub'a gitmiyor).

**11. Cline'ın bizim aracı görebildiğini test etmek**
- **Ne:** Cline'a "bu MCP server'da `hello` diye bir yetenek var" dedikten sonra, Cline'ın onu gerçekten sohbet sırasında çağırabildiğini denemek.
- **Neden:** Bağlantının gerçekten çalıştığının kanıtı — projenin en kritik adımı bu.
