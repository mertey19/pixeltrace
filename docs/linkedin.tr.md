# LinkedIn paylaşım taslağı

Bir pikselin rengini hangi C satırı değiştirdi? Peki görüntünün iki farklı satırı aynı piksele yazdıysa bunu nasıl kanıtlarım?

Bu soruları araştırırken PixelTrace'i geliştirdim. Rust ile bir RV32I işlemci emülatörü yazdım, WebAssembly'ye derledim ve tarayıcıda çalışan bir hata ayıklayıcıya bağladım.

Demoda bir C programı gece limanı çiziyor. Ekran her satır için 128 bayt okurken program 127 bayt ilerliyor. Sonuçta deniz feneri yana yatıyor.

(63, 64) pikselini seçtiğimde aynı makine komutunun iki ayrı yürütmesini görüyorum. Aynı RAM adresine önce 243, sonra 241 yazılmış. DWARF satır bilgisinden C koduna dönüp satır genişliğinin okunduğu komutu bulabiliyorum.

En öğretici kısım yamanın zamanlamasıydı. İşlemci değeri okuduktan sonra RAM'i düzeltince görüntü hiç değişmedi. Bir komut geri gidip aynı yamayı yüklemeden önce uyguladığımda ise 12.288 pikselin tamamı kaynak görüntüyle birebir eşleşti.

Projede geri sarma için küçük değişiklik kayıtları ve periyodik kontrol noktaları kullandım. Rust testlerinde işlemciyi ve geçmişi, Playwright ile çevrimdışı tarayıcı akışını doğruladım.

Siz bu hatayı incelerken ilk olarak hangi adrese bir yazma watchpoint'i koyardınız?

#Rust #RISCV #WebAssembly #Debugging #BilgisayarMühendisliği
