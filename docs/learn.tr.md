# PixelTrace ile bir pikselin izini sürmek

## Mülakatta nereden başlamalıyım?

“Sol üst köşesi (0, 0) olan 128 × 96 piksellik bir ekranım var. Ekran her satırı 128 bayt kabul ediyor. C programı ise satır başına 127 bayt ilerliyor. Bir piksel seçtiğimde aynı komutun iki farklı anda o adrese yazdığını gösterebiliyorum. Ardından satır genişliğinin okunduğu ana dönüp RAM'de tek bir kelimeyi değiştiriyorum. Aynı programın iki yürütmesini karşılaştırarak hatanın nedenini sınayabiliyorum.”

Aşağıdaki adresler ve olay numaraları depodaki `harbor.elf` için geçerli. Farklı bir derleyici aynı C satırını başka bir komut dizisine çevirebilir. Uygulama bu bilgileri dosyadan ve izden bulur.

## 1. Ekrandaki nokta hangi RAM baytı?

Görüntü 12.288 bayt. Her bayt, 256 renkli paletten bir renk seçiyor. Paletin RGB değerleri ayrıca tutulduğu için yatayda bir piksel ilerlemek RAM'de bir bayt ilerlemek demek.

```text
ekran_ofseti = y × 128 + x
             = 64 × 128 + 63
             = 8255 = 0x203F
RAM adresi   = framebuffer + ofset
             = 0x10000 + 0x203F = 0x1203F
```

Ekran okuyucusu hep 128 kullanıyor. Yazıcının formülü ise `kaynak_y × pitch + kaynak_x`. `pitch = 127` için iki farklı kaynak konumu aynı ofseti veriyor.

| Kaynak (x, y) | Yazma hesabı | Palet indeksi | Görünen renk |
| --- | --- | ---: | --- |
| (127, 64) | 64 × 127 + 127 = 8255 | 243 | Açık turkuaz, `#5FC9EB` |
| (0, 65) | 65 × 127 + 0 = 8255 | 241 | Koyu mavi, `#21458A` |
| (63, 64), doğru adım | 64 × 128 + 63 = 8255 | 228 | Mavi-mor, `#5262A5` |

Her satır 128 bayt yazıyor. Sonraki satır 127 bayt sonra başladığında bir bayt ortak oluyor. 96 satır arasındaki 95 sınırın her birinde bu oluyor. 12.288 yazma 12.193 farklı bayta dağılıyor. Son 95 bayta hiç dokunulmuyor. Buna rağmen iki son görüntü arasında 9.210 pikselin rengi değişiyor. Kaymış bir satırda çakışmaya katılmayan pikseller de başka renk alabilir.

## 2. C programı işlemciye nasıl ulaşıyor?

[Clang ve LLD komutlarını](../scripts/build_examples.py) izleyerek başla. Clang, `rv32i` ve `ilp32` hedefi için C ve başlangıç assembly kodunu derliyor. LLD, [linker betiğindeki](../firmware/link.ld) adreslere bölümleri yerleştirip `_start` sembolünü giriş olarak kullanıyor.

ELF bir dosya biçimi. Yükleyici dosyadaki program başlıklarını okuyor. Her `PT_LOAD` için dosyadaki baytları sanal adrese kopyalıyor ve bellekte daha büyük yer ayrılmışsa kalanı sıfırlıyor. Bu sayede görüntü belleği başlangıçta sıfır. Piksel geçmişinde ekranı temizleyen hayalî yazmalar yok.

Sembol tablosu `stride` için `0x8000`, `framebuffer` için `0x10000` adresini veriyor. `stride` dört bayta hizalı. Little-endian düzende 127 sayısı RAM'de `7F 00 00 00`, 128 ise `80 00 00 00` olarak görünüyor. RAM denetçisinde değeri `u32` olarak okuyup değiştirebilirsin.

DWARF ayrı bir soruyu yanıtlıyor. Derleyicinin ürettiği komut adresi, kaynak dosyanın hangi satırıyla ilişkili? Python aracı DWARF 4 satır programını okuyup başlangıcı dahil, sonu hariç PC aralıkları çıkarıyor. Aynı satır birden çok komutla ilişkili olabilir. Derleyici bazen bir komuta satır atamaz. Rust modülü ELF'in SHA-256 özetiyle haritayı kontrol ediyor. Eşleşme yoksa kullanıcı yalnızca assembly görüyor.

## 3. Tek bir komutun yolculuğu

PC, sıradaki komutun adresini taşır. Bu projede sıkıştırılmış komut yok. Normal akışta PC dört artar. Bir dal alınırsa veya bir atlama olursa hedef adres kullanılır. `x0` her zaman sıfır döndürür. Örneğin dönüşte `jalr zero, 0(ra)` komutu `ra` içindeki adrese gider ve yeni dönüş adresini `x0` üzerinden atar. `x0` hedefli bir yükleme ise yine belleğe erişir ve hata verebilir.

| Olay | PC | Gerçek komut | Etkisi |
| ---: | --- | --- | --- |
| 1 | `0x1000` | `auipc sp, 0x1f` | Yığın işaretçisini `0x20000` yapar. |
| 4 | `0x100C` | `jalr ra, 12(ra)` | `main` girişine gider ve `ra` içine `0x1010` yazar. |
| 5 | `0x1014` | `lui a0, 0x8` | `a0` içine `0x8000` koyar. |
| 6 | `0x1018` | `lw a0, 0(a0)` | `stride` değerini bir kez okur. C satırı 11. |
| 41.935 | `0x1058` | `sb a7, 0(a6)` | `0x1203F` adresindeki indeksi 0'dan 243'e değiştirir. |
| 41.945 | `0x1058` | `sb a7, 0(a6)` | Aynı baytı 243'ten 241'e değiştirir. |
| 61.938 | `0x1010` | `ebreak` | Geri alınabilir bir durma olayı üretir. |

Son yazmaya **Jump to write** ile git. `0x01180023` kelimesinin opcode alanı store ailesini, `funct3 = 0` ise tek baytlık `sb` işlemini seçiyor. `rs1 = x16 = a6` adresi, `rs2 = x17 = a7` ise veriyi tutuyor. İki parçadan birleştirilen S biçimli immediate sıfır. Sonuç olarak `a7` içindeki düşük sekiz bit `a6 + 0` adresine gidiyor.

Sarı satır geçmişteki komutu gösterdiği için `0x1058` yazıyor. Alt çubukta işlemcinin PC'si `0x105C`. Yazma uygulanmış durumda ve sıradaki komut bekliyor. **Back** ile önceki bayt 243'e, PC de `0x1058` adresine dönüyor. İkinci yazma artık görünür geçmişte yok. **Step** ile yeniden uygula.

## 4. Geçmişi tutmanın maliyeti ne?

Bir adımda değişebilecek register sayısı en fazla bir. Bir store en fazla dört bayt değiştiriyor. Eski PC, eski durma durumu, komut kelimesi, varsa eski register değeri ve bellek erişiminin adresi, genişliği, önceki ve sonraki baytları tek bir değişiklik kaydına sığıyor. Değer aynı kalsa bile erişim gerçekleştiği için bir yazma olayı var.

- **Bir adım geri** sabit maliyetli. Eski alanları geri koyup imleci bir azaltmak yeterli.
- **Piksel geçmişi** adres başına sıralı olay numaraları tutuyor. Geçerli zamana kadar olan kısmı ikili aramayla buluyoruz. Dört baytlık bir yazma kesiştiği her bayta ekleniyor.
- **Uzak bir ana atlama** için her 4.096 olayda bir kontrol noktası var. Yakın bir durumdan devam etmek mümkünse o kullanılıyor. Aksi halde RAM kopyası ve register'lar yüklenip en fazla 4.095 olay tekrar yürütülüyor. Gelecekteki indekslere ikinci kez ekleme yapılmıyor.
- **Bir dal açmak** daha pahalı. Yeni dal geçerli geçmişi, ilgili kontrol noktalarını ve indeksleri kopyalıyor. Sonra RAM yamasını ayrı bir kullanıcı olayı olarak kaydediyor. Bu olay da geri alınabiliyor.

[Ölçüm programında](../examples/measure.rs) ilk çalışmanın mantıksal iz boyutu 5.416.928 bayt çıktı. Tam geri almanın medyanı 119,9 µs, rastgele zamana gitmenin medyanı 26,5 µs idi. Bunlar bu bilgisayardaki yerel release çekirdeğinin ölçümleri. Tarayıcının çizim süresi ve tüm süreç belleği ayrıca değerlendirilir. [Ölçüm koşulları](architecture.md#native-measurement) hangi alanların hesaba girdiğini açıklıyor.

## 5. Yama neden bazen işe yaramıyor?

`volatile` nedeniyle C'deki `pitch = stride` ifadesi gerçekten RAM'e erişiyor. Döngü bundan sonra `pitch` ile ilerliyor. Derlenmiş örnekte satır sonundaki `add a2, a2, a0` komutu `a0` içindeki kopyayı kullanıyor. Altıncı olay tamamlandığında RAM'e 128 yazmak bu kopyayı değiştirmiyor.

**Find stride read** yüklemenin hemen sonuna gider. **Before load** ise beşinci olayın sonuna döner. Burada yamayı uygularsan deney dalının altıncı olayı kullanıcı yaması olur. `lw` bir olay sonra çalışır ve 128 okur. Orijinal dosya, C kaynağı ve ilk dal aynen kalır.

Bu deney son yazanı bulma ile hatanın nedenini sınama arasındaki farkı gösterir. Tek bir `sb` doğru adrese doğru baytı yazsa bile adresi hesaplayan döngü yanlış bir satır genişliği kullanabilir. İki yama zamanını denemek, yorumunu destekleyen karşılaştırmalı kanıt sağlar.

## Kendin çöz

1. **Adres hesabı.** `pitch = 126` için kaç farklı ekran baytının iki kez yazılacağını önce kâğıtta hesapla. Yamayı yüklemeden önce yap, sayıları karşılaştır ve örnek bir çakışma adresi bul.
2. **Aynı değerle iki yazma.** `repeat.elf` programını seç. (42, 17) için Watchpoint kur ve iki durak arasında devam et. İkinci yazmayı geri aldığında hangi alanlar değişiyor, hangileri aynı kalıyor?
3. **Görünürlük ve zaman.** Hatalı limanda (127, 95) pikselini seç. Ardından `stride` değerini 128 yaparak doğru dalı oluştur. İki dalda pikselin geçmişini ve RAM adresini karşılaştır. İlk dalda gördüğün rengi hangi işlem açıklıyor?
