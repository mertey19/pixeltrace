# Bir komutun değiştirdiği deniz feneri

[Kaydı izle](media/PixelTrace.mp4) veya `dist/PixelTrace.html` dosyasını Chrome'da aç. `harbor.elf` durduğunda sol altta EBREAK görünür.

| Süre | Uygulamada dene | Neye bakmalı |
| --- | --- | --- |
| 0–6 sn | **Guided demo** ile (63, 64) pikselini seç. | Geçmişte iki ayrı yazma var. Aynı adrese önce 243, sonra 241 yazılıyor. |
| 6–10 sn | **Write heatmap** görünümünü açıp kapat. | 95 piksele birden çok kez yazılmış. 95 piksele hiç yazılmamış. |
| 10–18 sn | İkinci yazmaya tıkla. **Back**, ardından **Step** kullan. | Soldaki C satırı ve sağdaki `sb` komutu aynı yazmayı gösteriyor. Geri alırken büyüteçte renk değişiyor. |
| 18–26 sn | **Find stride read** ve **Before load** ile okumadan hemen önce dur. RAM'deki 127'yi 128 yap. | İşlemci satır başına kaç bayt ilerleyeceğini burada okuyor. |
| 26–34 sn | **Fork & run** ile deneyi çalıştırıp **Pixel diff** görünümünü aç. | Yeni karede 12.288 pikselin her birine tam bir kez yazılmış. İki karede 9.210 piksel farklı. |
| 34–41 sn | **Debugger** üzerinden **Patch before vs after** düğmesine bas. | İki denemede de RAM artık 128. Geç yamada işlemci 127'yi çoktan okuduğundan hiçbir piksel değişmiyor. |

Kayıt komutları için ana [README](../README.md) dosyasına bak. Kaydı üreten [Playwright betiği](../scripts/record-demo.mjs) gerçek işaretçi hareketlerini ve tıklamaları kayda ekler. Uygulama çevrimdışı çalışır.

[İlk kare](images/debugger.png) · [Yazma geçmişi](images/history.png) · [RAM](images/ram.png) · [Karşılaştırma](images/comparison.png)

## Kendi programını denemek için

**Open → Open ELF** ekranından `programs/tiles.elf` ve isteğe bağlı olarak `programs/tiles.json` seç. Bu örnek 128 × 96 baytlık bir dama deseni çizer. Harita olmadan komutlar assembly görünümünde izlenebilir.

Tarayıcıda C yazmak için **Open → C editor** ekranında `riscv-wasm-toolchain.tar.gz` arşivini seç. Açmadan kullanabilirsin. **Compile C** tamamlandığında **Save ELF** dosyayı indirir, **Run ELF** geçerli oturumun yerine derlenen programı yükler. Derleyicinin bu sürümü C satır haritası üretmiyor. Harita için yerel Clang ve LLD yolunu kullan.

Zaman çizgisindeki **Branches** düğmesiyle iki deneyi karşılaştırabilirsin. Sayfayı yenilediğinde veya başka bir ELF yüklediğinde deneyler silinir.
