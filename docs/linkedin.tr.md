# LinkedIn taslağı

RAM'deki 127'yi 128 yaptım. Deniz feneri hâlâ eğriydi.

Aynı değişikliği bir komut önce yapınca görüntü düzeldi.

PixelTrace için hazırladığım örnekte bir C programı, 128 piksel genişliğindeki bir resmi belleğe kopyalıyor. Satır başına 127 bayt ilerlediği için her satırın son pikselinin üzerine bir sonraki satırın ilk pikseli geliyor.

İki deneme arasındaki tek fark, işlemcinin o sayıyı ne zaman okuduğu. İlkinde 127 çoktan bir yazmaca kopyalanmıştı. Döngü her satırda o kopyayı kullanıyordu.

Bu anı tarayıcıda inceleyebilmek için Rust'ta bir RISC-V emülatörü yazıp WebAssembly'ye derledim. Görüntüde bir piksele tıklayınca o adrese yazan komutları ve karşılık gelen C satırını görebiliyorum. Bir komut geri gidip RAM'i değiştirince de iki çalışmayı yan yana karşılaştırabiliyorum.

Kodu denemek isteyenler için örnekteki piksel (63, 64). Yazma geçmişinde aynı adresi iki kez göreceksiniz.

https://github.com/mertey19/pixeltrace
