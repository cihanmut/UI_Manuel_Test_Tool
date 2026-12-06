import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { brokenAssetFindings, imageName, kirikGorsel, type BrokenImage } from '../src/checks/kirik-gorsel.js';
import { MAX_SHOWN_LENGTH } from '../src/checks/text-findings.js';
import { chromeAvailable, startCheckHarness, type CheckHarness } from './helpers/checkHarness.js';

const MESSAGE = /^[A-ZÇĞİÖŞÜ][^\n]*\.$/;
const BOX = { x: 1, y: 2, width: 3, height: 4 };

function image(src: string, extra: Partial<BrokenImage> = {}): BrokenImage {
  return { src, selector: '#x', box: BOX, ...extra };
}

describe('imageName', () => {
  it('sorgusuz son yol parçası; yolu olmayanda adresin kendisi', () => {
    expect(imageName('https://ornek.com/img/bayrak%20tr.png?v=3#a')).toBe('bayrak tr.png');
    expect(imageName('https://ornek.com/')).toBe('https://ornek.com/');
    expect(imageName('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(imageName(`https://ornek.com/${'a'.repeat(300)}.png`)).toHaveLength(MAX_SHOWN_LENGTH);
  });
});

describe('brokenAssetFindings', () => {
  it('görsel: orta, mesaj Türkçe tek cümle, details dolu', () => {
    expect(brokenAssetFindings({ images: [image('https://ornek.com/img/yok.png', { alt: 'Grafik' })], fonts: [] })).toEqual([
      {
        checkId: 'kirik-gorsel',
        severity: 'orta',
        message: 'Görsel yüklenemedi: "yok.png".',
        selector: '#x',
        box: BOX,
        details: { tur: 'gorsel', adres: 'https://ornek.com/img/yok.png', alt: 'Grafik', tekrar: 1 },
      },
    ]);
  });

  it('aynı adres tek bulgu olur (ilk öğe), alt yoksa "yok"', () => {
    const findings = brokenAssetFindings({
      images: [image('https://ornek.com/a.png', { selector: '#ilk' }), image('https://ornek.com/b.png'), image('https://ornek.com/a.png')],
      fonts: [],
    });
    expect(findings.map((f) => [f.selector, f.details?.tekrar, f.details?.alt])).toEqual([
      ['#ilk', 2, 'yok'],
      ['#x', 1, 'yok'],
    ]);
  });

  it('yazı tipi görsellerden sonra gelir; kullanan öğe sayısı tekrar', () => {
    const findings = brokenAssetFindings({
      images: [image('https://ornek.com/a.png')],
      fonts: [{ family: 'Ikonlar', selector: '#ikon', box: BOX, count: 4 }],
    });
    expect(findings[1]).toEqual({
      checkId: 'kirik-gorsel',
      severity: 'orta',
      message: 'Yazı tipi yüklenemedi: "Ikonlar"; ikonlar ve metin yedek yazı tipiyle görünüyor.',
      selector: '#ikon',
      box: BOX,
      details: { tur: 'yazi-tipi', yaziTipi: 'Ikonlar', tekrar: 4 },
    });
    for (const finding of findings) expect(finding.message).toMatch(MESSAGE);
  });

  it('boş tarama bulgu üretmez', () => {
    expect(brokenAssetFindings({ images: [], fonts: [] })).toEqual([]);
  });
});

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn("Google Chrome bulunamadı; 'kirik-gorsel' tarayıcı testleri atlandı.");

describe.skipIf(!chromeInstalled)("'kirik-gorsel' fixture'larda (gerçek Chrome)", () => {
  let harness: CheckHarness;

  beforeAll(async () => {
    harness = await startCheckHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('pozitif: bozuk src, görsel olmayan içerik, tekrar eden görsel, alt="" görsel ve ikon fontu yakalanır', async () => {
    const run = await harness.run(kirikGorsel, 'kontroller/kirik-gorsel-var.html');
    expect(run.error).toBeUndefined();
    expect(run.findings.map((f) => [f.selector, f.details?.tur, f.details?.tekrar])).toEqual([
      ['#kirik', 'gorsel', 1],
      ['#bozuk-icerik', 'gorsel', 1],
      ['#liste > li:nth-of-type(1) > img', 'gorsel', 3],
      ['#susleme', 'gorsel', 1],
      ['#ikon-ara', 'yazi-tipi', 2],
    ]);
    expect(run.findings.map((f) => f.message)).toEqual([
      'Görsel yüklenemedi: "yok.png".',
      'Görsel yüklenemedi: "kirik-gorsel-yok.html".',
      'Görsel yüklenemedi: "eksik-bayrak.png".',
      'Görsel yüklenemedi: "yok-susleme.png".',
      'Yazı tipi yüklenemedi: "Ikonlar"; ikonlar ve metin yedek yazı tipiyle görünüyor.',
    ]);
    for (const finding of run.findings) {
      expect(finding.severity).toBe('orta');
      expect(finding.message).toMatch(MESSAGE);
      expect(finding.box).toBeDefined();
    }
    expect(run.findings[0]?.box?.width).toBeGreaterThan(0);
    expect(run.findings[4]?.box?.width).toBeGreaterThan(0);
  });

  it('negatif: lazy (tetiklenmeyen, JS ile, kaydırmayla yüklenen), gizli, sıfır boyutlu SVG, yedekli ve kullanılmayan yazı tipi', async () => {
    const run = await harness.run(kirikGorsel, 'kontroller/kirik-gorsel-yok.html');
    expect(run.error).toBeUndefined();
    expect(run.ran).toBe(true);
    expect(run.findings).toEqual([]);
  });
});
