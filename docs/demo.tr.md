# PixelTrace için 40 saniyelik çekim akışı

Kayda başlamadan önce `dist/PixelTrace.html` dosyasını aç. `harbor.elf` seçili kalsın ve sol altta EBREAK görünmesini bekle. Tarayıcıyı mümkünse 1440 × 960 boyutunda, yüzde 100 yakınlaştırmada kullan. Açık bir breakpoint veya watchpoint varsa kaldır. Bu akışta hız için rehbersiz kontroller kullanılıyor. **Guided demo** aynı adımları ekranda da anlatıyor.

| Süre | Ekranda yapılacak işlem | Seslendirme |
| --- | --- | --- |
| 00–05 sn | Kaymış feneri göster. (63, 64) üzerindeki sarı işarete tıkla. | “Bu bozuk görüntüde tek bir pikselin geçmişine bakıyorum.” |
| 05–11 sn | İki olayın PC değerlerini ve renklerini işaret et. Son satırdaki **Jump to write** düğmesine bas. | “Aynı komut aynı adrese iki kere yazmış. İlk değer 243, son değer 241.” |
| 11–16 sn | Sarı `sb` komutunu ve `harbor.c` dosyasının 18. satırını göster. **Back** ve **Step** yap. | “Bir adım geri gidince önceki renk ve işlemci durumu geri geliyor.” |
| 16–22 sn | **Find stride read** düğmesine bas. `lw` ve `pitch = stride` görünürken kısa süre dur. | “Satır genişliği bir kez okunuyor. Ekran 128 bayt beklerken program 127 kullanıyor.” |
| 22–29 sn | **Before load** ile geri dön. RAM bölümünde **Value** alanını seç, 128 yaz. | “Okumadan hemen önce RAM'deki sayıyı değiştiriyorum.” |
| 29–34 sn | **Fork & run** düğmesine bas. İki kare yan yana gelince bekle. | “Aynı ELF yeni bir dalda çalışıyor. İlk sonuç da burada.” |
| 34–40 sn | Sağdaki dik feneri ve sıfır çakışmayı göster. **Pixel diff** katmanını açıp kapat. | “95 çakışma ortadan kalktı. İki görüntüde 9.210 pikselin rengi farklı.” |

İkinci bir çekimde **Before load** adımını atla. **Find stride read** sonrasında doğrudan **RAM** panelini aç ve 128 ile **Fork & run** yap. Yeni dalda RAM değiştiği halde iki görüntü arasındaki fark sıfır kalmalı. İlk deneye dönmek için **Original** altındaki **Inspect** düğmesini kullan.

## Playwright ile kaydedilen kareler

`npm run build` ve ardından `npm test` çalıştırıldığında bu görüntüler gerçek uygulamadan yeniden alınır.

### İlk kare

![İlk açılış ve bozuk liman](images/debugger.png)

### İkinci yazmaya atlama

![Aynı adrese yazan iki ayrı olay ve C satırı](images/history.png)

### Yüklemenin hemen öncesi

![RAM'deki 127 ve çalışmayı bekleyen lw komutu](images/ram.png)

### İki dal

![Hatalı ve doğru kareler ile yazma sayıları](images/comparison.png)
