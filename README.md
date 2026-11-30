# ZUNO Music

<p align="center">
  <img src="zuno-icon.svg" width="144" alt="ZUNO Music metallic waveform emblem">
</p>

ZUNO Music, telefon, tablet ve masaüstünde aynı özgün ZUNO arayüzünü kullanan çok platformlu bir müzik uygulamasıdır.

## İndirme merkezi

**[ZUNO Music'i indir — cihazına uygun en son sürüm](https://mm2ultimatehub-rgb.github.io/Zuno-music/download.html)**

İndirme sayfası cihaz türüne göre kararlı GitHub Release paketlerini listeler: Android APK, Windows EXE/MSI, macOS DMG/PKG ve Linux AppImage/DEB/RPM.

## Platformlar

- **Android:** Capacitor + Kotlin + AndroidX Media3
- **Windows, macOS ve Linux:** Tauri
- **Web/PWA:** sınırlı tarayıcı oynatımı ve yerel uygulamalardan ayrı web deneyimi

## Uygulama özellikleri

- YouTube Music üzerinden gerçek şarkı, albüm ve sanatçı kataloğu arama (tek çevrim içi müzik kaynağı)
- YouTube Music parçaları YouTube'un resmî, görünür oynatıcısında açılır
- Android'de içe aktarılan ve kullanma hakkına sahip olunan ses dosyaları için Media3 arka plan oynatımı, bildirim ve ekran kilidi kontrolleri
- Android Media3 kuyruk, tekrar, karıştırma, ses seviyesi ve desteklenen cihazlarda bas güçlendirme
- Cihazdan ses dosyası içe aktarma, yerel kütüphane ve gerçek ses oynatma
- Favoriler, çalma listeleri, dinleme geçmişi ve ayarlar için isteğe bağlı Supabase eşitlemesi
- GitHub Releases üzerinden gerçek sürüm denetimi ve [otomatik çoklu platform indirme sayfası](https://mm2ultimatehub-rgb.github.io/Zuno-music/download.html)

## Oynatma ve çevrimdışı kullanım

YouTube Music parçaları uygulamada YouTube'un resmî, görünür oynatıcısıyla oynatılır. YouTube içeriğinin ses/video bileşenlerini ayırma, arka planda gizli oynatma veya YouTube içeriğini çevrim dışı kopyalama özellikleri sunulmaz.

Android'de cihazdan ZUNO'ya içe aktardığın veya kullanma hakkına sahip olduğun ses dosyaları uygulamanın özel depolamasına alınır ve Media3 foreground servisiyle arka planda oynatılabilir. Bildirim ve kilit ekranı kontrolleri, Media3 kuyruğuna aktarılan bu yerel dosyaları yönetir. WebView kapanınca da Android servisi yerel dosyayı oynatmaya devam eder.

ZUNO Music'in çevrim içi müzik kataloğu YouTube Music'ten gelir. YouTube Music'in resmî çevrim dışı indirme özelliği YouTube Music uygulaması içinde çalışır; ZUNO MP3 dışa aktarma aracı değildir.

Cihazdan içe aktarılan dosyalar ve çevrimdışı ses önbelleği cihazda kalır; Supabase'e yüklenmez. Supabase yalnızca uygulama kütüphanesinin desteklenen metadata ve ayarlarını eşitler. Genel YouTube Music katalog araması Google hesabının kişisel beğenilerini veya özel çalma listelerini içermez.

## Üçüncü taraf kaynaklar

YouTube Music katalog entegrasyonunun yaklaşımı [noFAYZ/zuno](https://github.com/noFAYZ/zuno) projesinden Apache License 2.0 kapsamında uyarlanmıştır. Ayrıntılar için [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) ve [LICENSE](LICENSE) dosyalarına bak. ZUNO Music'in yerel Android Media3 oynatma, indirme ve önbellek katmanı bu depoda bağımsız olarak tutulur.

ZUNO Music, Google veya YouTube tarafından desteklenmez ya da onlarla bağlantılı değildir.

## Geliştirme

~~~bash
npm install
npm run dev
npm run lint
npm run build
~~~

### Android

~~~bash
npx cap add android
npx cap sync android
npm run android:debug
~~~

Release APK'lar GitHub Actions tarafından üretilir. İmzalı, mevcut kurulumun üzerine yüklenebilir yayınlar için Repository → Settings → Secrets and variables → Actions bölümünde şu dört secret tanımlı olmalıdır:

- ZUNO_KEYSTORE_BASE64
- ZUNO_KEYSTORE_PASSWORD
- ZUNO_KEY_ALIAS
- ZUNO_KEY_PASSWORD

Özel imzalama anahtarını kaynak koda veya depoya ekleme.

### Masaüstü

Rust ve platforma ait Tauri bağımlılıklarını kurduktan sonra:

~~~bash
npm run desktop:build
~~~

## Kimlik doğrulama yönlendirmesi

Android kayıt doğrulama ve şifre kurtarma bağlantıları zuno://auth/callback adresine döner. ZUNO Android müzik tanıma aktarımı zunomusic://import şemasını kullanır. İki uygulama farklı Android paket kimlikleriyle kurulur: ZUNO com.zuno.music, ZUNO Music com.mm2vault.zunomusic. Supabase Authentication → URL Configuration → Redirect URLs bölümüne gerekli yönlendirme adreslerini ekle. Supabase RLS ve Realtime kurulumu için [SUPABASE_SETUP.md](SUPABASE_SETUP.md) dosyasına bak.
