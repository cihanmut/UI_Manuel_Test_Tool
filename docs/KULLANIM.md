# UI Denetçisi — Kullanım Kılavuzu

Bu araç `urller.txt`'deki sayfaları sizin kullanıcınızla açar. Her sayfayı birkaç ekran boyutunda, Chrome'da ve Edge'de tarar. Bulduğu hataları kırmızı kutulu ekran görüntüleriyle bir HTML raporda gösterir. Sayfalarda hiçbir butona tıklamaz ve form göndermez, yani salt okunurdur.

---

## 1. Kurulum (bir kez)

1. **Node.js 20 veya üstünü** kurun. Kurulduğunu görmek için terminalde `node -v` yazın; `v20...` ya da daha yeni bir sürüm görünmeli.
2. **Google Chrome** kurulu olmalı. Microsoft Edge isteğe bağlı: kurulu değilse atlanır ve uyarı verilir. Araç tarayıcı indirmez, bilgisayardakini kullanır.
3. Proje klasöründe terminal açıp bir kez şunu çalıştırın:
   ```
   npm install
   ```

---

## 2. Ayar dosyalarını hazırlama (bir kez)

Proje kökünde (`package.json`'ın yanında) üç dosya gerekir.

### 2.1 `ayarlar.yaml`: ürünler ve adresler

Bu dosyada zorunlu olan tek alan `urunler`. Diğer bütün alanların varsayılanı var. En küçük örnek:

```yaml
urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
    test: https://<şeffaflık test adresi>
```

- **`test` adresi yoksa ürün test ortamında taranmaz**, atlanır. Araç canlıya kendiliğinden geçmez.
- Giriş sayfası otomatik bulunamazsa alanları elle verin:
  ```yaml
  urunler:
    seffaflik:
      canli: https://seffaflik.epias.com.tr
      test: https://<test adresi>
      giris:
        adres: https://<giriş sayfası>
        kullanici_alani: "#username"
        sifre_alani: "#password"
        basari_isareti: "<girişten sonra görünen bir öğenin seçicisi>"
  ```
- Sık kullanılan diğer ayarlar:

  | Ayar | Varsayılan | Ne işe yarar |
  | --- | --- | --- |
  | `ekranlar` | `[1920x1080, 1536x864@1.25, 1366x768, 1280x720]` | Taranan ekran boyutları |
  | `tarayicilar` | `[chrome, msedge]` | Kullanılacak tarayıcılar |
  | `edge_ekranlari` | `[1920x1080, 1366x768]` | Edge'in çalıştığı ekranlar |
  | `paralel` | `4` | Aynı anda açılan sayfa sayısı (canlıda en fazla 2) |
  | `yok_sayilacak_hatalar` | `[favicon.ico]` | Bu metni içeren konsol ya da ağ hataları raporlanmaz |
  | `kapali_kontroller` | `[]` | Kapatılan kontrollerin adları, ör. `[kirpik-metin]` |
  | `engelli_adresler` | `[]` | Listede bulunursa çalışma hiç başlamaz, ör. `["/admin"]` |

- Bir sekmeye geçmeden ya da bir seçim yapmadan görünmeyen içerik varsa, o sayfa için ön adım tanımlayın. Ön adım olarak sadece tıklama ve seçim yazılabilir. Hedefinde "kaydet", "onayla", "sil", "gönder" ya da "iptal" geçen adımlar reddedilir.
  ```yaml
  sayfalar:
    "https://<test adresi>/fiyatlar":
      on_adimlar:
        - tikla: "role=tab[name='Grafik']"
        - sec: { hedef: "#bolge", deger: "Trakya" }
  ```

### 2.2 `urller.txt`: taranacak sayfalar

Bu dosyayı her gün düzenleyebilirsiniz. Her satıra bir adres yazılır. Boş satırlar ve `#` ile başlayan satırlar yok sayılır.

```
# Şeffaflık Platformu
https://seffaflik.epias.com.tr/home | ekran: tumu
https://seffaflik.epias.com.tr/elektrik/piyasalar/gop | ready: table tbody tr
```

- **Canlı adres yazsanız da olur.** Araç, ürünü alan adından tanır ve adresi seçilen ortama (varsayılan olarak test) çevirir. Yol ve parametreler korunur.

**Satırın yapısı.** Satır her zaman adresle başlar. Ardından istenirse `|` işaretiyle ayrılmış `anahtar: değer` parçaları gelir. **Sadece adres zorunludur**; yalnız adres yazılan bir satır da geçerlidir.

```
<adres> | ready: <seçici> | ekran: tumu | adim: <neye tıklanacak> | bekle: <seçici>
```

| Parça | Zorunlu mu? | Ne işe yarar | Yazılmazsa ne olur |
| --- | --- | --- | --- |
| adres | **Evet** | Taranacak sayfa | Satır hata verir |
| `ready: <seçici>` | Hayır | Sayfanın yüklendiğini gösteren öğe (ör. tablonun ilk satırı). Araç bu öğe görünene kadar en fazla 30 saniye bekler. | Araç ağın durulmasını ve "yükleniyor" göstergelerinin kaybolmasını bekler. Veriyi sonradan yükleyen ekranlarda yetmeyebilir; yarım yüklenmiş sayfa taranır. |
| `ekran: tumu` | Hayır | Varsayılan ekran boyutlarına tablet (768x1024) ve mobil (390x844) boyutlarını da ekler. | Sadece varsayılan ekran boyutları taranır. |
| `adim: ...` | Hayır | Sayfada bir öğeye tıklar; popup ve zincirleme ekranlar için (aşağıda). Birden çok yazılabilir; yazılış sırasıyla uygulanır. | Sadece sayfanın açılıştaki hâli taranır. |
| `bekle: <seçici>` | Hayır | Hemen önündeki `adim`'den sonra bu öğe görünene kadar bekler. Sadece bir `adim`'in hemen arkasına yazılabilir. | Araç tıklamadan sonra sayfanın sakinleşmesini bekler. |

- `ready` ve `ekran` satırda bir kez yazılır. `adim` istenildiği kadar yazılabilir; her `adim`'in arkasına en fazla bir `bekle` gelir.
- `ready` sadece sayfanın ilk açılışında kullanılır; adımlardan sonraki bekleme `bekle` ile yapılır.
- Bilinmeyen bir anahtar ya da kurala uymayan bir parça yazılırsa araç taramaya başlamaz; hatayı satır numarasıyla gösterir.

#### Popup ve zincirleme ekranlar: `adim` ve `bekle`

Adres değişmeden açılan ekranlar (bir butona basınca gelen popup, popup'ta "İlerle" ile gelen yeni ekran) için satıra sırayla adımlar yazılır. Araç sayfanın kendisini ve her adımdan sonra gelen ekranı ayrı ayrı tarar.

```
https://seffaflik.epias.com.tr/fiyat | ready: h1 | adim: buton "Detay" | bekle: .modal | adim: buton "İlerle"
```

Araç bu satırı soldan sağa şöyle uygular:

| Sıra | Parça | Araç ne yapar |
| --- | --- | --- |
| 1 | `https://seffaflik.epias.com.tr/fiyat` | Sayfayı açar (test ortamı adresine çevirerek). |
| 2 | `ready: h1` | Sayfadaki `h1` başlığı görünene kadar bekler. **1. ekranı tarar: sayfanın kendisi.** |
| 3 | `adim: buton "Detay"` | Üzerinde tam olarak "Detay" yazan butona tıklar. |
| 4 | `bekle: .modal` | `modal` sınıflı öğe (popup) görünene kadar bekler. **2. ekranı tarar: "Detay" popup'ı.** |
| 5 | `adim: buton "İlerle"` | Popup'taki "İlerle" butonuna tıklar. Arkasında `bekle` olmadığı için sayfanın sakinleşmesini bekler. **3. ekranı tarar: "İlerle"den sonraki ekran.** |

Yani bu satır 3 ekran demektir. Raporda `adres`, `adres › Detay` ve `adres › Detay › İlerle` olarak ayrı satırlarda görünürler. Her ekran için araç sayfayı baştan açar ve o ekrana kadarki adımları yeniden uygular.

Bu satırda zorunlu olan sadece adrestir. `ready` ve `bekle` olmasa da satır çalışır; ancak popup geç açılan bir uygulamada `bekle` yazılmazsa popup açılmadan ekran taranabilir. Popup'ın açıldığından emin olmak için `bekle` yazmanız önerilir.

| Yazım | Neye tıklar |
| --- | --- |
| `adim: buton "Detay"` | Üzerinde tam olarak "Detay" yazan buton |
| `adim: sekme "Grafik"` | "Grafik" sekmesi |
| `adim: baglanti "Yardım"` | "Yardım" bağlantısı |
| `adim: yazi "Ayrıntılar"` | Ekranda tam olarak "Ayrıntılar" yazan öğe |
| `adim: #detay-btn` | Seçiciyle gösterilen öğe (yazısı olmayan simge butonlar için) |

- **Önce ekrandaki yazıyı kullanın.** Seçici gerekirse Chrome'da öğeye sağ tıklayıp **İncele**, ardından işaretli satırda **Copy → Copy selector** deyin. `id` içeren seçiciler (`#detay-btn`) en sağlamıdır; `div:nth-child(3) > button` gibi seçiciler sayfa değişince bozulur.
- `bekle: <seçici>` isteğe bağlıdır ve hemen önündeki adıma aittir: araç bu öğe görünene kadar (en fazla 30 saniye) bekler. Yazılmazsa sayfanın sakinleşmesini bekler.

**Hangi anahtara yazı, hangisine seçici yazılır?**

| Anahtar | Ekrandaki yazı (`buton "Ad"` gibi) | Seçici (`#id`, `.sinif`) |
| --- | --- | --- |
| `adim` | Evet, önerilen budur | Evet, yazısı olmayan öğeler için |
| `bekle` | **Hayır** | Evet, sadece seçici |
| `ready` | **Hayır** | Evet, sadece seçici |

- `bekle: yazi "Small Modal"` ya da `bekle: Small Modal` **çalışmaz**. Araç bunu seçici sanar, öğeyi bulamaz ve 30 saniye sonra "görünmedi" hatası verir.
- `bekle` için popup'ın kendisine ait bir seçici seçin, örneğin başlığının `id`'si (`#example-modal-sizes-title-sm`). Tıkladığınız butonun yazısı popup'ın başlığına çok benziyorsa ("Small modal" butonu ve "Small Modal" başlığı gibi), sayfada zaten görünen buton beklenen öğe sanılabilir. O zaman popup açılmadan ekran taranır.
- **Güvenlik:** Araç sadece sizin yazdığınız öğelere tıklar, yazı yazmaz. Adında kaydet, onayla, sil, gönder ya da iptal geçen adım satır okunurken reddedilir. Seçici yanlışlıkla böyle bir butonu gösterirse araç tıklamaz, o ekran için hata verir. Bazı uygulamalarda "İlerle" arka planda taslak kaydedebilir; böyle adımları yazmayın.
- Aynı hata popup'ın arkasındaki sayfada da görünüyorsa sadece ilk göründüğü ekranda raporlanır.

#### Denenmiş örnek: demoqa modal sayfası

Herkese açık [demoqa.com/modal-dialogs](https://demoqa.com/modal-dialogs) sayfasında iki buton var: "Small modal" küçük, "Large modal" büyük bir popup açar; popup'lar "Close" ile kapanır. Bu sayfa adımları denemek için kullanılabilir.

**1. `ayarlar.yaml`'a ürünü ekleyin.** Sitenin ayrı bir canlı ortamı yok. Test ve canlı adresi aynı olamayacağı için canlıya var olmayan bir adres yazılır ve bu adres `engelli_adresler`'e eklenir. Böylece biri yanlışlıkla `denetle-canli`'yi çalıştırırsa tarama başlamadan durur.

```yaml
urunler:
  ornek_popup:
    canli: https://canli-adresi-yok-popup.invalid
    test: https://demoqa.com

engelli_adresler: ["canli-adresi-yok"]
```

Ürün adında sadece küçük harf, rakam ve `_` kullanılabilir. `ornek-popup` yazılırsa hata verir.

**2. `urller.txt`'ye satırı yazın:**

```
https://demoqa.com/modal-dialogs | ready: h1 | adim: buton "Small modal" | bekle: #example-modal-sizes-title-sm | adim: buton "Close" | adim: buton "Large modal" | bekle: #example-modal-sizes-title-lg
```

Satırın parçaları:

| Parça | Ne yapar |
| --- | --- |
| `ready: h1` | Sayfa başlığı görününce sayfa hazır sayılır |
| `adim: buton "Small modal"` | Küçük popup'ı açar |
| `bekle: #example-modal-sizes-title-sm` | Popup'ın başlığı görünene kadar bekler |
| `adim: buton "Close"` | Popup'ı kapatır |
| `adim: buton "Large modal"` | Büyük popup'ı açar |
| `bekle: #example-modal-sizes-title-lg` | Büyük popup'ın başlığını bekler |

**3. Çalıştırın:** `npm run denetle -- --hizli`

Beklenen konsol çıktısı:

```
Ortam: test, 1 adres, paralellik 4, 4 birim (adres × ekran × tarayıcı).
[1/4] tamam https://demoqa.com/modal-dialogs 1920x1080 chrome
[2/4] tamam https://demoqa.com/modal-dialogs › Small modal 1920x1080 chrome
[3/4] tamam https://demoqa.com/modal-dialogs › Small modal › Close 1920x1080 chrome
[4/4] tamam https://demoqa.com/modal-dialogs › Small modal › Close › Large modal 1920x1080 chrome
```

Raporun tablosunda dört ayrı satır olur. Her satırın tam sayfa görüntüsünde o ekranın durumu görünür: 2. satırda küçük popup açık, 3. satırda kapalı, 4. satırda büyük popup açık. Tam taramada (`--hizli` olmadan) her ekran bütün ekran boyutlarında ve Edge'de de taranır: bu satır 4 ekran × 6 = 24 birim eder.

**Etiket ipucu:** "Close" adımı seçiciyle de yazılabilir (`adim: #closeSmallModal`) ve çalışır. Ama raporda etiket `› #closeSmallModal` olarak görünür. Ekrandaki yazıyla yazılan `buton "Close"` hem raporda okunaklı (`› Close`) hem de sayfa değişince daha az bozulur.

### 2.3 `.env`: kullanıcı adı ve şifre (isteğe bağlı)

`.env.example`'ı `.env` adıyla kopyalayıp doldurun:

```
SEFFAFLIK_TEST_KULLANICI=kullanici.adi
SEFFAFLIK_TEST_SIFRE=********
```

- `.env` git'e girmez. Şifre hiçbir zaman loga, rapora ya da diske yazılmaz.
- `.env` doldurmak zorunlu değil. Doldurmazsanız araç kullanıcı adını ve şifreyi çalışma sırasında sorar.
- Başarılı girişten sonra oturum `.oturum/` klasörüne kaydedilir. Sonraki çalıştırmalarda tekrar giriş yapılmaz.

---

## 3. Çalıştırma

### Çift tıklayarak (günlük kullanım)

| Dosya | Sistem | Ne yapar |
| --- | --- | --- |
| `denetle.bat` | Windows | Test ortamını tarar |
| `denetle.command` | Mac | Test ortamını tarar |
| `denetle-canli.bat` / `denetle-canli.command` | Windows / Mac | Canlıyı tarar, başlamadan e/h onayı ister |

İş bitince pencere açık kalır, sonucu okuyup bir tuşa basarak kapatırsınız. Rapor varsayılan tarayıcıda kendiliğinden açılır.

### Terminalden (seçeneklerle)

```
npm run denetle                              # bütün liste, test ortamı
npm run denetle -- --hizli                   # sadece 1920x1080 ve Chrome (hızlı deneme)
npm run denetle -- --grep fiyat              # adresinde "fiyat" geçen sayfalar
npm run denetle -- --gorunur                 # tarayıcıyı görünür açar (ne olduğunu izlemek için)
npm run denetle -- --oturumu-sifirla         # kayıtlı oturumu siler, yeniden giriş yapar
npm run denetle -- --ortam canli             # canlı ortam (onay ister, paralellik en fazla 2)
```

Seçenekler birlikte kullanılabilir, ör. `npm run denetle -- --hizli --grep gop`.

---

## 4. Raporu okuma

Rapor `raporlar/<tarih_saat>-<ortam>-<sistem>/rapor.html` dosyasıdır. Klasör taşınabilir: başka birine zip olarak gönderebilirsiniz.

- **Üst özet:** sayfa sayısı, **yeni**, **devam eden**, **çözülen** ve **gizlenen** bulgu sayıları, süre, ortam.
- **Karşılaştırma:** Her çalıştırma, aynı ortam ve aynı işletim sistemindeki bir önceki çalıştırmayla karşılaştırılır. Test ve canlı raporları birbiriyle karşılaştırılmaz.
  - *yeni*: önceki çalıştırmada olmayan bulgu.
  - *devam eden*: önceki çalıştırmada da vardı.
  - *çözülen*: önceki çalıştırmada vardı, artık yok.
- **Sayfa × ekran tablosu:** hangi sayfanın hangi ekranda sorunlu olduğunu renkli rozetlerle gösterir.
- **Filtreler:** önem derecesi, "Sadece yeniler", "Gizlenenleri göster".
- **Her bulgu kartı:** açıklama, kırmızı kutuyla işaretlenmiş yakın görüntü ve iki buton:
  - **Kopyala**: bulguyu hata kaydı (Jira vb.) metni olarak panoya kopyalar.
  - **Gizle**: bulguyu gizlemek için gereken satırı panoya kopyalar (bkz. Bölüm 5).

### Şu an çalışan kontroller

| Kontrol | Ne arar | Önem |
| --- | --- | --- |
| `sessiz-hata` | Konsol hataları, sayfa hataları, başarısız ve 400+ yanıtlar | kritik |
| `bozuk-metin` | Ekranda `undefined`, `NaN`, `null`, `[object Object]`, `{{...}}` ya da çevrilmemiş anahtar (`a.b.c`) | kritik |
| `turkce-karakter` | Bozuk Türkçe karakterler (`Ã¼`, `Ä±`, `�` vb.) | kritik |
| `yatay-tasma` | Sayfanın yana taşması | orta |
| `kirpik-metin` | Kesilen ya da üç noktayla kısaltılan metin | orta (tooltip varsa bilgi) |
| `kirik-gorsel` | Yüklenemeyen görsel ya da ikon | orta |

---

## 5. Bilinen bir sorunu gizleme

Düzeltilmesi beklenen ve her gün raporda görmek istemediğiniz bir bulgu için:

1. Rapordaki bulgu kartında **Gizle**'ye basın. Panoya şöyle bir satır kopyalanır:
   ```
   a3f9c2e17b0d4e85 | 2026-12-05 | <gerekçe yazın>
   ```
2. Proje kökünde `gizlenenler.txt` dosyasını açın; yoksa oluşturun. Satırı yapıştırın.
3. `<gerekçe yazın>` yerine bir gerekçe yazın, ör. `Grafik taşması, JIRA-123 ile takipte`. **Gerekçesi yazılmayan satır geçersiz sayılır.**
4. Bir sonraki çalıştırmada bulgu "gizlenen" olur. Yeni sayısına ve çıkış koduna girmez. "Gizlenenleri göster" kutucuğuyla gerekçesiyle birlikte görülebilir.

**Gizleme 30 gün geçerlidir.** Süre dolunca bulgu yeniden görünür ve araç uyarı verir. Sorun hâlâ biliniyorsa satırdaki tarihi bugüne çekin, düzeldiyse satırı silin. Hatalı satırlar satır numaralı bir uyarıyla atlanır, tarama yine de çalışır.

---

## 6. Çıkış kodları

Pencerede ya da terminalde en son görünen sonuç (otomasyonda kullanılabilir):

| Kod | Anlam |
| --- | --- |
| 0 | Yeni kritik bulgu yok |
| 1 | En az bir yeni kritik bulgu var |
| 2 | `ayarlar.yaml` ya da `urller.txt` hatalı (mesaj dosyayı ve satırı söyler) |
| 3 | Giriş başarısız |
| 4 | Canlı onayı reddedildi ya da engelli bir adres bulundu |

---

## 7. Sorun giderme

| Belirti | Ne yapmalı |
| --- | --- |
| "ayarlar.yaml, satır N: ..." hatası | Mesajın gösterdiği satırı düzeltin. Bütün hatalar tek seferde listelenir. |
| "... ürününün test adresi yok; ... adres atlandı" uyarısı | `ayarlar.yaml`'da o ürüne `test:` adresi ekleyin. |
| Giriş başarısız (kod 3) | `.env`'deki bilgileri kontrol edin ve `--oturumu-sifirla` ile yeniden deneyin. Alanlar bulunamıyorsa `giris:` bölümünü doldurun. |
| CAPTCHA ya da SMS kodu | Araç tarayıcıyı görünür açar. Girişi elle bitirin (en fazla 5 dakika); oturum kaydedilir. |
| Sayfa "zaman aşımı" hatası | `ready:` seçicisi yanlış ya da veri gelmiyor. `--gorunur --grep <sayfa>` ile izleyin. |
| Bir kontrol sürekli yanlış alarm veriyor | Bulguyu Kopyala ile alıp geliştiriciye iletin. Acilse `kapali_kontroller`'e ekleyin ya da bulguyu gizleyin. |
| Giriş istemeyen bir sayfa için "sayfa giriş sayfasına döndü" hatası | Araç, görünür bir şifre alanı olan her sayfayı giriş sayfası sayar. Sayfada şifre alanı içeren bir form varsa `giris.sifre_alani` ayarına sitede olmayan bir seçici yazın (örnek: `ayarlar.yaml`). |
| "... adım '...' bulunamadı ya da tıklanamadı" hatası | Adımdaki yazı ekrandakiyle birebir aynı olmalı (büyük-küçük harf dahil). `--gorunur --grep <sayfa>` ile izleyin; gerekirse seçici kullanın. |
| "... adım '...' tıklanmadı: öğenin yazısında yasak bir kelime var" | Seçici kaydet, sil gibi bir butonu gösteriyor. Adımı doğru öğeye yönlendirin. |
| Edge atlandı uyarısı | Edge kurulu değil. Sadece Chrome ile taranır, hata değildir. |

---

## Günlük akış özeti

1. `urller.txt`'yi gerekirse güncelleyin.
2. `denetle.bat`'a (Mac'te `denetle.command`'a) çift tıklayın.
3. Açılan raporda önce **yeni** bulgulara bakın.
4. Gerçek hata ise **Kopyala** ile hata kaydı açın. Bilinen bir sorunsa **Gizle** ile `gizlenenler.txt`'ye ekleyin.
5. Yanlış alarm ise not alın ve geliştiriciye iletin.
