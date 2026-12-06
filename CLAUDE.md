# CLAUDE.md — UI & Responsive Denetçisi (ui-denetci)

`urller.txt`'deki sayfaları girişle açıp farklı ekran boyutlarında, Chrome ve Edge'de tarayan ve görsel/teknik hataları HTML raporda gösteren Node.js + Playwright komut satırı aracı.

**Tek gerçek kaynak `docs/SPEC.md`'dir.** Her oturumda önce "Değişmez kurallar", "Teknik mimari", "Arayüz sözleşmeleri" bölümlerini ve üzerinde çalışılan iş paketini (İP-XX) oku.

## Çalışma döngüsü

- Bir oturumda tek iş paketi yapılır. Plan modunda başlanır, plan onaylanmadan kod yazılmaz.
- Paketin kapsamı dışına çıkılmaz, sonraki paketlerin işi yapılmaz. Bağımlılığı bitmemiş pakete başlanmaz.
- Belirsiz bir nokta varsa tahmin edilmez, kullanıcıya sorulur.
- Plan sırasında verilen kararlar `docs/SPEC.md`'ye işlenir. Doğrulanan kabul kriterleri orada `[x]` ile işaretlenir; elle doğrulanamayanlar (ör. Windows denemesi) işaretlenmez.
- Windows denemeleri toplu olarak en sona bırakıldı. Windows'a dokunan her kabul kriteri işaretlenmeden kalır ve SPEC'te "*(Ertelendi: ...)*" notu alır, böylece son adımda tek listeden denenir.
- Bitirmeden önce `npm run kontrol` yeşil olmalı. Yeni ya da değişen davranışın testi olmalı.
- Commit mesajı: `İP-XX: <kısa açıklama>`. **Commit ve push'u kullanıcı yapar**; Claude commit atmaz.

## Değişmez kurallar (özet; tam metin SPEC'te)

1. **Salt okunur:** Sayfalarda tıklama veya form gönderme yok, form alanına yazı yazılmaz. İstisnalar `on_adimlar` ve `urller.txt`'deki `adim`lar (İP-22); içinde kaydet, onayla, sil, gönder ya da iptal geçen hedef okunurken reddedilir, yazısında bunlar geçen öğeye çalışma anında da tıklanmaz.
2. **Varsayılan ortam test.** Canlı ortam sadece `--ortam canli` ve onayla taranır, paralellik en fazla 2.
3. **Canlıya kendiliğinden geçilmez.** Test adresi olmayan ürün atlanır, `engelli_adresler` eşleşmesinde çalışma başlamadan durur.
4. **Şifre** diske, loga ve rapora yazılmaz. `.env`, `.oturum/` ve `raporlar/` git'e girmez.
5. **Platform:** Windows 11 ana hedef, macOS destekli. Yollar `node:path` ile kurulur. Kabuğa özgü kod sadece başlatıcılarda olur. Dosya adlarında Türkçe karakter ve boşluk kullanılmaz.
6. **Tarayıcı indirilmez:** `channel: 'chrome' | 'msedge'` kullanılır, `npx playwright install` yoktur.
7. **Dil:** Kullanıcıya görünen metin Türkçe; kod, tip ve dosya adları İngilizce.
8. **Hata mesajı** ne olduğunu ve ne yapılacağını söyler.
9. TypeScript `strict`, `any` yok. Yeni bağımlılığın gerekçesi planda yazılır.
10. Her kontrol `Check` arayüzünü uygular. Pozitif ve negatif fixture (`tests/fixtures/`) ve testi olmadan eklenmez.

## Komutlar

| Komut | Ne yapar |
| --- | --- |
| `npm run denetle` | Aracı çalıştırır (`tsx src/cli.ts`); seçenekler `--` sonrasında verilir |
| `npm run kontrol` | `tsc --noEmit`, eslint ve vitest |
| `npm test` | Sadece vitest |

## Teknik notlar

- **Node 20 veya üstü** (`engines`). Bu yüzden vitest 3.x ve eslint 9.x kullanılır; vitest 5 ve eslint 10, Node 22.12 veya üstünü istiyor. Sürüm yükseltmeden önce sor.
- ESM (`"type": "module"`), `moduleResolution: NodeNext`. Göreli importlar `.js` uzantısıyla yazılır.
- TS derlenmeden `tsx` ile çalışır; build adımı yoktur.
- Argümanlar `node:util` `parseArgs` ile okunur, CLI paketi eklenmez.
- Çıkış kodları `src/exitCodes.ts` içinde: 0 tamam, 1 yeni kritik, 2 ayar ya da liste hatası, 3 giriş başarısız, 4 iptal ya da engelli adres.
- Tarama `src/runner/` altında: `plan.ts` (birimler), `pool.ts` (paralellik), `browsers.ts` (kurulu tarayıcı), `page.ts` (açma, bekleme, kaydırma, görüntü), `run.ts`, `steps.ts` (İP-22: `urller.txt`'deki `adim`/`bekle`; adımlı satırın her ekranı `RunUnit.stage` ile ayrı birim, önceki ekranda olan bulgu `dropRepeatedStageFindings` ile atılır, adımsız birimin parmak izi değişmez). `cli.ts` taramayı `CliIo.scan` üzerinden çağırır; testler tarayıcı açmayan sahtesini verir. `tests/runner.test.ts` kurulu Chrome ister, fixture'lar `tests/helpers/staticServer.ts` ile sunulur.
- Giriş `src/auth/` altında: `credentials.ts` (`.env` ve ortam değişkenleri), `login.ts` (`SessionManager`: oturum denetimi, giriş, elle giriş, tarama sırasında tek yenileme). `runAll`'a `auth` verilince çalışır; `cli.ts` soruları `CliIo.ask` ve `askSecret` üzerinden sorar. `tests/login.test.ts` kurulu Chrome ister.
- Kanıt görüntüsü `src/evidence/screenshot.ts` içinde (`captureEvidence`): kontrollerden sonra kutulu bulgular sayfaya geçici kırmızı kutu ve kimlik etiketiyle işaretlenir, tam sayfa görüntü ve bulgu başına yakın görüntü (`Finding.screenshot`) alınır, kutular kaldırılır.
- HTML rapor `src/report/html.ts` içinde (`renderReport` saf, `writeReport`): `RunResult`'tan çevrimdışı `rapor.html`; CSS ve sayfa betiği `assets.ts`'de, parmak izi `fingerprint.ts`'de. `cli.ts` raporu `CliIo.openReport` ile açar (`src/util/openFile.ts`, `open` paketi); testler sahtesini verir.
- Karşılaştırma `src/report/compare.ts` içinde (`findPreviousResult`: aynı ortam ve işletim sisteminin son `sonuc.json`'u; `compareRuns` saf: yeni / devam eden / gizlenen ve ortak birimlerde çözülen; `countNewCritical` çıkış kodu 1 için). `gizlenenler.txt` `src/report/suppressions.ts` ile okunur; hatalı satır uyarıyla atlanır. `cli.ts` gizlenenleri tarama öncesinde okur, karşılaştırmayı `sonuc.json` yazılmadan önce yapar.
- Temel tipler `src/types.ts` içinde (`Check`, `CheckContext`, `PageEvents` dahil).
- Kontroller `src/checks/` altında (`sessiz-hata.ts`, `bozuk-metin.ts`, `turkce-karakter.ts`, `yatay-tasma.ts`, `kirpik-metin.ts`, `kirik-gorsel.ts`; sayfaya görünürlük, stabil seçici ve kutu yardımcılarını kuran (`installDomHelpers`) ve metin toplayan ortak yardımcı `dom.ts`, metin kontrollerinin ortak saf yardımcıları `text-findings.ts`): her kontrol bir dosya, kayıt `index.ts`'deki `CHECKS` listesinde (`runChecks`, `enabledChecks`, `validateDisabledChecks`); olaylar `events.ts`. `sonuc.json` `src/report/result.ts` ile yazılır. Kontrol testleri `tests/helpers/checkHarness.ts` ile fixture'da gerçek `runUnit` yolundan çalışır.
- `cli.ts` `main(argv, cwd)` dışa açar. Testler `main`'i doğrudan, uçtan uca testler süreci `spawnSync` ile çalıştırır.
- Başlatıcılar (`*.bat` CRLF, `*.command` LF ve çalıştırma izinli) sadece klasöre geçer, `npm run denetle` çalıştırır ve pencereyi açık tutar. Satır sonları `.gitattributes` ile korunur.
