# 40 saniyede PixelTrace

`dist/PixelTrace.html` dosyasını aç. Kayıt `harbor.elf` çalışıp sol altta `EBREAK` göründüğünde başlasın. İlk karede fener, yazma geçmişi ve kod aynı anda görünsün.

| Süre | Ekranda | Seslendirme |
| --- | --- | --- |
| 0–5 sn | Eğik fenerden sarı işarete gel. (63, 64) pikseline tıkla. | Fenerin neden eğildiğini şu tek pikselden bulabiliriz. |
| 5–11 sn | İki satırda da `0x1058` adresini göster. İkinci satırda **Jump to write**'a bas. | Aynı komut buraya iki kez yazmış. Önce açık mavi, sonra koyu mavi. |
| 11–16 sn | `harbor.c` dosyasında 18. satır vurgulanınca **Back**, ardından **Step**'e bas. | Bir adım geri gidince ilk renk geri geliyor. |
| 16–22 sn | **Find stride read** ile `lw` komutuna geç. İmleci `pitch = stride` üzerinde tut. | Resim 128 piksel genişliğinde ama program her satırda 127 bayt ilerliyor. |
| 22–29 sn | **Before load**'a bas. RAM'deki **Value** alanına `128` yaz. | İşlemci bu sayıyı yalnızca bir kez okuyor. Okumadan hemen önce değiştiriyorum. |
| 29–34 sn | **Fork & run**'a bas. İki kare gelince imleci resimlerin dışına taşı. | Solda ilk çalışma var. Sağda aynı program, bu kez 128'le çalıştı. |
| 34–40 sn | **Multiple writes** değerlerini göster. **Pixel diff**'i açıp kapat ve iki fener görünürken bitir. | Artık her piksele bir kez yazılıyor. İki resim arasında 9.210 piksel farklı. |

## İkinci çekim için

**Original → Inspect** ile ilk çalışmaya dön. **Find stride read** sonrasında doğrudan **RAM**'i aç. Yine 128 yazıp çalıştır. İki tarafta da fener eğri kalacak. Bu kez 127 zaten `a0` yazmacında.

## Kayıt referansları

[İlk kare](images/debugger.png) · [İki yazma](images/history.png) · [Okumadan hemen önce](images/ram.png) · [Karşılaştırma](images/comparison.png)

Görüntüleri güncellemek için `npm run build` ve ardından `npm test` çalıştır.
