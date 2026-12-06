# UI & Responsive Denetçisi — Geliştirme Spesifikasyonu

## Plan modunda kullanım

Bu doküman Claude Code'da plan modunda geliştirme için yazıldı. Her iş paketi (İP) tek bir plan modu oturumunda biter: Claude Code önce plan çıkarır, sen onaylarsın, sonra uygular.

**Bir kerelik hazırlık**

1. Boş bir repo aç (`ui-denetci`).
2. Bu dosyayı repoya `docs/SPEC.md` olarak koy.
3. `CLAUDE.md` dosyasını repo köküne koy. Claude Code bu dosyayı her oturumda okur.

**Her iş paketi için döngü**

1. Yeni bir Claude Code oturumu aç ve plan moduna geç.
2. Aşağıdaki şablonu İP numarasını değiştirerek yapıştır.
3. Gelen planı kontrol et: paketin kapsamında kalıyor mu, her kabul kriterine karşılık geliyor mu, değişmez kurallara uyuyor mu? Uymuyorsa düzeltme iste, onaylama.
4. Planı onayla ve uygulamaya geçmesine izin ver.
5. `npm run kontrol` ile tip, lint ve test kontrolünü çalıştır. Kabul kriterlerini elle doğrula.
6. Bu dokümanda paketin kabul kriterlerini işaretle ve commit at.

Bir oturumda tek paket yapılır ve paketler sırayla gider: bağımlılığı bitmemiş pakete başlanmaz. Plan sırasında verilen yeni bir karar bu dokümana işlenir.

**Prompt şablonu**

```
docs/SPEC.md dosyasındaki İP-XX iş paketini uygulayacağız.
Önce SPEC.md'nin "Değişmez kurallar", "Teknik mimari", "Arayüz sözleşmeleri"
bölümlerini ve İP-XX'i oku. Kodu değiştirmeden şu planı çıkar:
1. Oluşturulacak ve değiştirilecek dosyalar
2. Her kabul kriterinin nasıl karşılanacağı ve nasıl test edileceği
3. Eklenecek bağımlılıklar ve neden gerektikleri
4. Belirsiz kalan noktalar (varsa bana sor, tahmin etme)
Paketin kapsamı dışına çıkma, sonraki paketlerin işini yapma.
```

## Ürün özeti ve kapsam

UI & Responsive Denetçisi, `urller.txt`'deki sayfaları kullanıcı adı ve şifreyle giriş yaparak açar. Her sayfayı farklı ekran boyutlarında, Chrome ve Edge'de tarar ve bulduğu görsel ve teknik hataları bir HTML raporda gösterir. Günlük kullanım içindir: tek tıkla çalışır, 15 sayfalık bir listeyi 5 dakikanın altında bitirir. Varsayılan olarak her ürünün test ortamını tarar, Windows 11 ve macOS'ta çalışır.

**Kapsamda**

- Yatay taşma, kırpılmış metin, örtülü ve üst üste binen öğeler
- Console ve ağ hataları, bozuk metin ve Türkçe karakter bozulması
- Kırık görsel ve ikon, boş gelen tablo ve grafik, erişilebilirlik
- Kırmızı kutulu ekran görüntülü HTML rapor ve önceki çalıştırmayla karşılaştırma

**Kapsam dışı**

- Sayfalarda veri değiştiren her eylem: kaydetme, onaylama, form gönderme
- İş kurallarının ve fonksiyonel akışların doğrulanması
- Performans ve yük testi
- Tarayıcı eklentisi ve Jira entegrasyonu

## Değişmez kurallar

Bu kurallar her iş paketinde geçerli. Bir plan bunlardan birine aykırıysa onaylanmaz.

1. **Salt okunur:** Sayfalarda hiçbir butona tıklanmaz, form gönderilmez, form alanlarına yazı yazılmaz. İstisnalar `ayarlar.yaml`'daki `on_adimlar` (tıkla, seç) ve `urller.txt`'deki `adim`lar (İP-22); araç sadece bunlarda yazılan öğelere tıklar. Hedefinde kaydet, onayla, sil, gönder, iptal geçen adımlar dosya okunurken reddedilir. Tıklanacak öğenin yazısında, `aria-label`, `title` ya da `value` değerinde bu kelimeler geçiyorsa çalışma anında da tıklanmaz.
2. **Varsayılan ortam test:** Canlı ortam sadece `--ortam canli` ile ve kullanıcı onayıyla taranır, paralellik en fazla 2'dir.
3. **Canlıya kendiliğinden geçiş yok:** Test adresi tanımlı olmayan ürün atlanır. `engelli_adresler` ile eşleşen bir URL varsa çalışma başlamadan durur.
4. **Şifre güvenliği:** Şifre diske, loga ve rapora yazılmaz. `.env`, `.oturum/` ve `raporlar/` git'e girmez.
5. **Platform:** Windows 11 ana hedef, macOS destekli. Yollar `node:path` ile kurulur, başlatıcılar dışında kabuğa özgü kod yazılmaz. Dosya adlarında Türkçe karakter ve boşluk kullanılmaz.
6. **Tarayıcı indirilmez:** Playwright `channel: 'chrome'` ya da `'msedge'` ile bilgisayarda kurulu tarayıcıyı kullanır. `npx playwright install` adımı yoktur.
7. **Dil:** Kullanıcıya görünen bütün metinler (konsol, rapor, hata) Türkçedir. Kod, tip ve kaynak dosya adları İngilizcedir.
8. **Hata mesajları:** Ne olduğunu ve ne yapılacağını söyler. Örnek: "ayarlar.yaml, satır 12: 'test' adresi geçerli bir URL değil."
9. **Kod kalitesi:** TypeScript `strict` açık, `any` kullanılmaz. Yeni bağımlılık için planda gerekçe yazılır.
10. **Kontrol kuralı:** Her kontrol `Check` arayüzünü uygular. Pozitif ve negatif örnek sayfası (`tests/fixtures/`) ve testi olmadan eklenmez.

## Teknik mimari

Araç, Playwright kütüphanesini kullanan bir Node.js komut satırı uygulaması. Giriş, canlı onayı, paralel çalıştırma ve rapor kendi küçük çalıştırıcımızda yapılır.

Çalışma akışı:

```
urller.txt + ayarlar.yaml
  → Giriş (her ürün ve ortam için bir kez, oturum saklanır)
  → Çalışma planı (URL × ekran × tarayıcı)
  → [her birim için, paralel] Sayfayı aç (hazır bekle, kaydır) → Kontroller
  → Karşılaştır (önceki çalıştırma + gizlenenler)
  → HTML rapor (yeni hatalar önde)
```

### Teknoloji ve kararlar

| Konu | Karar | Neden |
| --- | --- | --- |
| Çalışma ortamı | Node.js 20 veya üstü, TypeScript (`strict`); TS `tsx` ile derlemeden çalışır | Windows ve Mac'te aynı kod; Playwright'ın birincil dili |
| Tarayıcı otomasyonu | `playwright` kütüphanesi + kendi çalıştırıcı | Şifre sorma ve canlı onayı ana süreçte kolayca yapılır; rapor zaten bize özel. `@playwright/test` işçileri etkileşimli girişi zorlaştırır |
| Tarayıcı | Kurulu Chrome ve Edge (`channel`) | Kurumsal ağda indirme gerekmez |
| Ayarlar | `yaml` ile okuma, `zod` ile doğrulama | Satır numaralı, Türkçe hata mesajları |
| Gizli giriş | `@inquirer/prompts` (password) | Şifre yazılırken görünmez, iki sistemde çalışır |
| Raporu açma | `open` | Varsayılan tarayıcıyı iki sistemde de açar |
| Testler | `vitest` 3.x (Node 20 desteği için) + yerel statik sunucuda fixture sayfaları | Hızlı birim testleri, kontroller gerçek tarayıcıda doğrulanır |
| Erişilebilirlik | `@axe-core/playwright` (İP-17) | Olgun ve bakımı aktif |
| Paralellik | Bağımlılıksız, basit bir iş havuzu | Tek iş için paket eklemeye gerek yok |

### Klasör yapısı

```
ui-denetci/
├─ denetle.bat, denetle-canli.bat          ← Windows başlatıcıları
├─ denetle.command, denetle-canli.command  ← Mac başlatıcıları
├─ urller.txt                ← kullanıcının her gün düzenlediği liste
├─ ayarlar.yaml              ← ürünler, ortam adresleri, seçenekler
├─ gizlenenler.txt           ← bilinen sorunlar
├─ .env.example
├─ CLAUDE.md
├─ docs/SPEC.md              ← bu doküman
├─ src/
│  ├─ cli.ts                 ← giriş noktası, argümanlar, çıkış kodları
│  ├─ types.ts               ← temel tipler
│  ├─ config/
│  │  ├─ urlList.ts          ← urller.txt ayrıştırıcı
│  │  ├─ settings.ts         ← ayarlar.yaml + zod şeması + varsayılanlar
│  │  └─ environment.ts      ← ürün bulma, adres çevirme, engelli adresler
│  ├─ auth/login.ts          ← giriş ve oturum dosyaları
│  ├─ runner/
│  │  ├─ plan.ts             ← URL × ekran × tarayıcı kombinasyonları
│  │  ├─ pool.ts             ← paralel çalıştırma
│  │  └─ page.ts             ← açma, hazır bekleme, kaydırma, ön adımlar
│  ├─ checks/                ← her kontrol ayrı dosya + index.ts
│  ├─ evidence/screenshot.ts ← kırmızı kutulu görüntü
│  ├─ report/                ← HTML, karşılaştırma, gizlenenler
│  └─ util/                  ← log, platform yardımcıları
├─ tests/
│  ├─ fixtures/              ← bilinen hataları içeren HTML sayfaları
│  └─ *.test.ts
├─ raporlar/                 ← git'e girmez
└─ .oturum/                  ← git'e girmez
```

### Temel tipler

İlk paketlerde bu tipler `src/types.ts`'de tanımlanır. Sonraki paketler bunları genişletebilir ama anlamını değiştirmez.

```ts
type Severity = 'kritik' | 'orta' | 'bilgi';
type EnvName = 'test' | 'canli';
type BrowserName = 'chrome' | 'msedge';

interface UrlEntry { raw: string; line: number; ready?: string; screens: 'varsayilan' | 'tumu'; }
interface Target { product: string; env: EnvName; url: string; entry: UrlEntry; }
interface Viewport { label: string; width: number; height: number; scale: number; }
interface RunUnit { target: Target; viewport: Viewport; browser: BrowserName; }

interface Finding {
  checkId: string;      // ör. 'yatay-tasma'
  severity: Severity;
  message: string;      // Türkçe, tek cümle
  selector?: string;    // stabil seçici
  box?: { x: number; y: number; width: number; height: number };
  details?: Record<string, string | number>;
  screenshot?: string;  // kırmızı kutulu yakın görüntü, rapor klasörüne göreli (İP-11)
}

interface CheckContext { page: Page; unit: RunUnit; settings: Settings; events: PageEvents; }
interface Check { id: string; title: string; run(ctx: CheckContext): Promise<Finding[]>; }

interface UnitResult { unit: RunUnit; findings: Finding[]; screenshot: string; durationMs: number; error?: string; }
interface RunResult { startedAt: string; finishedAt: string; env: EnvName; os: 'windows' | 'macos'; units: UnitResult[]; }
```

Bulgu parmak izi `checkId + ürün + yol + ekran etiketi + tarayıcı + seçici` üzerinden üretilir. Seçicisi olmayan bulguda (ör. `sessiz-hata`) seçici yerine `details.anahtar` kullanılır. Karşılaştırma ve gizleme bu izle yapılır.

## Arayüz sözleşmeleri

Kullanıcının gördüğü her şey burada tanımlı. Bir paket bu sözleşmeleri değiştirecekse önce bu bölüm güncellenir.

### urller.txt

- Boş satırlar ve `#` ile başlayan satırlar yok sayılır.
- Satır biçimi: `<URL> [| anahtar: değer] [| anahtar: değer]`
- Anahtarlar: `ready: <seçici>` (sayfanın hazır olduğunu gösteren öğe) ve `ekran: varsayilan | tumu` (`tumu` tablet ve mobili ekler).
- Sayfa içi adımlar (İP-22): `adim: <hedef>` tekrar yazılabilir, sırası korunur. Hedef `buton "Ad"`, `sekme "Ad"`, `baglanti "Ad"`, `yazi "Metin"` ya da bir Playwright seçicisidir. `bekle: <seçici>` isteğe bağlıdır ve hemen önceki adıma aittir. Sayfanın kendisi ve her adımdan sonraki ekran ayrı ayrı taranır.
- Bilinmeyen anahtar ya da hiçbir ürüne uymayan URL, satır numarasıyla hata verir.
- URL canlı ya da test adresi olabilir. Ürün alan adından bulunur ve adres seçilen ortama çevrilir; yol ve parametreler korunur.

```
# Şeffaflık Platformu
https://seffaflik.epias.com.tr/home | ekran: tumu
# <GÖP ekranının adresi> | ready: table tbody tr
# <ekran adresi> | ready: h1 | adim: buton "Detay" | bekle: .modal | adim: buton "İlerle"
```

### ayarlar.yaml

Zorunlu olan tek alan `urunler`. Diğer bütün alanların varsayılanı aşağıdaki değerlerdir.

```yaml
ortam: test                       # sadece test; canlı yalnızca --ortam canli ile seçilir

urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
    test: https://<şeffaflık test adresi>   # yoksa ürün testte atlanır
    giris:                        # hepsi isteğe bağlı
      adres: <giriş sayfası>      # yoksa ürün adresi açılır, yönlendirme takip edilir
      kullanici_alani: "#username"
      sifre_alani: "#password"
      basari_isareti: "<girişten sonra görünen öğe>"

ekranlar: [1920x1080, 1536x864@1.25, 1366x768, 1280x720]
ek_ekranlar: [768x1024, 390x844]  # sadece 'ekran: tumu' satırlarında
tarayicilar: [chrome, msedge]     # kurulu olmayan atlanır, uyarı verilir
edge_ekranlari: [1920x1080, 1366x768]
paralel: 4                        # canlıda her zaman en fazla 2
kapali_kontroller: []
yok_sayilacak_hatalar: [favicon.ico]
maskele: []
engelli_adresler: []              # metin olarak aranır (büyük-küçük harf duyarsız), ör. "/admin"
sayfalar:
  "<ekran adresi>":
    on_adimlar:
      - tikla: "role=tab[name='Grafik']"
      - sec: { hedef: "#bolge", deger: "Trakya" }
```

### Komutlar ve başlatıcılar

| Komut | Ne yapar |
| --- | --- |
| `npm run denetle` | `urller.txt`'deki her şeyi test ortamında tarar |
| `npm run denetle -- --ortam canli` | Canlıda tarar; başlamadan e/h onayı ister |
| `npm run denetle -- --hizli` | Sadece 1920x1080 ve Chrome |
| `npm run denetle -- --grep <metin>` | Adresinde metin geçen URL'ler |
| `npm run denetle -- --gorunur` | Tarayıcıyı görünür açar, paralellik 1 |
| `npm run denetle -- --oturumu-sifirla` | Kayıtlı oturumları siler, girişi yeniden ister |
| `npm run kontrol` | Geliştirici: `tsc --noEmit`, eslint ve vitest |

Başlatıcılar sadece çalışma klasörüne geçip ilgili `npm run` komutunu çalıştırır ve sonunda pencereyi açık tutar: `denetle.bat` ve `denetle.command` test, `denetle-canli.*` canlı için.

### Giriş akışı

1. Tarama başlamadan, listede geçen her ürün ve ortam için `.oturum/<ürün>-<ortam>.json` aranır.
2. Oturum yoksa ya da geçersizse kullanıcı adı ve şifre sorulur (önce `.env`'deki `<URUN>_<ORTAM>_KULLANICI` ve `_SIFRE` denenir).
3. Giriş sayfasında alanlar ayarlardan ya da otomatik bulunur (`input[type=password]` ve ona en yakın metin alanı), giriş yapılır.
4. Başarı: `basari_isareti` görünür ya da adres giriş sayfasından çıktı. Başarısızlıkta çıkış kodu 3.
5. Tarama sırasında bir sayfa giriş sayfasına dönerse oturum bir kez yenilenir.
6. CAPTCHA ya da SMS kodu varsa tarayıcı görünür açılır, kullanıcı girişi elle yapar, oturum yine kaydedilir.

### Rapor ve çıktılar

- Klasör: `raporlar/<YYYY-AA-GG_SSDD>-<ortam>-<isletim-sistemi>/` içinde `rapor.html`, `sonuc.json` (`RunResult`) ve `ekranlar/`. Klasör taşınabilir, HTML görselleri göreli yolla açar.
- Rapor: üstte özet (sayfa sayısı, yeni / devam eden / çözülen / gizlenen, süre, ortam, işletim sistemi), sayfa × ekran tablosu, önem, "sadece yeniler" ve "gizlenenleri göster" filtreleri, bulgu başına kırmızı kutulu görüntü.
- Kopyala butonu bulguyu hata kaydı metni olarak, gizle butonu gizleme satırını panoya kopyalar.
- Karşılaştırma aynı ortam ve işletim sisteminin son `sonuc.json`'u ile yapılır.
- `gizlenenler.txt` (proje kökünde, isteğe bağlı) satırı: `<parmak izi> | <YYYY-AA-GG> | <gerekçe>`. Boş satır ve `#` ile başlayan satır yok sayılır. 30 günü geçen satır geçersizdir. Hatalı satır satır numaralı uyarıyla atlanır, tarama sürer.
- Rapor bitince varsayılan tarayıcıda açılır.

### Çıkış kodları

| Kod | Anlam |
| --- | --- |
| 0 | Yeni kritik bulgu yok |
| 1 | En az bir yeni kritik bulgu var |
| 2 | Ayar ya da URL listesi hatası |
| 3 | Giriş başarısız |
| 4 | Kullanıcı canlı onayını reddetti ya da engelli adres bulundu |

## Kontroller

Araçta 11 kontrol var. Her kontrol `src/checks/<id>.ts` dosyasıdır ve hangi iş paketinde yazılacağı tabloda belirtilmiştir. "Hariç" sütunu yanlış alarmı önlemek için zorunludur.

| id | Nasıl tespit edilir | Hariç | Önem | İP |
| --- | --- | --- | --- | --- |
| `sessiz-hata` | `console` (error), `pageerror`, `requestfailed`, durum kodu 400 ve üstü yanıtlar | `yok_sayilacak_hatalar` listesi | kritik | İP-07 |
| `bozuk-metin` | Görünür metin düğümleri ve `placeholder`, `title`, `aria-label`, `alt` içinde ham anahtar (`a.b.c`), undefined, NaN, null, [object Object], Invalid Date, `{{...}}` | URL, e-posta, sayılar (3.400,00), kod blokları, input değerleri | kritik | İP-08 |
| `turkce-karakter` | Bozuk kodlama kalıpları (`Ã¼`, `Ä±`, `Åž` vb.) ve `�` | — | kritik | İP-08 |
| `yatay-tasma` | `scrollWidth > clientWidth`; sağ kenarı ekranı aşan en dıştaki element raporlanır | `overflow-x: auto/scroll` olan kabın içindekiler, görünmeyenler | orta | İP-09 |
| `kirpik-metin` | `overflow: hidden` ya da ellipsis olan ve `scrollWidth > clientWidth + 1` olan metinler; grafik eksen ve açıklama yazıları dahil | Tam metin `title` ya da tooltip ile veriliyorsa önem bilgi | orta | İP-09 |
| `kirik-gorsel` | Yüklenmiş ama `naturalWidth === 0` olan görseller, yüklenemeyen ikon fontu | Kaydırmadan önce yüklenmemiş lazy görseller | orta | İP-10 |
| `ortulu-oge` | Etkileşimli öğenin ortasında `elementFromPoint` kendisini ya da çocuğunu döndürmüyor | Görünmez ve boyutu sıfır olanlar, açık modalın arkasındakiler | kritik | İP-15 |
| `bos-icerik` | Tabloda hiç veri satırı yok ya da grafik alanı boş | "Veri bulunamadı" gibi boş durum mesajı gösteren ekranlar | orta | İP-16 |
| `erisilebilirlik` | axe-core, WCAG 2 A ve AA kuralları | — | bilgi | İP-17 |
| `cakisma` | Yaprak öğelerin kesişimi küçük olanın alanının %10'unu geçiyor | Ebeveyn-çocuk, görünmez, dropdown, tooltip, modal, sabit header | orta | İP-20 |
| `uzun-metin` | Metinler %40 uzatılıp `yatay-tasma` ve `kirpik-metin` yeniden çalıştırılır | — | orta | İP-21 |

**Varsayılan ekranlar:** 1920x1080, 1536x864 (%125 ölçek), 1366x768 ve 1280x720. Tablet ve mobil sadece `ekran: tumu` satırlarında denenir.

**Tarayıcılar:** Chrome bütün ekranlarda, Edge sadece `edge_ekranlari`'nda çalışır. Kurulu olmayan tarayıcı atlanır ve uyarı verilir (örneğin Mac'te Edge).

## Referans uygulama ve ortamlar

Ekranlar ve örnekler için canlı [Şeffaflık Platformu](https://seffaflik.epias.com.tr/home) baz alınır. Günlük çalıştırmalar ise her ürünün kendi test ortamında yapılır.

- **Giriş:** Platformdaki verilere 26 Ağustos 2024'ten beri kullanıcı adı ve şifreyle erişiliyor ([duyuru](https://www.epias.com.tr/en/announcements/market/electricity/go-live-of-transparency-platform-user-login-system/)).
- **Sayfalar sonradan yükleniyor:** Platform tarayıcıda çalışan tek sayfalık bir uygulama, ilk HTML'de içerik yok. Bu yüzden `ready` seçicisi ve yükleniyor göstergesini beklemek kritik.
- **Ekran tipi:** Çoğu ekran tarih seçici, saatlik veri tablosu ve grafikten oluşuyor. Kendi içinde kaydırılan tablolar taşma sayılmaz.
- **Sayı biçimi:** TL/MWh, MWh ve Türkçe ondalık biçim (3.400,00) hata sayılmaz.
- **Ortam seçimi:** Varsayılan test. Canlı sadece bilinçli olarak, onayla ve en fazla 2 paralel sayfayla çalışır, günde en fazla 1–2 kez.
- **Ayrı oturum ve karşılaştırma:** Test ve canlı kullanıcıları genelde farklıdır. Oturum, "yeni hata" karşılaştırması ve rapor klasörü ortam (ve işletim sistemi) başına ayrıdır.
- **Test verisi:** Test ortamındaki veri eksik olabilir. Pilot ekranlarında verisi dolu tarihler seçilir.
- **Windows ve Mac farkı:** Yazı tipleri ve yazı çizimi farklı olduğu için taşma ve kırpılma sonuçları iki sistemde farklı çıkabilir. Esas alınan Windows sonuçlarıdır.

## İş paketleri — Aşama 1: temel, giriş, ortamlar

Aşama 1 bittiğinde araç giriş yapıp listedeki sayfaları doğru ortamda, bütün ekran ve tarayıcı kombinasyonlarında açar, ekran görüntüsü alır ve `sonuc.json` yazar. Toplam yaklaşık 5,5 gün.

### İP-01 — Proje iskeleti ve başlatıcılar

**Bağımlılık:** yok · **Süre:** ~0,5 gün

TypeScript projesi, `package.json` komutları (`denetle`, `kontrol`, `test`), `tsconfig` (strict), eslint, vitest, `.gitignore`, `.env.example`, `src/types.ts` ve dört başlatıcı. `src/cli.ts` henüz sadece argümanları okur ve listeyi arar.

- [x] `npm run kontrol` hatasız geçiyor.
- [x] `urller.txt` yokken `npm run denetle` Türkçe bir hata verip 2 koduyla çıkıyor.
- [ ] `denetle.bat` Windows 11'de çift tıklayınca çalışıyor ve pencere sonunda açık kalıyor. *(Ertelendi: Windows denemeleri toplu olarak en sonda yapılacak.)*
- [x] `denetle.command` Mac'te çift tıklayınca çalışıyor.
- [x] `.env`, `.oturum/`, `raporlar/` ve `node_modules/` git'e girmiyor.

### İP-02 — urller.txt ve ayarlar.yaml okuma

**Bağımlılık:** İP-01 · **Süre:** ~1 gün

`src/config/urlList.ts` ve `src/config/settings.ts`: "Arayüz sözleşmeleri"ndeki biçimler, zod şeması ve varsayılanlar. Ekran tanımları (`1536x864@1.25`) `Viewport`'a çevrilir. `on_adimlar`daki yasak hedefler burada reddedilir.

- [x] Geçerli dosyalar doğru tiplere çevriliyor (birim testleri).
- [x] Bilinmeyen anahtar, bozuk URL ve geçersiz ekran tanımı satır numaralı Türkçe hata veriyor.
- [x] `ayarlar.yaml`'da sadece `urunler` varken bütün varsayılanlar uygulanıyor.
- [x] Hedefinde "kaydet", "onayla", "sil", "gönder" ya da "iptal" geçen ön adım reddediliyor.

**Plan kararları**

- Yasak kelimeler bir kelimenin başında aranır (büyük-küçük harf ve camelCase dahil): "Sil", `#btnSave` reddedilir; "Tesis listesi" kabul edilir, "Onaylanmış" da reddedilir. Liste: kaydet, onayla, sil, gönder/gonder, iptal ve İngilizce save, delete, submit, confirm, cancel. Sadece adımın hedefi denetlenir.
- `sec` adımının biçimi: `- sec: { hedef: "<seçici>", deger: "<değer>" }`.
- Ürünün `canli` adresi zorunlu, `test` isteğe bağlı (boş `test:` yok sayılır). Ürün adı küçük harf, rakam ve `_` içerir (dosya ve ortam değişkeni adlarında kullanılır).
- "Hiçbir ürüne uymayan URL" hatası İP-03'te eklenir; İP-02 sadece URL biçimini (http/https) doğrular.
- `ayarlar.yaml` yoksa, `urller.txt`'de hiç adres yoksa ya da dosyalarda hata varsa çıkış kodu 2. İki dosyanın bütün hataları tek seferde gösterilir.
- `ayarlar.yaml`'ın her seviyesinde bilinmeyen anahtar hatadır. `sayfalar` anahtarları geçerli URL olmalı.
- `kapali_kontroller` adları İP-06'da, `edge_ekranlari`'nın `ekranlar` içinde olması İP-04'te denetlenir.
- Ekran etiketi `1920x1080`; ölçek 1 değilse `1536x864@1.25`.
- Kodda ayarlar İngilizce alan adlarıyla `Settings` tipine çevrilir (`src/config/settings.ts`).
- Örnek `urller.txt` ve `ayarlar.yaml` repoya eklenmedi (test adresi henüz belli değil).

### İP-03 — Ortam ve adres çevirme

**Bağımlılık:** İP-02 · **Süre:** ~0,5 gün

`src/config/environment.ts`: URL'den ürünü bulma, alan adını seçilen ortama çevirme, `--ortam` seçeneği, canlı onayı, paralellik sınırı ve engelli adresler.

- [x] Canlı adres test ortamına, test adresi canlıya doğru çevriliyor; yol ve parametreler korunuyor.
- [x] Test adresi olmayan ürün testte atlanıyor ve uyarı listesine giriyor.
- [ ] `--ortam canli` başlamadan e/h soruyor; "h" cevabında 4 koduyla çıkıyor; canlıda paralellik 2'yi geçmiyor. *(Testler ve Mac terminali tamam. Windows'ta `denetle-canli.bat` ile denemesi ertelendi: Windows denemeleri toplu olarak en sonda yapılacak.)*
- [x] Engelli adresle eşleşen satır varsa tarama başlamadan 4 koduyla çıkıyor.

**Plan kararları**

- Ortamı sadece `--ortam` bayrağı belirler. `ayarlar.yaml`'da `ortam: canli` hata verir (kod 2); alan sadece `test` alabilir.
- Ürün, URL'nin host'u (port dahil) ve yol önekiyle bulunur, protokol önemsenmez. Birden fazla ürün uyarsa en uzun yol öneki kazanır. Çeviride kaynak adresin origin ve yol öneki hedef adresinkiyle değiştirilir; yolun kalanı, parametreler ve `#` korunur.
- Hiçbir ürüne uymayan URL satır numarasıyla hata verir (kod 2). Bir ürünün `test` ve `canli` adresi aynıysa hata verir (kod 2).
- Test adresi olmayan ürün için ürün başına bir uyarı yazılır (atlanan satırlarla). Taranacak adres kalmazsa kod 2.
- `engelli_adresler` girdisi büyük-küçük harf ayrımı yapılmadan metin olarak aranır: hem `urller.txt`'deki adreste hem ortama çevrilmiş adreste. Eşleşme varsa onay sorulmadan kod 4.
- Canlı onayında sadece "e" ya da "evet" onaydır; başka her cevap, cevapsız kapanma (Ctrl+D) ve etkileşimli terminalin olmaması kod 4 verir.
- Canlıda `paralel` 2'den büyükse 2 kullanılır ve bilgi mesajı yazılır.

### İP-04 — Çalıştırma planı ve sayfa açma

**Bağımlılık:** İP-03 · **Süre:** ~1,5 gün

`src/runner/plan.ts`, `pool.ts`, `page.ts`: URL × ekran × tarayıcı kombinasyonları, Edge budaması, `--hizli`, `--grep`, `--gorunur`; kurulu tarayıcıyı `channel` ile açma; `ready` ya da yükleniyor göstergesini bekleme; sona kadar kaydırma; izinli ön adımlar; birim başına ekran görüntüsü.

- [x] Fixture sunucusundaki 3 sayfa, 4 ekran ve 2 tarayıcıyla beklenen sayıda birim üretiyor (Edge budaması dahil).
- [x] Kurulu olmayan tarayıcı atlanıyor ve uyarı veriliyor; Playwright tarayıcı indirmiyor. *(Mac'te Edge yokken denendi. Edge'in kurulu olduğu Windows'ta Edge birimlerinin gerçekten çalıştığının denemesi ertelendi: Windows denemeleri toplu olarak en sonda yapılacak.)*
- [x] `ready` seçicisi gelmezse birim 30 saniyede zaman aşımı hatasıyla bitiyor, diğer birimler devam ediyor.
- [x] Her birim için `ekranlar/` altında tam sayfa görüntü oluşuyor.

**Plan kararları**

- Birim sırası: adres, tarayıcı, ekran. Chrome bütün ekranlarda, Edge sadece `edge_ekranlari`'nda; tablet ve mobil (`ekran: tumu`) sadece Chrome'da. `edge_ekranlari`'nda olup `ekranlar`'da olmayan ekran hata verir (kod 2).
- `--hizli`: 1920x1080 ve Chrome (1920x1080 `ekranlar`'da olmasa bile). `--gorunur`: tarayıcı görünür, paralellik 1.
- `--grep`: büyük-küçük harf duyarsız; `urller.txt`'deki adreste ya da ortama çevrilmiş adreste geçmesi yeter. Eşleşen adres yoksa kod 2. Canlı onayı `--grep` uygulandıktan sonraki adres sayısıyla sorulur.
- Her tarayıcı bir kez açılır (`channel`), her birim kendi context'inde (ekran boyutu ve ölçekle) çalışır. Açılamayan tarayıcı uyarıyla atlanır; hiçbiri açılamazsa kod 2.
- Hazır bekleme: `ready` varsa görünür olması 30 sn beklenir. Yoksa ağın durulması (en fazla 10 sn, aşılırsa hata değil) ve kodda sabit yükleniyor gösterge listesinin (`LOADING_SELECTORS`, `src/runner/page.ts`) kaybolması beklenir; gösterge 30 sn'de kaybolmazsa birim hata alır. `ayarlar.yaml` değişmedi.
- `sayfalar` anahtarı `urller.txt` satırları gibi seçilen ortama çevrilip taranan adresle eşleşir (sondaki `/` önemsiz). Ön adımlardan sonra hazır bekleme tekrarlanır.
- Kaydırma ekran yüksekliği adımlarıyla yapılır (en fazla 50 adım). Sona gelince geç yüklenen içerik için kısa süre beklenir, yükseklik değişmediyse başa dönülür.
- Hata olsa da sayfa açıksa ekran görüntüsü alınır. `UnitResult.screenshot` rapor klasörüne göreli yoldur (`ekranlar/001-<ürün>-<yol>-<ekran>-<tarayıcı>.png`; `@` yerine `_`, Türkçe karakter ve boşluk yok).
- Rapor klasörü `raporlar/<YYYY-AA-GG_SSDD>-<ortam>-<isletim-sistemi>/`; aynı dakikada ikinci çalıştırmaya `-2` eklenir. `sonuc.json` İP-06'da yazılır.
- İP-04'te birim hataları konsola yazılır, çıkış kodu 0 kalır (kod 1 İP-13'te). Giriş yok (İP-05).
- Testler için bağımlılıksız statik sunucu `tests/helpers/staticServer.ts` İP-04'te eklendi; İP-06 genişletir. Tarayıcı testleri (`tests/runner.test.ts`) kurulu Chrome ister, Chrome yoksa atlanır.
- `tsconfig`'e `DOM` tipleri eklendi (tarayıcıda çalışan kodun tip kontrolü için).

### İP-05 — Giriş ve oturum

**Bağımlılık:** İP-04 · **Süre:** ~1 gün

`src/auth/login.ts`: "Giriş akışı"ndaki 6 adım. Test için fixture sunucusunda basit bir giriş sayfası kullanılır.

- [x] İlk çalıştırmada kullanıcı adı ve gizli şifre soruluyor, oturum `.oturum/<ürün>-<ortam>.json`'a yazılıyor.
- [x] İkinci çalıştırmada şifre sorulmuyor.
- [x] Yanlış şifrede 3 koduyla, ne yapılacağını söyleyen bir mesajla çıkıyor.
- [x] Süresi dolmuş oturum fark ediliyor ve bir kez yenileniyor.
- [x] Şifre hiçbir dosyada, logda ve raporda yer almıyor (testle aranır).
- [ ] Şeffaflık Platformu test ortamında gerçek giriş elle denendi. *(Ertelendi: Şeffaflık test ortamının adresi henüz belli değil, bkz. Açık sorular.)*

**Plan kararları**

- Giriş gerekip gerekmediği ve kayıtlı oturumun geçerliliği, ürün ve ortam başına listedeki ilk sayfa (varsa kayıtlı oturumla) açılarak anlaşılır. Şifre alanı (`giris.sifre_alani` ya da `input[type=password]`) görünürse, ya da `basari_isareti` tanımlı olup görünmezse giriş yapılır. Giriş sayfası çıkmazsa hiçbir şey sorulmaz (giriş istemeyen ürün). `basari_isareti` yoksa form için 3 sn beklenir.
- Kimlik sırası: `.env` → ortam değişkeni → soru (kullanıcı adı görünür, şifre gizli; `@inquirer/prompts` 7.x, çünkü 8.x Node ^20.17 / ^22.13 istiyor). Sadece eksik olan sorulur. Soru sorulamazsa (terminal yok, Ctrl+C) kod 3 ve `.env` önerisi. `.env` bağımlılıksız küçük bir ayrıştırıcıyla okunur.
- Form şifre alanında Enter ile gönderilir (giriş, Değişmez kural 1'in doğal istisnası). Kullanıcı adı alanı yoksa şifreden önceki en yakın görünür text/email/tel alanı, o da yoksa ekranda en yakın olanı kullanılır.
- Başarı: `basari_isareti` görünür; o yoksa adres giriş sayfasından çıktı ve şifre alanı kayboldu (30 sn). Değilse kod 3. Giriş hata mesajlarına Playwright hata metni eklenmez (yazılan değeri içerebilir).
- CAPTCHA ve SMS kodu kodda sabit bir listeyle (`CHALLENGE_SELECTORS`, `src/auth/login.ts`) tanınır: giriş sayfasında ya da şifre gönderildikten sonra görülürse görünür tarayıcı açılır, kullanıcı girişi elle bitirir (en fazla 5 dk). `ayarlar.yaml` değişmedi.
- Oturum Playwright `storageState` olarak `.oturum/<ürün>-<ortam>.json`'a yazılır (izin 0600); Chrome ve Edge aynı dosyayı kullanır. Şifre sadece bellekte tutulur.
- Tarama sırasında giriş sayfasına dönen birim için oturum çalışmada bir kez yenilenir (paralel birimler aynı yenilemeyi bekler) ve birim bir kez yeniden çalışır. Yenileme başarısızsa o birimler hata alır, çalışma sonunda kod 3.
- `--oturumu-sifirla` bu çalışmada kullanılacak ürün ve ortamların oturum dosyalarını siler.
- Sıra: canlı onayı → tarayıcılar → giriş (ürün ürün) → tarama. Giriş başarısızsa tarama başlamaz, kod 3.
- Fixture sunucusu (`tests/helpers/staticServer.ts`) isteğe bağlı basit girişle genişletildi (`POST /giris/gonder`, çerez, `expireSessions()`).

### İP-06 — Kontrol altyapısı ve fixture'lar

**Bağımlılık:** İP-04 · **Süre:** ~1 gün

`src/checks/index.ts` (kayıt ve çalıştırma), sayfa olaylarını toplayan `PageEvents`, testler için yerel statik sunucu, kontrol test yardımcısı ve `sonuc.json` (`RunResult`) yazımı. Henüz gerçek kontrol yok, sadece örnek bir `deneme` kontrolü.

- [x] Bir kontrol eklemek tek dosya ve `index.ts`'de tek satır.
- [x] Bir kontrol hata fırlatırsa birim çökmüyor; hata `UnitResult.error`'a yazılıyor.
- [x] `kapali_kontroller`'deki kontrol çalışmıyor.
- [x] `sonuc.json` `RunResult` tipine uyuyor ve işletim sistemini içeriyor. *(Mac'te `macos` ile denendi; Windows'ta `windows` yazdığının elle denemesi diğer Windows denemeleriyle birlikte en sona bırakıldı, `currentOs` birim testiyle korunuyor.)*

**Plan kararları**

- Kontroller `src/checks/index.ts`'deki `CHECKS` listesinde, çalışma sırasıyla kayıtlı. Yeni kontrol: `src/checks/<id>.ts` ve listeye bir satır. `Check`, `CheckContext` ve `PageEvents` `src/types.ts`'de.
- Örnek `deneme` kontrolü kayıtlı: sadece görünür `[data-denetci-deneme]` öğelerini bulur (önem `bilgi`), gerçek sayfalarda bulgu üretmez. İP-07'de silindi (yerine `sessiz-hata`).
- Kontroller kaydırmadan sonra, ekran görüntüsünden önce çalışır. Sayfa açılamadıysa (zaman aşımı, giriş sayfası, ön adım hatası) hiç çalışmaz.
- Hata fırlatan ya da 60 sn'de bitmeyen kontrolün hatası `UnitResult.error`'a "'<id>' kontrolü çalışamadı: <mesaj>" olarak yazılır (birden fazlaysa `; ` ile); diğer kontroller çalışır, bulguları kaydedilir.
- `kapali_kontroller`'de tanınmayan ad kod 2 verir ve geçerli adları listeler.
- `PageEvents` sayfa açılmadan dinlenmeye başlar ve ham toplanır, filtre yok: `consoleErrors` (sadece `error` türü), `pageErrors`, `failedRequests`, `errorResponses` (durum ≥400). `yok_sayilacak_hatalar` ve tekilleştirme İP-07'de.
- `sonuc.json` (`src/report/result.ts`) tarama bitince rapor klasörüne yazılır (oturum yenileme hatası olsa da); giriş baştan başarısızsa tarama başlamadığı için yazılmaz. `startedAt` UTC ISO zamanı. Konsoldaki "Bitti:" satırı bulgu sayısını ve rapor klasörünü gösterir; çıkış kodu bulgudan etkilenmez (İP-13).
- Kontrol test yardımcısı `tests/helpers/checkHarness.ts`: kontrolü fixture sayfasında gerçek `runUnit` yolundan (bekleme, kaydırma, olaylar) çalıştırır. `sonuc.json` testlerde `tests/helpers/runResultSchema.ts` (zod) ile doğrulanır. Fixture'lar `tests/fixtures/kontroller/` altında. Statik sunucuda değişiklik gerekmedi.

## İş paketleri — Aşama 2: ilk kontroller ve rapor

Aşama 2 bittiğinde günlük kullanıma hazır ilk sürüm çıkar. Toplam yaklaşık 7,5 gün. Aşama 1 ile birlikte ilk sürüm yaklaşık 13 iş günü sürer; günlük işlerin yanında 3–4 hafta.

Kontrol paketlerinin (İP-07 – İP-10) ortak kabul kriterleri:

- [x] Her kontrol için en az bir pozitif ve bir negatif fixture var; testler ikisinde de doğru sonuç veriyor.
- [x] "Kontroller" tablosundaki "Hariç" sütununun her maddesi için bir negatif test var.
- [x] Bulgu mesajı Türkçe tek cümle; `selector` ve mümkünse `box` dolu.

*(Altı kontrolün hepsi için sağlandı: `sessiz-hata` (İP-07), `bozuk-metin` ve `turkce-karakter` (İP-08), `yatay-tasma` ve `kirpik-metin` (İP-09), `kirik-gorsel` (İP-10). Tek fark: `sessiz-hata` bulgusu bir sayfa öğesine bağlı olmadığı için `selector` ve `box` yerine `details.anahtar` doludur.)*

### İP-07 — Sessiz hatalar

**Bağımlılık:** İP-06 · **Süre:** ~0,5 gün

`sessiz-hata`: console hatası, yakalanmamış JS hatası, başarısız istek ve 400 üstü yanıtlar. Aynı hata aynı birimde bir kez raporlanır.

- [x] Fixture'daki JS hatası ve 404 raporlanıyor; `yok_sayilacak_hatalar`'daki raporlanmıyor.

**Plan kararları**

- Kontrol `src/checks/sessiz-hata.ts`, `CHECKS`'te kayıtlı; örnek `deneme` kontrolü ve fixture'ları silindi (`kapali_kontroller: [deneme]` artık kod 2). Olaylar kontrol çalışana kadar (kaydırma sonrası) toplananlardır.
- Dört tür, hepsi `kritik`. Anahtar ve mesaj:
  - **konsol:** `konsol <metin>`, "Konsolda hata var: <metin>."
  - **js:** `js <mesaj>`, "Yakalanmamış JavaScript hatası: <mesaj>."
  - **istek:** `istek <METHOD> <url> <hata>`, "İstek tamamlanamadı (<hata>): <METHOD> <url>."
  - **yanıt:** `yanit <durum> <METHOD> <url>`, "Sunucu <durum> yanıtı döndü: <METHOD> <url>."

  Metin tek satıra indirilir ve 200 karakterde `…` ile kesilir. Sıra: konsol, js, istek, yanıt; her türde ilk görülme sırası.
- `selector` boş kalır, kimlik `details.anahtar`'dadır. `details` alanında `tur`, `anahtar`, `tekrar` ve türe göre `url`, `durum` ya da `konum` bulunur.
- Tekilleştirme: aynı anahtarlı hata birimde bir bulgu olur, sayısı `details.tekrar`'a yazılır. Anahtardaki URL'den sorgu ve `#` atılır, mesajda tam URL kalır.
- `yok_sayilacak_hatalar`: büyük-küçük harf duyarsız metin araması; Türkçe ı/İ de i sayılır, böylece "KONSOL HATASI" ile "konsol hatası" eşleşir. Hatanın URL'sinde, mesajında, konumunda ya da ağ hata metninde geçen girdi o hatayı eler.
- Chrome'un "Failed to load resource" konsol satırı raporlanmaz, çünkü aynı istek ağ hatası olarak raporlanır. `net::ERR_ABORTED` (iptal edilen istek) raporlanmaz.
- Playwright `favicon.ico` için `response` olayı vermez. Chrome favicon 404'ünü sadece "Failed to load resource" satırıyla bildirir, o da elenir. Varsayılan `favicon.ico` girdisi yine de kalır.
- Testler: `tests/sessizHata.test.ts` (tarayıcısız saf fonksiyon ve gerçek Chrome), fixture'lar `kontroller/sessiz-hata-var.html` ve `sessiz-hata-yok.html`.

### İP-08 — Bozuk metin ve Türkçe karakter

**Bağımlılık:** İP-06 · **Süre:** ~1 gün

`bozuk-metin` ve `turkce-karakter`. Desenler kodda sabit bir listede tutulur ve testlerle korunur.

- [x] "3.400,00", e-posta ve URL bulgu üretmiyor; "NaN MWh" ve "btn.save.label" üretiyor.
- [x] `Ã¼` ve `�` içeren fixture yakalanıyor, doğru Türkçe metin (İş, çıkış, Öğle) yakalanmıyor.

**Plan kararları**

- Kontroller `src/checks/bozuk-metin.ts` ve `src/checks/turkce-karakter.ts`, `CHECKS`'te `sessiz-hata`'dan sonra kayıtlı. İkisi de `kritik`.
- Metin toplama ortak yardımcıda (`src/checks/dom.ts`, `collectTextSamples`), desen eşleştirme Node tarafında saf fonksiyonlarla (`brokenTextFindings`, `mojibakeFindings`).
  - Toplanan: görünür öğelerin (kutusu sıfır değil, `display:none`, `visibility:hidden`, `opacity:0` değil) doğrudan metni ve `placeholder`, `title`, `aria-label`, `alt` öznitelikleri. Sayfa sona kadar kaydırıldığı için ekran dışındakiler de dahil.
  - `script`, `style`, `noscript`, `template` içi ve `input`, `textarea`, `select` değerleri okunmaz (Hariç: input değerleri); bu öğelerin öznitelikleri okunur.
  - `code`, `pre`, `kbd`, `samp` içindeki metni `bozuk-metin` atlar (Hariç: kod blokları); `turkce-karakter` atlamaz.
- Ham çeviri anahtarı: en az 3 parça (iki nokta), küçük harfle başlar, sonraki parçalar harf ya da `_` ile başlar, boşluk yok. `btn.save.label` yakalanır; `user.name`, `Node.js`, `U.S.A.`, `v1.2.3`, `3.400,00` ve dosya adı gibi olanlar (`jquery.min.js`) yakalanmaz.
- Eşleşmeden önce metinden URL'ler, e-postalar ve son parçası bilinen bir üst alan adı olan alan adları (`seffaflik.epias.com.tr`) ayıklanır.
- `undefined`, `NaN`, `null`, `Invalid Date` tam kelime ve büyük-küçük harf duyarlı (`Null`, `nullable` yakalanmaz); `[object Object]` birebir; `{{…}}` doldurulmamış şablon.
- `turkce-karakter` kalıpları: UTF-8 Türkçe harflerin Windows-1252 sanılmasıyla oluşanlar (`Ã§ Ã‡ ÄŸ Äž Ä± Ä° Ã¶ Ã– ÅŸ Åž Ã¼ Ãœ`), Latin-1 sanılınca oluşan `Ã`/`Ä`/`Å` + kontrol karakteri ve `�`. ISO-8859-9 karışması (`ð`, `þ`, `ý`) alınmaz.
- Aynı kontrol, desen, kaynak ve metin birimde tek bulgu olur: ilk öğenin `selector` ve `box`'ı, sayısı `details.tekrar`'da. `details`: `desen`, `metin`, `kaynak`, `tekrar`.
- Mesajlar: "Sayfada 'NaN' görünüyor: "NaN MWh".", "Ham çeviri anahtarı görünüyor: "btn.save.label".", "Bozuk Türkçe karakter: "Ã¼rÃ¼n"."; öznitelikte bulunana " (placeholder özniteliği)" eklenir. Metin 120 karakterde `…` ile kesilir.
- Stabil seçici (İP-09/10 da kullanır): tekil ve otomatik üretilmiş görünmeyen `id`, yoksa tekil `data-testid`, yoksa en yakın böyle atadan (ya da `body`'den) `tag:nth-of-type(n)` zinciri. `box` belge koordinatlarındadır (tam sayfa görüntüyle uyumlu).
- tsx `keepNames` ile derlediği için `page.evaluate`'e verilen fonksiyonlar tarayıcıda olmayan `__name`'i çağırır; `dom.ts` önce sayfaya kimlik fonksiyonu olarak `__name` tanımlar (DOM'a dokunmaz).
- Testler: `tests/bozukMetin.test.ts`, `tests/turkceKarakter.test.ts`, `tests/dom.test.ts`; fixture'lar `kontroller/bozuk-metin-var|yok.html`, `turkce-karakter-var|yok.html`, `dom-secici.html`. Gerçek Chrome testleri paralel yükte 5 sn'yi aşabildiği için vitest test süresi 30 sn'ye çıkarıldı.

### İP-09 — Yatay taşma ve kırpılmış metin

**Bağımlılık:** İP-06 · **Süre:** ~1,5 gün

`yatay-tasma` ve `kirpik-metin`. Taşmada sadece en dıştaki suçlu element raporlanır; iç içe her element ayrı bulgu olmaz.

- [x] Taşan fixture tek bulgu üretiyor; kendi içinde kaydırılan tablo bulgu üretmiyor.
- [x] Kırpılmış kolon başlığı yakalanıyor; `title` ile tam metni verilen başlık "bilgi" öneminde.

**Plan kararları**

- Kontroller `src/checks/yatay-tasma.ts` ve `src/checks/kirpik-metin.ts`, `CHECKS`'te `turkce-karakter`'den sonra kayıtlı. İkisi de `orta` (`kirpik-metin` ipucu varsa `bilgi`).
- Ortak tarayıcı yardımcıları (`isVisible`, `selectorFor`, `boxFor`) `src/checks/dom.ts` > `installDomHelpers` ile sayfaya JS globali (`globalThis.__uiDenetci`) olarak tanımlanır; DOM'a dokunmaz. `collectTextSamples` (İP-08) de bunu kullanır.
- **yatay-tasma:** sağ kenarı (belge koordinatında) `documentElement.clientWidth`'i 1 px'ten fazla aşan görünür öğeler aday. `overflow-x` değeri `visible` olmayan bir atanın (`html` ve `body` hariç) içindekiler alınmaz: içerik kabın içinde kayar ya da kırpılır, kap taşıyorsa kap raporlanır. En dıştaki suçlu: ebeveyni taşmayan (ya da ebeveyni `body` olan) aday; iç içe zincirden tek, bağımsız taşmalardan ayrı bulgu.
  - `html`/`body` `overflow-x: hidden` yüzünden sayfa kaymasa da taşan öğe raporlanır (içerik kesilir).
  - Mesaj: "Öğe sayfanın sağ kenarını 240 px aşıyor, sayfa yatay kayıyor." ya da "…, taşan kısım kesilip görünmüyor." `details`: `tasma`, `ekranGenisligi`, `sayfaGenisligi`, `kayiyor` (evet/hayir).
- **kirpik-metin (HTML):** görünür, `overflow-x` hidden ya da clip (ellipsis de bunu ister), içeriği metin (doğrudan metin düğümü var ya da bütün çocukları `display: inline`) ve `scrollWidth > clientWidth + 1`. Böylece `overflow:hidden` kaydırıcı ve kart kapları alınmaz. İç içe adaylardan içteki raporlanır. `input`, `textarea`, `select` alınmaz. Sadece yatay kırpma; dikey (`line-clamp`) alınmaz.
- **kirpik-metin (grafik):** SVG `<text>` metni `…`/`...` ile bitiyorsa (kütüphane kısaltmış) ya da kutusu kendi `<svg>`'sinin dışına taşıyorsa bulgu (`<title>` içeriği metinden çıkarılır). Canvas ile çizilen grafiklerin yazısı okunamaz, kapsam dışı.
- **İpucu (Hariç → `bilgi`):** en yakın `title`, `data-tooltip`, `data-original-title`, `data-bs-original-title` ya da `aria-label` taşıyan öğe (kendisi ya da atası) görünen metnin tamamını içeriyorsa; SVG'de `<text>`'in ya da en yakın `<g>`'nin `<title>` çocuğu varsa.
- Tekrar: satır (`tr`) ve liste öğesi (`li`) sırası atılınca aynı seçici deseni ve aynı önemdeki bulgular tek bulgu olur (ilk öğenin `selector` ve `box`'ı, sayısı `details.tekrar`'da); kolon sırası korunur.
- Mesaj: "Metin kırpılmış: "…"." ya da "Metin kırpılmış, tam hali ipucunda var: "…"." (120 karakterde kesilir). `details`: `metin`, `tur` (html/svg), `ipucu` (öznitelik ya da `yok`), `tekrar`; HTML'de ve taşan SVG'de `gerekenGenislik`/`gorunenGenislik`, SVG'de `neden` (kisaltilmis/tasiyor).
- Testler: `tests/yatayTasma.test.ts`, `tests/kirpikMetin.test.ts`, `tests/dom.test.ts`; fixture'lar `kontroller/yatay-tasma-var|gizli|yok.html`, `kirpik-metin-var|yok.html`.

### İP-10 — Kırık görsel ve ikon

**Bağımlılık:** İP-06 · **Süre:** ~0,5 gün

`kirik-gorsel`. Kontrol, sayfa sona kadar kaydırıldıktan sonra çalışır.

- [x] Bozuk `src`'li görsel ve yüklenmeyen ikon fontu yakalanıyor; lazy görsel yanlış alarm üretmiyor.

**Plan kararları**

- Kontrol `src/checks/kirik-gorsel.ts`, `CHECKS`'te `kirpik-metin`'den sonra kayıtlı, önem `orta`. Bulgu sırası: önce görseller, sonra yazı tipleri; ikisi de belge sırasıyla.
- **Görsel:** `img`. Bulgu olması için:
  - `currentSrc` dolu;
  - yüklenmesi bitmiş (`complete`) ve `naturalWidth === 0`;
  - gizli değil: `display:none`, `visibility:hidden` ve `opacity:0` hariç. Boyutu sıfır olan, örneğin `alt=""` olduğu için çizilmeyen kırık görsel yine raporlanır.
  - `img.decode()` reddediyor. Sıfır boyutlu geçerli SVG'nin (ör. izleme pikseli) `naturalWidth` değeri de 0 olur, bu yüzden yanlış alarmı `decode()` önler.
- Aynı adresli görseller tek bulgu olur: ilk görselin `selector` ve `box`'ı, sayısı `details.tekrar`'da.
- **Lazy (Hariç):**
  - yüklenmesi bitmemiş görsel (`complete === false`; tetiklenmemiş `loading="lazy"` ya da hâlâ yükleniyor) alınmaz;
  - `src`'siz görsel (JS ile yüklenen lazy görselin `data-src` yer tutucusu) alınmaz;
  - kaydırmayla yüklenen lazy görsel normal görsel gibi denetlenir.
- **Yazı tipi:** ikon ve metin fontu ayrımı yapılmaz.
  - `document.fonts.ready` en fazla 5 sn beklenir. Sonra durumu `error` olan aileler alınır.
  - Bulgu için ailenin görünür bir öğede kullanılması gerekir: öğenin kendi metninde ya da `::before`/`::after` içeriğinde, hesaplanan `font-family` listesindeki ilk ad olarak.
  - Her aile tek bulgu olur: ilk öğenin `selector` ve `box`'ı, kullanan öğe sayısı `details.tekrar`'da.
  - Kullanılmayan yazı tipi bulgu üretmez; bu durumda istek hatası `sessiz-hata`'da kalır.
  - `@font-face` yedek kaynakla yüklenirse durum `loaded` olur, bulgu çıkmaz.
- **Mesajlar:**
  - "Görsel yüklenemedi: "yok.png"." Gösterilen ad, adresin sorgusuz son yol parçasıdır.
  - "Yazı tipi yüklenemedi: "Ikonlar"; ikonlar ve metin yedek yazı tipiyle görünüyor."
- **`details`:**
  - Görselde `tur: gorsel`, `adres`, `alt` (yoksa `yok`) ve `tekrar`.
  - Yazı tipinde `tur: yazi-tipi`, `yaziTipi` ve `tekrar`.
- **Kapsam dışı:** CSS `background-image`, canvas ve SVG `<image>`.
- **`sessiz-hata` ile çakışma:** 404 dönen görsel ve yazı tipi iki kontrolde ayrı bulgu verir. `yok_sayilacak_hatalar` sadece `sessiz-hata` içindir.
- **Testler ve fixture'lar:**
  - Testler: `tests/kirikGorsel.test.ts` ve `tests/dom.test.ts`. `dom.test.ts`, negatif fixture'ın Hariç durumlarını gerçekten içerdiğini de doğrular: tetiklenmeyen lazy, sıfır boyutlu SVG, yedekli ve kullanılmayan yazı tipi.
  - Fixture'lar: `kontroller/kirik-gorsel-var|yok.html`, `gorsel.svg` ve `gorsel-sifir.svg`.
  - `tests/checkRunner.test.ts`'in varsayılan kayıt testi artık `sessiz-hata` bulgularını sayıyor, çünkü 404 görseller `kirik-gorsel`'e de takılıyor.

### İP-11 — Kanıt: kırmızı kutulu ekran görüntüsü

**Bağımlılık:** İP-09 · **Süre:** ~1 gün

`src/evidence/screenshot.ts`: `box`'ı olan bulgular için sayfaya geçici overlay ekleyip tam sayfa görüntü alır, sonra overlay'i kaldırır. Bulgu başına kırpılmış yakın görüntü de üretilir.

- [x] Taşma fixture'ının görüntüsünde suçlu element kırmızı kutuyla ve kontrol adıyla işaretli.
- [x] Overlay sonraki kontrolleri etkilemiyor (kontroller görüntüden önce çalışır).

**Plan kararları**

- **Tek tam sayfa görüntü:** kutulu görüntü düz görüntünün yerine geçer (`UnitResult.screenshot`). Kutulu bulgu yoksa ya da sayfa açılamadıysa görüntü düz alınır.
- **Etiket:** kontrolün kimliği (ör. `yatay-tasma`). Aynı kutudaki bulguların kimlikleri tek etikette virgülle birleşir.
- **Yakın görüntü yolu:** `Finding`'e isteğe bağlı `screenshot?: string` eklendi (rapor klasörüne göreli). `box`'ı olmayan bulgu (`sessiz-hata`) bu alanı almaz.
- **Sıra:** kaydırma → kontroller → kanıt (`src/evidence/screenshot.ts` > `captureEvidence`). Kanıt adımı sayfayı başa kaydırır, kutuları ekler, tam sayfa ve yakın görüntüleri alır, kutuları `finally` içinde kaldırır.
- **Çizim:** kutular `<html>`'e eklenen tek bir kapta (`data-ui-denetci-kanit`), `position:absolute`, belge koordinatında (`boxFor` ile aynı), en üstte ve fareyi engellemeden durur. Çerçeve 3 px `#e00000`, öğenin dışına çizilir. Etiket kutunun üstünde kırmızı zemin üzerine beyaz yazıdır; sayfanın en üstündeki kutuda içeri alınır. Boyutu sıfır olan kutu en az 8×8 px çizilir.
- **Yakın görüntü:** Playwright `screenshot({ clip, fullPage: true })` ile, kutunun çevresinde 80 px pay, sayfa sınırlarında kesilir; görüntüde yalnızca o bulgunun kutusu görünür. Dosya adı tam sayfa görüntünün adına `-k01`, `-k02`… eklenerek türer. Birim başına en fazla 30 yakın görüntü alınır.
- **Hata:** kanıt adımı birimi çökertmez; sorun `UnitResult.error`'a eklenir ("Kanıt görüntüsü alınamadı: …" ya da "Ekran görüntüsü alınamadı: …"), bulgular korunur. Kutular eklenemezse düz görüntü alınır.
- **Bağımlılık yok:** testlerde PNG tarayıcıdaki canvas ile okunur.
- **Testler:** `tests/evidence.test.ts` (saf hesaplar; gerçek Chrome'da taşma fixture'ında kırmızı çerçeve, etiket ve yakın görüntü pikselleri; kanıttan sonra DOM'un ve `yatay-tasma`/`kirpik-metin` sonuçlarının değişmemesi; kontrol sırasında sayfada kutu olmaması; 30 sınırı; hata durumu). `tests/helpers/checkHarness.ts` artık `screenshot` ve `reportDir` döner; `runResultSchema` `finding.screenshot`'ı tanır.

### İP-12 — HTML rapor

**Bağımlılık:** İP-11 · **Süre:** ~2 gün

`src/report/`: `sonuc.json`'dan dış bağımlılığı olmayan, çevrimdışı açılan `rapor.html`. İçerik "Rapor ve çıktılar"da tanımlı. Bittikten sonra varsayılan tarayıcıda açılır.

- [x] Özet, sayfa × ekran tablosu, filtreler ve bulgu detayları çalışıyor.
- [x] Kopyala ve gizle butonları panoya doğru metni koyuyor.
- [x] Rapor klasörü başka bir bilgisayara taşınınca görseller açılıyor. *(Görseller göreli yolla bağlı; taşınan klasör testte açılıyor. Başka bilgisayarda deneme Windows denemesiyle birlikte yapılacak.)*
- [ ] Rapor Windows'ta ve Mac'te kendiliğinden açılıyor. *(Ertelendi: Windows denemesi. Mac'te denendi: rapor varsayılan tarayıcıda kendiliğinden açıldı.)*

**Plan kararları**

- **Dosyalar:** `src/report/html.ts` (`renderReport` saf, `writeReport`), `src/report/assets.ts` (satır içi CSS ve sayfa betiği), `src/report/fingerprint.ts`, `src/util/openFile.ts`. `cli.ts` `sonuc.json`'dan sonra `rapor.html`'i yazar ve `CliIo.openReport` ile açar.
- **Parmak izi (İP-13 de kullanır):** `checkId`, ürün, yol (`pathname + search`, `#` atılır), ekran etiketi, tarayıcı ve seçici `\n` ile birleştirilir; seçici yoksa `details.anahtar`. SHA-1 özetinin ilk 16 hanesi. Ortam girdiye alınmaz (raporlar ortam başına ayrı klasörde).
- **Yeni / devam eden / çözülen:** rapor durumu isteğe bağlı `ReportComparison`'dan alır (parmak izi → `yeni` | `devam-eden`, artı çözülen sayısı). Verilmezse önceki çalıştırma yokmuş gibi hepsi yeni, devam eden ve çözülen 0. İP-13 gerçek karşılaştırmayı verir.
- **Süre:** `RunResult`'a `finishedAt` eklendi; özet `finishedAt - startedAt` farkını "3 dk 12 sn" biçiminde yazar.
- **Çevrimdışı:** CSS ve JS satır içi, dış kaynak yok. Bütün değişken metinler kaçışlanır. Görseller rapor klasörüne göreli ve `loading="lazy"`. Sayfa betiği düz JS'dir (TS'den dönüştürülmez).
- **Özet:** sayfa, birim, hatalı birim; kritik, orta, bilgi; yeni, devam eden, çözülen; süre, ortam, işletim sistemi.
- **Sayfa × ekran tablosu:** satırlar adres, sütunlar ekran etiketi. Hücrede her tarayıcı için bir rozet (`Chrome 2`, `Edge hata`); renk en ağır önemi gösterir, rozet birimin bölümüne çapa bağlantısıdır.
- **Filtreler:** kritik, orta, bilgi kutucukları ve "Sadece yeniler". Görünür bulgusu kalmayan birim bölümü gizlenir; hatalı birim ve baştan bulgusuz birim görünür kalır. Görünen bulgu sayısı yazar.
- **Bulgu kartı:** önem ve durum rozeti, kontrol kimliği, mesaj, seçici ve `details` tablosu, yakın görüntü (tıklanınca tam sayfa görüntü açılır; yakın görüntüsü olmayan bulguda tam sayfa görüntü bağlantısı), parmak izi, Kopyala ve Gizle. Sıra: önem, sonra kontrolün bulgu sırası.
- **Kopyala metni** (Node'da üretilir): `[önem] kimlik: mesaj`, adres, ekran · tarayıcı · ortam · işletim sistemi, seçici (varsa), ayrıntılar, görüntü yolu, tarih, parmak izi; her biri ayrı satır.
- **Gizle metni:** `<parmak izi> | <tıklanan gün, YYYY-AA-GG> | <gerekçe yazın>`.
- **Pano:** önce `navigator.clipboard.writeText`, olmazsa gizli `textarea` ile `execCommand('copy')`. İkisi de olmazsa "Kopyalanamadı, metni elle seçin" yazar ve metin seçili bir kutuda açılır.
- **Açma:** `open` paketi (bağımlılık). Açılamazsa "Uyarı: rapor tarayıcıda açılamadı (…). Raporu elle açın: <yol>" yazılır, çıkış kodu değişmez. Son satır "Rapor: <rapor.html yolu>" gösterir.
- **Bilinen sınır:** aynı kontrolün aynı seçicideki iki ayrı bulgusu (ör. `bozuk-metin`'de aynı öğede iki farklı desen) aynı parmak izini alır; gizleme ikisini birlikte gizler.
- **Testler:** `tests/report.test.ts` (parmak izi, süre, özet, kopyala metni, kaçışlama ve dış kaynak yokluğu; gerçek Chrome'da `file://` ile özet, tablo, çapa, detaylar, filtreler, kopyala/gizle, pano yedekleri ve taşınan klasörde görseller), `tests/cli.test.ts` (rapor yazılıp bir kez açılıyor; açılamazsa uyarı, kod 0).

### İP-13 — Karşılaştırma, gizlenenler ve çıkış kodları

**Bağımlılık:** İP-12 · **Süre:** ~1 gün

Parmak izi, aynı ortam ve işletim sisteminin önceki `sonuc.json`'uyla karşılaştırma (Yeni / Devam eden / Çözülen), `gizlenenler.txt` ve çıkış kodları.

- [x] Değişiklik olmadan yapılan ikinci çalıştırmada 0 yeni bulgu.
- [x] Gizlenen bulgu raporda yeni olarak görünmüyor; 30 günü geçen gizleme yeniden görünür hale geliyor.
- [x] Yeni kritik bulgu varsa çıkış kodu 1, yoksa 0.
- [x] Test ve canlı raporları birbiriyle karşılaştırılmıyor.

*(Mac'te gerçek CLI ile fixture'larda denendi: ilk çalıştırma 44 yeni (18 kritik) ve kod 1; değişikliksiz ikinci çalıştırma 0 yeni ve kod 0; kritiklerin izleri gizlenenler.txt'ye yazılınca 18 gizlenen ve kod 0; tarih 31 gün önceye çekilince uyarı verildi ve bulgular yeniden göründü.)*

**Plan kararları**

- **Dosyalar:** `src/report/suppressions.ts` (`parseSuppressions` saf, `loadSuppressions`), `src/report/compare.ts` (`findPreviousResult`, `compareRuns` saf, `countNewCritical`, `hasNewCritical`). Parmak izi İP-12'deki `fingerprint()`'tir; birim kimliği (`unitKey`: ürün, yol, ekran etiketi, tarayıcı) aynı dosyada. `RunResult` değişmez: `sonuc.json` ham bulguları tutar, durumlar sadece rapora yazılır.
- **Önceki çalıştırma:** `raporlar/` altında adı `-<ortam>-<sistem>` (ya da `-<ortam>-<sistem>-N`) ile biten klasörlerin `sonuc.json`'u okunur. Dosyadaki `env` ve `os` de bu çalıştırmayla aynı olmalı; aralarından `startedAt`'ı en yeni olan seçilir, bu çalıştırmanın klasörü hariç. Okuma gevşek bir `zod` şemasıyla yapılır (sadece gereken alanlar; `finishedAt`'sız eski dosya da okunur). Okunamayan dosya uyarıyla atlanır, bir öncekine bakılır.
- **Durum:** geçerli gizleme → `gizlenen`; değilse aynı iz önceki çalıştırmada varsa `devam-eden`, yoksa `yeni`. Önceki çalıştırma yoksa hepsi `yeni`.
- **Çözülen:** sadece ortak birimler. Önceki bulgu, birimi (ürün + yol + ekran + tarayıcı) bu çalıştırmada hatasız tarandıysa ve izi artık yoksa çözülen sayılır. `--grep`/`--hizli` ile taranmayan ya da bu sefer hatalı birimin bulguları çözülmüş sayılmaz. Aynı iz bir kez sayılır.
- **gizlenenler.txt:** tarama başlamadan okunur, yoksa boş liste. Gerekçe `|` içerebilir (ilk iki `|`'den sonrası). Parmak izi büyük harfle yazılmışsa küçük harfe çevrilir. Aynı iz birden çok satırdaysa en yeni tarih geçerlidir.
  - Hatalı satır uyarıyla atlanır, tarama sürer: biçim bozuk, iz 16 onaltılık hane değil, tarih geçersiz ya da ileri tarihli, gerekçe boş ya da `<gerekçe yazın>`.
  - 30 gün: yerel takvim günüyle `bugün − tarih ≤ 30` geçerli, 31. gün süresi dolmuş.
- **Süresi dolan gizleme:** gizlemez; durum önceki çalıştırmaya göre (`yeni` ya da `devam-eden`) belirlenir, yani önceki çalıştırmada da olan bulgu çıkış kodunu 1 yapmaz. Konsolda her satır için "gizlenenler.txt, satır N: gizleme 30 günü geçti (tarih); bulgu yeniden gösteriliyor. Satırı silin ya da tarihi yenileyin." uyarısı, kartta "Gizleme süresi doldu (tarih): gerekçe" notu.
- **Rapor:**
  - `FindingStatus`'a `gizlenen` eklendi. `ReportComparison`'da `suppressed`, `expired` ve karşılaştırılan klasörün adı (`previous`) da var.
  - Başlıkta "Karşılaştırılan çalıştırma: <klasör>" ya da "Önceki çalıştırma yok; bütün bulgular yeni sayıldı."
  - Özette "gizlenen" kutusu. Kritik, orta ve bilgi sayıları ile tablo rozetleri gizlenenleri saymaz.
  - Gizlenen kart başta görünmez; "Gizlenenleri göster (N)" kutucuğu açılınca "Gizlendi (tarih): gerekçe" satırıyla görünür.
  - Birim içinde sıra: yeni, devam eden, gizlenen; sonra önem, sonra kontrolün bulgu sırası.
- **Konsol:** "Bitti" satırından sonra "Karşılaştırma (<klasör>): X yeni (Y kritik), Z devam eden, W çözülen, V gizlenen." ya da "Önceki çalıştırma bulunamadı (<ortam>, <sistem>); bütün bulgular yeni sayıldı: …".
- **Çıkış kodu:** gizlenmemiş, yeni ve kritik en az bir bulgu varsa 1. Giriş hatası (3) önce gelir. Rapor her durumda yazılır ve açılır.
- **Testler:**
  - `tests/suppressions.test.ts`: ayrıştırma, 30/31 gün sınırı, hatalı satır uyarıları, aynı iz.
  - `tests/compare.test.ts`: durumlar, ortak birimde çözülen, gizlenen ve süresi dolan, yeni kritik; önceki sonucu bulma (ortam ve sistem ayrımı, içerik denetimi, bu klasörün hariç tutulması, bozuk dosya, eski biçim).
  - `tests/report.test.ts` (Chrome): gizlenen kartın kutucukla açılması, süresi dolan notu, sıra, özet ve rozet.
  - `tests/cli.test.ts`: iki çalıştırma (1 sonra 0), çözülen, gizleme (0), süresi dolan (1 ve uyarı), hatalı satır, canlıdan sonra test, giriş hatası önceliği. İP-06'daki kritik bulgulu ilk çalıştırma testi artık 1 bekler.

## İş paketleri — Aşama 3–5: pilot, genişletme, ileri kontroller

### İP-14 — Pilot (Aşama 3)

**Bağımlılık:** İP-13 · **Süre:** ~1 hafta kullanım

Bu paket kodlamadan çok kullanım ve ayar işidir. Claude Code'a sadece yanlış alarm üreten kontrolleri düzeltmek için dönülür; her düzeltme yeni bir negatif fixture ile birlikte gelir.

- [ ] Şeffaflık Platformu'nun 10–15 ekranı test ortamında her sabah çalıştırıldı.
- [ ] Her bulgu gerçek ya da yanlış alarm olarak işaretlendi; kontrol başına yanlış alarm oranı %10'un altında.
- [ ] 15 URL'lik liste Windows 11'de 5 dakikanın altında bitiyor.
- [ ] Aynı liste Mac'te bir kez çalıştırıldı; farklar not edildi.

### İP-15 — Örtülü öğe (Aşama 4)

**Bağımlılık:** İP-14 · **Süre:** ~1 gün

`ortulu-oge`, "Kontroller" tablosundaki kurala göre.

- [ ] Overlay altında kalan buton fixture'ı yakalanıyor; açık modalın arkasındaki öğeler bulgu üretmiyor.

### İP-16 — Boş içerik (Aşama 4)

**Bağımlılık:** İP-14 · **Süre:** ~1 gün

`bos-icerik`. Boş durum mesajlarının listesi ayarlardan genişletilebilir.

- [ ] Boş tablo ve boş grafik fixture'ları yakalanıyor; "Veri bulunamadı" gösteren sayfa bulgu üretmiyor.

### İP-17 — Erişilebilirlik (Aşama 4)

**Bağımlılık:** İP-14 · **Süre:** ~1 gün

`erisilebilirlik`: `@axe-core/playwright`, WCAG 2 A ve AA. axe'in etki seviyeleri tek bir "bilgi" önemine eşlenir, ayrıntı `details`'e yazılır.

- [ ] Etiketsiz buton ve label'sız input fixture'ı raporda görünüyor.
- [ ] Kontrol `kapali_kontroller` ile kapatılabiliyor.

### İP-18 — Maskeleme (Aşama 4)

**Bağımlılık:** İP-11 · **Süre:** ~0,5 gün

`maskele` seçicilerine uyan alanlar ekran görüntüsünden önce kapatılır (Playwright `mask`).

- [ ] Maskelenen alan bütün görüntülerde kapalı; kontrol sonuçları değişmiyor.

### İP-19 — Zamanlanmış çalışma ve README (Aşama 4)

**Bağımlılık:** İP-13 · **Süre:** ~1 gün

Windows Görev Zamanlayıcı ve Mac launchd için hazır tanımlar ve kurulum adımları. Zamanlanmış çalışma etkileşimsizdir: oturum geçersizse şifre sormaz, raporda uyarı verip 3 koduyla biter. Kısa README yazılır.

- [ ] Windows'ta her sabah 08:30'da test ortamı kendiliğinden taranıyor.
- [ ] Zamanlanmış çalışma hiçbir zaman canlı ortamı taramıyor.
- [ ] README ile ekipten biri aracı tek başına kurup çalıştırabiliyor.

### İP-20 — Eleman çakışması (Aşama 5, ihtiyaç olursa)

**Bağımlılık:** İP-15 · **Süre:** ~3 gün

`cakisma`, "Kontroller" tablosundaki kural ve istisnalarla. Başlamadan önce pilot verisiyle gerçekten gerekip gerekmediğine karar verilir.

- [ ] Fixture'larda doğru; 5 gerçek ekranda yanlış alarm oranı %10'un altında.

### İP-21 — Uzun metin testi (Aşama 5, ihtiyaç olursa)

**Bağımlılık:** İP-09 · **Süre:** ~1,5 gün

`--uzun-metin` seçeneği: görünür metinleri %40 uzatıp Türkçe karakter ağırlıklı hale getirir, sonra `yatay-tasma` ve `kirpik-metin`'i yeniden çalıştırır.

- [ ] Uzatılmış metinle bozulan fixture yakalanıyor; normal çalıştırmayı etkilemiyor.

### İP-22 — Sayfa içi adımlar: popup ve zincirleme ekranlar (pilot öncesi)

**Bağımlılık:** İP-13 · **Süre:** ~1 gün

Test ortamlarında bazı ekranlar adres değişmeden açılıyor: aynı sayfada bir butonla popup geliyor, popup'ta "İlerle" ile yeni bir ekrana geçiliyor. `urller.txt` satırına sırayla tıklama adımları yazılır; sayfanın kendisi ve her adımdan sonraki ekran ayrı ayrı, bütün ekran boyutlarında ve tarayıcılarda kontrol edilir.

- [x] Adımlı satırdaki her ekran ayrı kontrol ediliyor; bulgu doğru ekranda görünüyor.
- [x] Önceki ekranda bulunan hata sonraki ekranlarda tekrar raporlanmıyor.
- [x] Yasak kelimeli adım satır okunurken reddediliyor; seçici yasak yazılı bir öğeyi gösterse de tıklanmıyor.
- [x] Bulunamayan adım anlaşılır hata veriyor; diğer satırlar taranmaya devam ediyor.
- [x] Adımsız satırların parmak izleri değişmiyor; adımlı satırda değişikliksiz ikinci çalıştırmada 0 yeni.

*(Mac'te gerçek CLI ile fixture'da denendi: 2 adımlı satır 2 ekran boyutunda 6 birim; taşma sadece "Detay", kırık görsel sadece "Detay › İlerle" ekranında; ilk çalıştırma kod 1, değişikliksiz ikinci çalıştırma 0 yeni ve kod 0.)*

**Plan kararları**

- **Kullanıcı kararları:** Değişmez kural 1 `adim`ları kapsayacak şekilde genişletildi (araç sadece yazılan öğelere tıklar, yazı yazmaz, yasak kelimeli hedefi reddeder). Zincirdeki her ekran kontrol edilir. Popup'lar aynı sayfada açılır; yeni pencere (`window.open`) kapsam dışı.
- **Söz dizimi:** `adim` tekrar yazılabilir (ayırıcı olarak `>` kullanılmadı, CSS'te de anlamı var). `bekle` hemen önceki `adim`e aittir; önünde `adim` yoksa ya da aynı adıma iki kez yazılmışsa satır hatalıdır. Kısa yazımlarda ad tek ya da çift tırnak içindedir ve tam eşleşir: `buton` → `getByRole('button')`, `sekme` → `tab`, `baglanti` → `link`, `yazi` → `getByText`. Diğer değerler Playwright seçicisidir.
- **Bekleme:** `bekle` varsa öğe 30 saniyede görünmeli. Yoksa ağın durulması, yükleniyor göstergelerinin (`LOADING_SELECTORS`) kaybolması ve 400 ms ek süre beklenir. Öğe 10 saniyede bulunup tıklanamazsa birim "urller.txt, satır N: K. adım '…' 10 saniyede bulunamadı ya da tıklanamadı." hatası verir.
- **Çalışma anı denetimi:** Tıklamadan önce öğenin yazısı, `aria-label`, `title` ve `value` değerleri `findForbiddenWord` ile denetlenir. Bu denetim `on_adimlar`'daki `tikla` adımlarına da uygulanır.
- **Birim modeli:** `RunUnit.stage` (`{ index, label }`, yoksa sayfanın kendisi). Her birim sayfayı kendi context'inde baştan açar, `on_adimlar`'dan sonra ilk `index` adımı uygular. Plan sırası: hedef, ekran (adım), tarayıcı, ekran boyutu. `--hizli` her ekranı 1920x1080 ve Chrome ile tarar.
- **Kimlik:** `unitKey`'e sadece adımlı ekranda adım etiketleri (`Detay › İlerle`) eklenir; adımsız birimlerin parmak izleri ve `gizlenenler.txt` satırları değişmez. Önceki `sonuc.json` gevşek şemayla `stage` alanını da okur.
- **Tekrar eden bulgu:** Adımlı ekranda, aynı satır, ekran boyutu ve tarayıcının hatasız taranmış önceki ekranlarında aynı kontrol ve aynı seçici (seçicisizse `details.anahtar`) ile bulunan bulgu atılır (`dropRepeatedStageFindings`, `runAll` sonunda).
- **Rapor ve konsol:** Tablo satırı, birim başlığı ve ilerleme satırı `adres › Detay › İlerle`; kopyala metninde "Adımlar:" satırı; görüntü adında `-a<K>-<etiket>` parçası.
- **Testler:** `tests/urlList.test.ts` (söz dizimi ve hatalar), `tests/steps.test.ts` (ekranlar, plan, parmak izi, görüntü adı, tekrar eden bulgu), `tests/compare.test.ts` (kaydedilen adımlı sonuçla eşleşme), `tests/report.test.ts` (satır, başlık, kopyala metni), `tests/runner.test.ts` (Chrome, `tests/fixtures/runner/popup-zincir.html`: ekran başına bulgu, yasak yazılı öğeye tıklanmaması, bulunamayan adım).

## Genel tamamlanma tanımı

Bir iş paketi, kendi kabul kriterlerine ek olarak şunlar sağlanınca biter:

1. `npm run kontrol` hatasız: tip kontrolü, eslint ve vitest.
2. Yeni ya da değişen davranışın testi var.
3. Windows 11'de elle denendi. Dosya yolu, başlatıcı, tarayıcı ya da rapor açmaya dokunan paketler Mac'te de denendi.
4. Kullanıcıya görünen metinler Türkçe; hata mesajları ne yapılacağını söylüyor.
5. Değişmez kuralların hiçbiri çiğnenmedi.
6. Plan sırasında verilen kararlar bu dokümana işlendi; kabul kriterleri işaretlendi.
7. Tek commit, mesajı `İP-XX: <kısa açıklama>`.

## Riskler ve önlemler

En büyük risk yanlış alarm: rapor gürültülü olursa araç birkaç hafta içinde kullanılmaz hale gelir.

| Risk | Önlem | İlgili paket |
| --- | --- | --- |
| Çok fazla yanlış alarm | Pozitif ve negatif fixture zorunluluğu, sadece yeni hataları göstermek, pilotta düzeltme | İP-06, İP-13, İP-14 |
| Yarım yüklenmiş sayfada yanlış sonuç | `ready` seçici ve yükleniyor göstergesini beklemek | İP-04 |
| Test verisinin eksik olması | Verisi dolu tarihler, gerektiğinde canlıda kontrollü çalıştırma | İP-14 |
| Yanlışlıkla canlının taranması | Varsayılan test, ayrı başlatıcı ve onay, test adresi olmayan ürünü atlamak | İP-03 |
| Windows ve Mac'te farklı sonuç | İşletim sistemine göre ayrı karşılaştırma, Windows sonuçlarını esas almak | İP-13 |
| Girişte CAPTCHA ya da SMS kodu | Görünür tarayıcıda elle giriş, oturumun kaydedilmesi | İP-05 |
| Kurumsal ağın tarayıcı indirmeyi engellemesi | Kurulu Chrome ve Edge'in kullanılması | İP-04 |
| Uzun çalışma süresi | `--hizli`, Edge budaması, paralel çalışma | İP-04 |
| Plan modunda kapsam kayması | Tek oturumda tek paket, kabul kriterine uymayan planı onaylamamak | Tümü |

## Açık sorular

Bunlar ilgili paket başlamadan netleşmeli. Cevap gelince ilgili sözleşme bölümüne işlenir.

- [ ] Şeffaflık Platformu test ortamının adresi (İP-03)
- [ ] Giriş sayfasının adresi ve alanları, otomatik bulunamazsa (İP-05)
- [ ] Test ortamı için ayrı bir test kullanıcısı var mı? (İP-05)
- [x] Şirkette kurulabilen Node.js sürümü (İP-01) → Node 20 veya üstü (`engines: >=20`)
- [ ] Kodun tutulacağı yer: şirket içi Git sunucusu mu? (İP-01)
- [ ] Pilot için 10–15 ekranın adresi ve `ready` seçicileri (İP-14)
- [ ] Canlıda çalıştırmak için ekip ya da bilgi güvenliği onayı gerekiyor mu? (İP-03)
- [ ] Diğer ürünlerin test ve canlı adresleri (pilottan sonra)
