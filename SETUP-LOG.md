# Kurulum Günlüğü (Setup Log)

Bu dosya, projeyi sıfırdan kurarken yaptığımız adımların **gerçek, uygulanmış** kaydı. `WEEK1.md`'deki maddeler "ne/neden/nasıl" anlatıyor, bu dosya ise "biz tam olarak ne yaptık" diyor — yeni katılan biri bunu takip ederek aynı noktaya gelebilir.

---

## 1. Cline kurulumu
- VS Code → Extensions → "Cline" arandı, yayıncısı `saoudrizwan` olan eklenti kuruldu
- Cline hesabına kayıt olundu

## 2. Cline'ı test etme
- VS Code'da `Desktop/AI-Code-Platform` klasörü açıldı
- Cline paneli açıldı, şu soru soruldu: **"backend/mcp_server/server.py dosyasında ne var, açıkla"**
- Cline dosyayı doğru okudu ve açıkladı → Cline'ın proje dosyalarını okuyabildiği doğrulandı

## 3. `.gitignore` ve `requirements.txt` mantığı
- `venv` klasörü (kütüphanelerin kurulduğu yer) **GitHub'a gönderilmez** — hem çok büyük hem de başka bilgisayarda çalışmaz (yollar o bilgisayara özel)
- Bunun yerine `backend/requirements.txt` dosyasına hangi kütüphanelerin gerektiği yazılır
- Başka biri projeyi çektiğinde kendi `venv`'ini kurup `pip install -r requirements.txt` çalıştırır, aynı kütüphaneler onun bilgisayarına da kurulur
- `.env` dosyası da aynı sebeple (gizli bilgi/şifre içerecek) GitHub'a gitmez

## 4. Python ortamı kurulumu
Terminalde (`AI-Code-Platform` klasöründeyken):
```
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
```
Sonuç: `mcp` kütüphanesi başarıyla kuruldu.

## 5. Server'ı Cline'a MCP olarak tanıtma — TAMAMLANDI ✅
- Cline panelinde üstteki **MCP Servers** simgesine tıklandı (➕ işaretinin sağındaki, server/kutu görünümlü ikon)
- Açılan ekranda üç sekme var: **Marketplace** (hazır server'lar), **Remote Servers**, **Configure** (kendi yazdığımız server'ı eklediğimiz yer)
- **Configure** sekmesine geçilip **"Configure MCP Servers"** butonuna tıklandı, bu `cline_mcp_settings.json` dosyasını açtı
- Dosyanın içeriği şununla değiştirildi:
```json
{
  "mcpServers": {
    "ai-code-platform": {
      "command": "C:\\Users\\Bayar\\Desktop\\AI-Code-Platform\\backend\\venv\\Scripts\\python.exe",
      "args": ["C:\\Users\\Bayar\\Desktop\\AI-Code-Platform\\backend\\mcp_server\\server.py"]
    }
  }
}
```
- Kaydedildi (Ctrl+S), Cline'daki MCP Servers listesinde "ai-code-platform" yanında **yeşil nokta** çıktı (bağlandı)

### Doğrulama testi
Cline'ın sohbet kutusuna şu yazıldı:

> "hello tool'unu kullanarak bana 'Enes' ismiyle merhaba de"

Cline, `ai-code-platform` server'ındaki `hello` tool'unu `{"name": "Enes"}` parametresiyle çağırdı ve şu cevabı aldı:

> `Hello, Enes! The MCP server is connected.`

**Sonuç: Cline ↔ kendi yazdığımız kod arasındaki bağlantı kanıtlandı.** Hafta 1'in en kritik hedefi (madde 11) tamamlandı. Bundan sonraki hafta, `hello` yerine gerçek işler yapan tool'lar (doküman arama, kayıt tutma) yazılacak.

## 6. Embedding modeli kararı — TAMAMLANDI ✅
- İki seçenek değerlendirildi: yerel/ücretsiz model (sentence-transformers) vs OpenAI API (ücretli)
- **Karar: yerel model.** Sebep: para/API key derdi yok, staj için kurulumu basit, MVP için kalitesi yeterli
- `backend/requirements.txt`'e `sentence-transformers` eklendi, `pip install -r requirements.txt` ile kuruldu (~500 MB, PyTorch dahil)
- `backend/mcp_server/rag.py` oluşturuldu — `all-MiniLM-L6-v2` modelini kullanan bir `embed(text)` fonksiyonu içeriyor

### Doğrulama testi
Terminalde çalıştırıldı:
```
python mcp_server/rag.py
```
Çıktı:
```
Vector length: 384
First 5 num: [-0.034477267414331436, 0.031023245304822922, ...]
```
**Sonuç:** Model doğru çalışıyor, her metni 384 sayılık bir vektöre çeviriyor. Henüz Qdrant'a kaydetme/arama yapılmadı — sıradaki adım bu (Hafta 2 konusu).

## Not: Backend dili neden Python
E-postadaki "Backend Modu: Spring Rules, Java Coding Standards" cümlesi, platformun **desteklediği** proje türlerinden biri (Java/Spring projelerine kural önerebilme yeteneği) — platformun **kendi backend'inin** hangi dille yazılacağıyla ilgili değil. AI/RAG/MCP ekosisteminde endüstri standardı Python olduğu için (kütüphane olgunluğu, MCP SDK desteği), platformun kendi backend'i Python ile yazılıyor. Şirketler genelde ana sistemleri bir dilde (örn. Java), AI/RAG gibi özel servisleri ayrı bir dilde (Python) yazıp API ile bağlar — bu normal bir mimari. Kesinleştirmek için mentor'a teyit sorusu sorulması öneriliyor.
