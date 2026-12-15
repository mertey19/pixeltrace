# LinkedIn taslağı

RAM'de 127'yi 128 yaptım. Deniz feneri hâlâ eğriydi. Aynı değişikliği bir komut önce yaptığımda düzeldi.

PixelTrace için yazdığım C programı, 128 piksel genişliğindeki bir resmi satır satır kopyalıyor. Her satırda bir bayt eksik ilerlediği için bir sonraki satırın ilk pikseli öncekinin son pikselini eziyor.

Bu hatayı tek bir pikselden başlayarak izleyebilmek için Rust'ta bir RV32I emülatörü yazdım. WebAssembly sayesinde tarayıcıda bir piksele tıklayıp ona yazan komuta geri dönebiliyorum.

Geç yaptığım değişiklikte işlemci 127'yi zaten bir yazmaca almıştı. Okumadan hemen önce değiştirdiğimde ise 9.210 pikselin rengi değişti.

Denemek isterseniz liman örneğindeki (63, 64) pikselinden başlayın.

https://github.com/mertey19/pixeltrace
