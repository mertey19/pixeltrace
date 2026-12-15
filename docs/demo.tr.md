# Liman örneği

[Ekran kaydı](media/PixelTrace.mp4) · [Komutlar ve bellek adresleri](learn.tr.md)

`npm run dev` ile uygulamayı başlat veya `npm run build` sonrasında `dist/PixelTrace.html` dosyasını aç. `harbor.elf` çalışmayı `EBREAK` ile bitirince görüntünün tamamı ekranda kalır.

## Aynı adrese iki yazma

**(63, 64)** pikselini seç. [Yazma geçmişinde](images/debugger.png) aynı `sb` komutunun önce 243, sonra 241 yazdığı iki kayıt var. İkinci kayda tıklayınca [C ve assembly panelleri](images/history.png) ilgili satırlara gider.

**Back** ile ikinci yazmayı geri al. Piksel yeniden açık mavi olur. Yazmaçlar değişmez. **Step** ile aynı komutu yeniden çalıştır.

## Satır uzunluğunu düzeltme

**Find stride read → Before load** ile işlemcinin satır uzunluğunu okuduğu komuttan hemen önce dur. [RAM panelinde](images/ram.png) 127'yi 128 yap ve **Fork & run** düğmesine bas. [Karşılaştırmada](images/comparison.png) düzelen feneri sağda, yeni dalın RAM değişikliğini görüntünün altında görebilirsin.

**Pixel diff** iki karede rengi değişen 9.210 pikseli işaretler. **Debugger → Patch before vs after** ile aynı yamayı okumadan önce ve sonra dene. İkinci durumda işlemci 127'yi çoktan `a0` yazmacına almıştır.

## Başka bir program açma

**Open → Open ELF** ile [tiles.elf](../programs/tiles.elf) dosyasını seç. C satırlarını izlemek için yanına [tiles.json](../programs/tiles.json) dosyasını ekle. Yeni program yüklendiğinde açık deney dalları silinir. [Kendi C programını derleme adımları](../README.md#compile-c-locally) ana README'de.
