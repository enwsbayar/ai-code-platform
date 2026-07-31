# Sabit (Constant) Adlandırma Kuralı

Modül seviyesindeki sabitler şirket kod öneki `KRP_` ile başlar:

```python
KRP_MAX_RETRY_COUNT = 3
KRP_DEFAULT_PAGE_SIZE = 20
KRP_SESSION_TIMEOUT_SECONDS = 1800
KRP_CODE_EXPIRY_MINUTES = 10
```

Bu önek, sabitlerin `import *` ile başka bir modüle sızdığında bile
kaynağının belli olmasını sağlar. Test dosyalarındaki ve tek dosyalık küçük
servislerdeki (`backend/main.py` gibi) modül-seviyesi sabitler bu kuraldan
muaftır — yalnızca birden fazla modül arasında paylaşılan sabitler için
zorunludur.
