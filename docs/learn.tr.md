# Aynı piksele iki yazma

`harbor.elf` açıkken (63, 64) pikselini seç. **Write history** bölümünde iki satır var. İkisinin de adresi `0x1058`. Aralarında on komut var.

```text
Olay     PC       Komut           RAM         Eski   Yeni
41935    0x1058   sb a7, 0(a6)    0x1203F       0    243
41945    0x1058   sb a7, 0(a6)    0x1203F     243    241
```

Burada iki ayrı adresle uğraşıyoruz. `0x1058`, döngüdeki komutun adresi. `0x1203F` ise komutun yazdığı bayt. Bir önceki rengi bulmak için PC tek başına yetmiyor. Hangi turdaki `sb` komutuna döneceğimizi olay numarası belirliyor.

## On komut önce ne oldu?

Her piksel bir bayt. Ekran soldan sağa, yukarıdan aşağıya taranıyor. Koordinatlar sıfırdan başlıyor.

```text
ofset = 64 × 128 + 63 = 8255 = 0x203F
adres = 0x10000 + 0x203F = 0x1203F
```

[C döngüsü](../firmware/harbor.c#L14-L21) her satırda kaynaktan 128 bayt okuyor. Hedefte ise bir sonraki satıra geçerken `row` değişkenine 127 ekliyor. 64. satırın sonu ile 65. satırın başı bu yüzden aynı yere denk geliyor.

| Kaynaktaki piksel | Hedef ofseti | Yazılan renk |
| --- | --- | --- |
| (127, 64) | 64 × 127 + 127 = 8255 | 243 · Açık turkuaz `#5FC9EB` |
| (0, 65) | 65 × 127 + 0 = 8255 | 241 · Koyu mavi `#21458A` |
| (63, 64), düzeltmeden sonra | 64 × 128 + 63 = 8255 | 228 · Mavi-mor `#5262A5` |

96 satırın arasında 95 sınır var. Her sınırda bir bayt iki kez yazılıyor. Böylece 12.288 yazma işlemi 12.193 farklı adrese dağılıyor. Son 95 bayta hiç dokunulmuyor. İki görüntüyü karşılaştırınca 9.210 piksel değişiyor çünkü kayma, satırın ortasındaki pikselleri de etkiliyor.

## Bir `sb` komutunu geri almak

İkinci kayıtta **Jump to write** seçeneğine bas. **Registers** panelinde `a6` ile `a7` değerlerine bak.

```text
0x1058    01180023    sb a7, 0(a6)
                      RAM[a6 + 0] ← a7 & 0xff
```

`0x01180023` içindeki `rs1` alanı `x16`'yı (`a6`), `rs2` alanı `x17`'yi (`a7`) seçer. S biçimindeki iki parçalı sabit burada sıfır. `funct3` de sıfır olduğu için işlemci yalnızca düşük sekiz biti yazar.

Sarı satırda `0x1058`, alttaki PC alanında ise `0x105C` görürsün. Sarı satır az önce çalıştı. PC sıradaki komutu gösteriyor.

**Back** ile RAM'deki 241 tekrar 243 olur, PC de `0x1058`'e döner. Geçmişte yalnızca ilk yazma görünür. **Step** aynı komutu yeniden çalıştırır. Olay sayısı yine iki olmalı. Üçüncü bir satır çıksaydı iz motoru eski kaydı yeniden oynatırken bir kopyasını daha eklemiş olurdu.

## RAM'de 128 yazarken fener neden hâlâ eğri?

Aynı değişikliği iki farklı anda yap. İkinci denemeye geçerken karşılaştırma ekranında **Original → Inspect** ile ilk çalışmaya dön.

| Değişiklik anı | İzlenecek yol | Sonuç |
| --- | --- | --- |
| Okumadan sonra | **Find stride read → RAM** | 0 piksel değişir. |
| Okumadan önce | **Find stride read → Before load** | 12.288 pikselin tamamı kaynak görüntüyle eşleşir. |

İki denemede de **Value** alanına `128` yazıp **Fork & run** düğmesine bas. Farkı anlamak için şu üç komuta bak.

```text
0x1014    lui  a0, 0x8       a0 = 0x8000
0x1018    lw   a0, 0(a0)     a0 = RAM'den okunan 32 bit değer
0x1068    add  a2, a2, a0    sonraki satırın başlangıcını hesapla
```

`a0` önce `stride` değişkeninin adresini, ardından değerini tutuyor. `lw` çalıştıktan sonra `0x8000` adresindeki baytları değiştirmek `a0`'ı etkilemiyor. C'de `volatile` olan değişken `stride`. Döngü boyunca kullanılan `pitch` ise okunan değerin yerel kopyası.

`stride` dört bayta hizalı. Little-endian bellekte 127'nin karşılığı `7F 00 00 00`, 128'inki `80 00 00 00`. **Before load** ile beşinci olayın sonuna dönersen deney dalında altıncı olay RAM yaması, yedinci olay `lw` olur. Orijinal dalda altıncı olay hâlâ `lw`.

## Bu adresler nereden geliyor?

[Clang ve LLD](../scripts/build_examples.py) C kodunu ve [başlangıç kodunu](../firmware/start.S) tek bir ELF dosyasında birleştiriyor. [Yükleyici](../core/elf.rs) her `PT_LOAD` segmentinin dosyadaki kısmını RAM'e kopyalayıp kalan alanı sıfırlıyor. Ekran belleği de bu sırada hazırlanıyor. Böylece piksel geçmişine bir temizleme döngüsü girmiyor.

ELF'in sembol tablosunda `framebuffer` için `0x10000`, `stride` için `0x8000` yazıyor. `0x1058` adresinin [harbor.c dosyasındaki 18. satıra](../firmware/harbor.c#L18) ait olduğunu ise DWARF satır tablosundan öğreniyoruz. Derleme aracı bu tabloyu PC aralıklarına çeviriyor. ELF'in SHA-256 özeti haritayla uyuşmazsa arayüz C satırı göstermiyor. Başka bir derleyici sürümünde adresler ve olay numaraları değişebilir.

Başlangıç kodu `sp`'yi `0x20000` yapıp `main`'i çağırıyor. `main` sonunda `jalr zero, 0(ra)`, `ra` içindeki `0x1010` adresine dönüyor. `zero`, `x0`'ın diğer adı. `jalr` normalde dönüş adresini hedef yazmaca kaydeder. `x0` yazılan değeri tutmadığı için burada yeni bir dönüş adresi saklanmıyor. Sıradaki `ebreak` emülatörü durduruyor.

## Geri sarma ne kadar bellek istiyor?

Her komutta 128 KiB RAM kopyalasaydık 61.938 olay için yalnızca RAM kopyaları yaklaşık 7,56 GiB tutardı. Oysa bu işlemcide bir komut en fazla bir genel amaçlı yazmacı veya dört bellek baytını değiştiriyor.

[İz motoru](../core/trace.rs) eski PC'yi, durma durumunu ve değişen alanları saklıyor. Bu yüzden tek adım geri gitmenin maliyeti program uzadıkça artmıyor. Her ekran baytının sıralı bir olay listesi var. İmlecin solunda kalan kayıtlar ikili aramayla bulunuyor.

Uzak bir zamana gitmek için her 4.096 olayda bir RAM ve yazmaçlar kaydediliyor. Bir kontrol noktasından başlarsak en fazla 4.095 olayı yeniden yürütmek yeterli. Yeni dal açmanın maliyeti daha yüksek. O ana kadarki kayıtlar, indeksler ve kontrol noktaları kopyalanıyor.

[Örnek ölçümde](architecture.md#native-measurement) iz 5.416.928 bayt tuttu. Yerel Rust derlemesinde tüm izi adım adım geri almanın medyanı 99,3 µs, rastgele bir ana gitmenin medyanı 24,3 µs çıktı. Bu süreler tarayıcıda yeniden çizimi kapsamıyor.

**Branches** ekranı her dalın canlı makinesiyle birlikte ayırdığı tampon kapasitesini gösterir. Bu yüzden oradaki değer, yalnızca kaydedilen olayların ve kullanılan kontrol noktalarının mantıksal boyutunu ölçen kıyaslamadan farklıdır. Bellek sınırları oturum başına ana dal dahil dört dal ve toplam 500.000 kayıt, dal başına ise 250.000 kayıttır.

## Üç küçük deney

1. `stride` değerini 126 yaparsan kaç adres iki kez yazılır? Önce ilk iki satırın adres aralıklarını kâğıda çiz. Sonra **Multiple writes** sayısıyla tahminini karşılaştır.
2. `repeat.elf` içindeki (42, 17) pikseline bir **Watchpoint** koy. İkinci durakta **Back**'e basınca renk aynı kaldığı halde hangi bilgiler değişiyor?
3. `harbor.elf` içinde (127, 95) pikselini seç. İlk çalışmada bu adrese hiç yazılmamış. Yine de ekranda bir renk görüyorsun. RAM'in ilk değeriyle paletin ilk rengini karşılaştır.
