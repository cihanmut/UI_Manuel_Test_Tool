import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BROKEN_TEXT_PATTERNS, bozukMetin, brokenTextFindings } from '../src/checks/bozuk-metin.js';
import type { TextSample, TextSource } from '../src/checks/dom.js';
import { MAX_SHOWN_LENGTH, stripLinks } from '../src/checks/text-findings.js';
import { chromeAvailable, startCheckHarness, type CheckHarness } from './helpers/checkHarness.js';

const MESSAGE = /^[A-ZÇĞİÖŞÜ][^\n]*\.$/;

function sample(text: string, extra: { source?: TextSource; inCode?: boolean; selector?: string } = {}): TextSample {
  return {
    text,
    source: extra.source ?? 'metin',
    selector: extra.selector ?? '#x',
    box: { x: 1, y: 2, width: 3, height: 4 },
    inCode: extra.inCode ?? false,
  };
}

const patternsOf = (...texts: string[]): (string | number | undefined)[] =>
  brokenTextFindings(texts.map((text) => sample(text))).map((f) => f.details?.desen);

describe('brokenTextFindings', () => {
  it('"NaN MWh" ve "btn.save.label" bulgu üretir; mesaj Türkçe tek cümle, seçici ve kutu dolu', () => {
    const findings = brokenTextFindings([sample('NaN MWh', { selector: '#fiyat' }), sample('btn.save.label')]);
    expect(findings.map((f) => f.message)).toEqual([
      'Sayfada \'NaN\' görünüyor: "NaN MWh".',
      'Ham çeviri anahtarı görünüyor: "btn.save.label".',
    ]);
    expect(findings[0]).toEqual({
      checkId: 'bozuk-metin',
      severity: 'kritik',
      message: 'Sayfada \'NaN\' görünüyor: "NaN MWh".',
      selector: '#fiyat',
      box: { x: 1, y: 2, width: 3, height: 4 },
      details: { desen: 'NaN', metin: 'NaN MWh', kaynak: 'metin', tekrar: 1 },
    });
  });

  it('her desen yakalanır', () => {
    expect(patternsOf('menu.rapor.baslik', 'undefined', 'Bölge: null', '[object Object]', 'Tarih: Invalid Date', 'Merhaba {{ad}}')).toEqual([
      'anahtar',
      'undefined',
      'null',
      '[object Object]',
      'Invalid Date',
      'sablon',
    ]);
    for (const pattern of BROKEN_TEXT_PATTERNS) {
      expect(pattern.message('x', 'y', '')).toMatch(MESSAGE);
    }
  });

  it("Hariç: sayılar (3.400,00, 1.234.567, v1.2.3) bulgu üretmez", () => {
    expect(patternsOf('3.400,00 TL/MWh', '1.234.567', 'Sürüm v1.2.3', '%12,5')).toEqual([]);
  });

  it('Hariç: e-posta bulgu üretmez', () => {
    expect(patternsOf('İletişim: ad.soyad@epias.com.tr', 'mehmet.ali.veli@firma.example.org')).toEqual([]);
  });

  it('Hariç: URL ve alan adı bulgu üretmez (içinde null/undefined olsa da)', () => {
    expect(
      patternsOf(
        'https://seffaflik.epias.com.tr/home?id=null&t=undefined',
        'www.epias.com.tr/a.b.c',
        'seffaflik.epias.com.tr',
      ),
    ).toEqual([]);
    expect(stripLinks('Bak: https://a.example.com/x.y.z ve undefined')).toContain('undefined');
  });

  it('Hariç: kod bloğundaki metin bulgu üretmez', () => {
    expect(brokenTextFindings([sample('btn.save.label', { inCode: true }), sample('undefined', { inCode: true })])).toEqual([]);
  });

  it('kelime sınırı ve büyük-küçük harf: benzer kelimeler yakalanmaz', () => {
    expect(patternsOf('nullable alan', 'Null', 'Nan Goldin', 'undefinedness', 'user.name', 'Node.js', 'U.S.A.', 'jquery.min.js', 'nullü')).toEqual([]);
    expect(patternsOf('Değer: NaN.', '(null)', 'btn.save.label.')).toEqual(['NaN', 'null', 'anahtar']);
  });

  it('aynı desen ve metin tek bulgu olur (tekrar); öznitelik kaynağı ayrı bulgu ve mesajda belirtilir', () => {
    const findings = brokenTextFindings([
      sample('undefined', { selector: 'td:nth-of-type(1)' }),
      sample('undefined', { selector: 'td:nth-of-type(2)' }),
      sample('undefined', { selector: 'td:nth-of-type(3)' }),
      sample('undefined', { source: 'alt', selector: '#logo' }),
    ]);
    expect(findings).toHaveLength(2);
    expect(findings[0]?.selector).toBe('td:nth-of-type(1)');
    expect(findings[0]?.details?.tekrar).toBe(3);
    expect(findings[1]?.message).toBe('Sayfada \'undefined\' görünüyor: "undefined" (alt özniteliği).');
    expect(findings[1]?.details?.kaynak).toBe('alt');
  });

  it('uzun metin kısaltılır', () => {
    const [finding] = brokenTextFindings([sample(`${'a '.repeat(200)}NaN`)]);
    expect(String(finding?.details?.metin)).toHaveLength(MAX_SHOWN_LENGTH);
    expect(finding?.message).toMatch(MESSAGE);
  });
});

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn("Google Chrome bulunamadı; 'bozuk-metin' tarayıcı testleri atlandı.");

describe.skipIf(!chromeInstalled)("'bozuk-metin' fixture'larda (gerçek Chrome)", () => {
  let harness: CheckHarness;

  beforeAll(async () => {
    harness = await startCheckHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('pozitif: NaN, ham anahtar ve diğer desenler; seçici ve kutu dolu', async () => {
    const run = await harness.run(bozukMetin, 'kontroller/bozuk-metin-var.html');
    expect(run.error).toBeUndefined();
    const summary = run.findings.map((f) => [f.details?.desen, f.details?.kaynak, f.details?.metin, f.details?.tekrar]);
    expect(summary).toEqual([
      ['NaN', 'metin', 'NaN MWh', 1],
      ['anahtar', 'metin', 'btn.save.label', 1],
      ['undefined', 'metin', 'undefined', 3],
      ['[object Object]', 'metin', '[object Object]', 1],
      ['Invalid Date', 'metin', 'Son güncelleme: Invalid Date', 1],
      ['sablon', 'metin', 'Hoş geldiniz {{kullanici.ad}}', 1],
      ['null', 'metin', 'Bölge: null', 1],
      ['anahtar', 'placeholder', 'form.search.placeholder', 1],
      ['undefined', 'alt', 'undefined', 1],
    ]);
    const byText = new Map(run.findings.map((f) => [`${String(f.details?.kaynak)} ${String(f.details?.metin)}`, f]));
    expect(byText.get('metin NaN MWh')?.selector).toBe('#fiyat');
    expect(byText.get('metin btn.save.label')?.selector).toBe('#kaydet-dugmesi');
    expect(byText.get('placeholder form.search.placeholder')?.selector).toBe('#arama');
    expect(byText.get('alt undefined')?.selector).toBe('#logo');
    for (const finding of run.findings) {
      expect(finding.checkId).toBe('bozuk-metin');
      expect(finding.severity).toBe('kritik');
      expect(finding.message).toMatch(MESSAGE);
      expect(finding.selector).toBeTruthy();
      expect(finding.box?.width).toBeGreaterThan(0);
      expect(finding.box?.height).toBeGreaterThan(0);
    }
  });

  it('negatif: URL, e-posta, sayılar, kod blokları, input değerleri ve görünmez öğeler bulgu üretmez', async () => {
    const run = await harness.run(bozukMetin, 'kontroller/bozuk-metin-yok.html');
    expect(run.error).toBeUndefined();
    expect(run.ran).toBe(true);
    expect(run.findings).toEqual([]);
  });
});
