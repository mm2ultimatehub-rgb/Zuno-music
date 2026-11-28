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

- YouTube Music üzerinden gerçek şarkı, albüm ve sanatçı kataloğu arama
- youtubei.js tabanlı çoklu istemci akışı çözümleme; kısa ömürlü ses bağlantılarını kalıcı katalog verisi olarak saklamama
- Android'de ZUNO'ya ait Media3 oynatım servisi, bildirim/ekran kilidi kontrolleri ve arka planda devam eden oynatma
- Android Media3 kuyruk, tekrar, karıştırma, ses seviyesi ve desteklenen cihazlarda bas güçlendirme
- Android'de Media3 indirme yöneticisiyle kalıcı çevrimdışı ses önbelleği; indirme durumu, duraklatma, devam ettirme ve kaldırma
- Cihazdan ses dosyası içe aktarma, yerel kütüphane ve gerçek ses oynatma
- Audius canlı kataloğunda arama ve desteklenen parçaları akış olarak oynatma
- Favoriler, çalma listeleri, dinleme geçmişi ve ayarlar için isteğe bağlı Supabase eşitlemesi
- GitHub Releases üzerinden gerçek sürüm denetimi ve [otomatik çoklu platform indirme sayfası](https://mm2ultimatehub-rgb.github.io/Zuno-music/download.html)

## Oynatma ve çevrimdışı kullanım

Android'de katalog ve akış çözümleme uygulamanın youtubei.js tabanlı istemci katmanında yapılır. Çözümlenen geçici HTTPS ses akışı, istek başlıklarıyla birlikte ZUNO'nun yerel Media3 foreground oynatıcısına verilir. Böylece WebView ekranı kapansa veya uygulama arka plana geçse bile oynatma Android medya servisi tarafından yönetilir.

YouTube Music çevrimdışı indirmeleri Media3 DownloadManager tarafından cihazın özel depolama alanına alınır. Aynı kararlı parça kimliği indirme önbelleği ile oynatma kaynağında kullanılır. İndirmeler ayrı MP3 dışa aktarma dosyaları değildir; ZUNO içinde çevrimdışı oynatılmak üzere saklanır. YouTube'un imzalı akış URL'leri süreli olduğundan, yeni indirme veya yeniden deneme başlatılırken taze akış çözülür.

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
