# PixelTrace Arcade doğrulama raporu

15 Aralık 2026 · Windows x64 · `main` dalındaki `f3cb0c8` üzerine yapılan yerel değişiklikler

[Demo kaydı](media/PixelTrace.mp4) · [İzlenecek adımlar](demo.tr.md) · [Teknik açıklama](architecture.md) · [Kurulum](../README.md)

## Aşama sonuçları

Her satır o aşamanın sonundaki toplam test sayısını gösteriyor. Önceki aşamalardaki testler sonraki çalıştırmalara da dahil.

| Aşama | Rust | Çevrimdışı Playwright | Kapsam |
| --- | ---: | ---: | --- |
| A | 19/19 | 10/10 | EBREAK sınırı, komut değişikliği ve dar ekranda rehber |
| B | 19/19 | 13/13 | Arcade, ısı haritası, register geçişleri, yama zamanlaması |
| C ve temiz kurulum | 23/23 | 19/19 | ELF yükleme, dallar, kaynak ve olay sınırları, tekrar oynatma |

### A · Hataları yeniden üretme

- **EBREAK sonrası yama.** Yeni sınır testi düzeltme öncesinde çalışmayı bir olay erken bitirdi. Bu derlemede 61.170'ten itibaren 768 olay yürütüldüğünde işlemci 61.938'de duruyor ve son bayt 0 kalıyordu. Düzeltmeden sonra bir sonraki grup 61.939'daki yamayı oynatıp baytı 255 yapıyor. CPU yeni bir komut yürütmüyor. Yama CPU yazma sayacını ve watchpoint'i etkilemiyor. Testler duruşu çalıştırarak buluyor. 1, 767, 768, 769 ve 4.096 olaylık bütçeler, sınır komşuları, sıfır, bir ve iki yama tek seferlik yürütmeyle karşılaştırıldı. RAM, PC, register'lar, durma nedeni, imleç ve piksel geçmişleri eşleşti.
- **C satırı.** Önceki sürümde izden bulunan `sb` yerine `0x00000013` yazıldığında yeni assembly yanında hâlâ `harbor.c` satır 18 görünüyordu. Bu durum yeni testi düşürdü. Artık değişen komutta **Modified instruction** görünüyor. Eski yazma, yürütüldüğü sıradaki sözcüğü ve kaynak satırını koruyor. Özgün baytları geri yükleme, dal değiştirme, geri sarma, 1/2/4 bayt düzenlemeleri ve yalnızca `stride` verisini değiştirme doğrulandı. Harita yokken veya SHA-256 yanlışken assembly üzerinden okuma noktasına gidilebiliyor.
- **Mobil rehber.** Ekran görüntüsündeki aralıklı hata ilk yerel denemede oluşmadı. Rehber metni değiştiğinde çizim alanının yaklaşık 4,7 CSS pikseli kaydığını yeni bir testle yeniden ürettim. Dar ekranda rehbere sabit alan ayrıldı. Hem eski yüksek DPI senaryosu hem de çizim alanının konumunu karşılaştıran test geçti.

### B · Liman örneği

| Ölçüm | Gözlenen değer |
| --- | ---: |
| CPU yazması | 12.288 |
| Farklı hedef | 12.193 |
| Hiç yazılmamış / bir kez / birden fazla | 95 / 12.098 / 95 |
| (63, 64) pikseline yazılan değerler | 243 → 241 |
| Okuma öncesi yama ile değişen piksel | 9.210 |
| Okuma sonrası yama ile değişen piksel | 0 |

Erken yamada 12.288 baytın tamamı `programs/harbor.bin` ile eşleşti. Geç yamada RAM 128 olsa da işlemci önceden okuduğu 127 ile devam etti. `repeat.elf` aynı değerin iki yazmasını ayrı olaylar olarak kaydetti. Uygulama sayıları Rust izinden ve gerçek karelerden hesaplıyor. Karşılaştırmanın geçici dalları kapandığında kullanıcının dalı ve imleci korunuyor.

Playwright 1440 × 960 ve 390 × 844 ekranlarda arayüzü kullandı. Çevrimdışı oturumun sessiz H.264 kaydı 40,28 saniye, 1440 × 960 ve 25 kare/sn. Videonun tamamı çözüldü ve 12 kritik kare incelendi. Kayıtta işaretçi ve tıklama halkası tarayıcının gerçek giriş olaylarını gösteriyor.

### C · Programlar, dallar ve derleyici

- `tiles.elf` eşleşen haritayla ve haritasız çalıştı. Bozuk ve aşırı büyük girdiler önceki oturum korunarak reddedildi. Dosya sınırı 2 MiB, RAM 128 KiB, giriş kod bölümü en çok 16 KiB. Sembol tablosu ve 128 × 96 baytlık yazılabilir `framebuffer` gerekli.
- Ana dal dahil en çok dört dal, dal başına 250.000 olay ve oturum başına 500.000 olay sınırları doğrulandı. Adlandırma, karşılaştırma, yama öncesine dönme ve etkin dalı silme denendi. Silme işlemi WASM nesnesini serbest bırakıyor. WebAssembly belleği tarayıcıda yeniden kullanım için ayrılmış kalabilir. Dallar sayfa yenilenince veya yeni program yüklenince siliniyor.
- **Open → C editor** içinde ayrı [GCC ve Binutils arşivi](https://github.com/NoNamedCat/riscv-wasm-toolchain) kullanıldı. Bağımsız bir C döngüsünün derlendiği 4.768 baytlık ELF32 RISC-V dosyası ikinci WASM örneğinde 84 olayda EBREAK'e ulaştı. İlk 12 bayt `17, 21, 25, 29, 33, 37, 41, 45, 49, 53, 57, 61` oldu. İndirilen dosya ve arayüzde çalıştırılan program kontrol edildi. Hatalı C girdisi reddedildi. Tarayıcı testi boyunca HTTP isteği oluşmadı.
- Derleyici arşivi HTML ve proje ZIP'inden ayrı tutuluyor. SHA-256 ve kapsam [mimari belgesinde](architecture.md#optional-browser-compiler). Tarayıcı derlemesi sembol içeriyor. C satır haritası gerekiyorsa `npm run examples -- --source firmware/tiles.c` ile yerel Clang/LLD kullanılarak ELF ve JSON üretilebiliyor. Bu yol da denendi.

## Son denetimler

Node.js 24.18.0, Rust 1.100.1, `wasm32-unknown-unknown`, wasm-bindgen CLI 0.2.114, Clang ve LLD 22.1.5 kullanıldı.

| Komut | Sonuç |
| --- | --- |
| `npm ci` | Temiz kurulum geçti |
| `npm run examples` | Üç örnek ve satır haritaları yeniden üretildi |
| `cargo fmt --check` ve `cargo clippy --locked --all-targets -- -D warnings` | Geçti |
| `cargo test --locked` | 23 test geçti |
| `npm run wasm` | WASM ve JavaScript bağlantıları yeniden üretildi |
| `npm run check` ve `npm run build` | Geçti. Tek HTML ve statik site üretildi |
| `npm test` | Windows Chrome ve Playwright Chromium ile ayrı ayrı 19 test geçti |
| `npm run test:dev` | Vite geliştirme sunucusu ve Worker geçti |
| `npm run test:pages` | Yerel sunucuda `/pixeltrace/` alt dizini geçti |
| `npm run test:compiler` | Çevrimdışı derleme, indirme, yürütme ve geçersiz C kontrolü geçti |
| `npm run bench` | 61.938 olay ve 5.416.928 bayt mantıksal iz. Tam geri sarma medyanı 99,3 µs, rastgele konuma gitme medyanı 24,3 µs |
| `npm run demo` | H.264 MP4 üretildi |

Ölçümler yerel Rust çekirdeğinde 101 tam geri sarma ve 1.001 rastgele hedef üzerinden alındı. Tarayıcı çizimi, Worker mesajları ve ayrılmış boş bellek ölçüme dahil değil. Olay kimlikleri, makine adresleri ve süreler derlemeye ve donanıma göre değişebilir.

İki üretim derlemesinin `dist/PixelTrace.html` çıktısı aynıydı. Dosya 801.050 bayt. SHA-256 değeri `366da48f9cb7cda15ac93f26c44c8e9526caecc1f90e4b3b792b55ec91c7852f`.

Bu rapor yerel testleri kapsıyor. Linux sonuçları için [GitHub Actions kayıtlarına](https://github.com/mertey19/pixeltrace/actions/workflows/test.yml) bakabilirsin. Pages sitesi yerelde denendi. [Canlı dağıtım](../.github/workflows/pages.yml) yalnızca elle tetiklenir.

## Değişen ve eklenen 55 dosya

Aşağıdaki liste Git tarafından izlenen değişiklikleri ve yeni kaynak dosyalarını kapsar. `dist/` çıktıları, yerel araçlar ve ZIP Git kapsamı dışındadır.

```text
.gitattributes
.github/workflows/pages.yml
.github/workflows/test.yml
.gitignore
README.md
core/bridge.rs
core/elf.rs
core/trace.rs
core/trace_tests.rs
docs/architecture.md
docs/demo.tr.md
docs/images/comparison.png
docs/images/debugger.png
docs/images/history.png
docs/images/ram.png
docs/learn.tr.md
docs/linkedin.tr.md
docs/media/PixelTrace.mp4
docs/validation.tr.md
firmware/tiles.c
package.json
playwright.config.ts
programs/tiles.elf
programs/tiles.json
scripts/build_examples.py
scripts/check-compiler.mjs
scripts/portable.mjs
scripts/record-demo.mjs
scripts/smoke-pages.mjs
src/Branches.ts
src/Code.tsx
src/Compare.tsx
src/Editor.tsx
src/Guide.tsx
src/Identity.tsx
src/Inspector.tsx
src/Instruments.tsx
src/Screen.tsx
src/Timeline.tsx
src/Timing.tsx
src/Workspace.tsx
src/arcade.css
src/compiler.ts
src/debugger.css
src/layout.css
src/main.tsx
src/protocol.ts
src/wasm/pixeltrace.d.ts
src/wasm/pixeltrace.js
src/wasm/pixeltrace_bg.wasm
src/wasm/pixeltrace_bg.wasm.d.ts
src/worker.ts
src/workspace.css
tests/debugger.spec.ts
vite.config.ts
```
