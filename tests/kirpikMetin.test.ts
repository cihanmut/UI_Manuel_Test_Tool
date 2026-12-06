import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clippedTextFindings, kirpikMetin, structuralKey, type ClippedText } from '../src/checks/kirpik-metin.js';
import { MAX_SHOWN_LENGTH } from '../src/checks/text-findings.js';
import { chromeAvailable, startCheckHarness, type CheckHarness } from './helpers/checkHarness.js';

const MESSAGE = /^[A-ZÇĞİÖŞÜ][^\n]*\.$/;

function item(text: string, extra: Partial<ClippedText> = {}): ClippedText {
  return { text, selector: '#x', box: { x: 1, y: 2, width: 3, height: 4 }, kind: 'html', neededWidth: 200, shownWidth: 100, ...extra };
}

describe('structuralKey', () => {
  it('tr ve li sırası atılır, td/th sırası korunur', () => {
    expect(structuralKey('#veri > tbody > tr:nth-of-type(3) > td:nth-of-type(2)')).toBe('#veri > tbody > tr > td:nth-of-type(2)');
    expect(structuralKey('body > ul > li:nth-of-type(7) > span')).toBe('body > ul > li > span');
    expect(structuralKey('#baslik')).toBe('#baslik');
  });
});

describe('clippedTextFindings', () => {
  it('ipucu yoksa orta, mesaj Türkçe tek cümle, details dolu', () => {
    expect(clippedTextFindings([item('Toplam Ticaret Hacmi (MWh)')])).toEqual([
      {
        checkId: 'kirpik-metin',
        severity: 'orta',
        message: 'Metin kırpılmış: "Toplam Ticaret Hacmi (MWh)".',
        selector: '#x',
        box: { x: 1, y: 2, width: 3, height: 4 },
        details: { metin: 'Toplam Ticaret Hacmi (MWh)', tur: 'html', ipucu: 'yok', gerekenGenislik: 200, gorunenGenislik: 100, tekrar: 1 },
      },
    ]);
  });

  it('Hariç: tam metin title ya da ipucuyla veriliyorsa önem bilgi', () => {
    const [finding] = clippedTextFindings([item('PTF', { tooltip: 'title' })]);
    expect(finding?.severity).toBe('bilgi');
    expect(finding?.message).toBe('Metin kırpılmış, tam hali ipucunda var: "PTF".');
    expect(finding?.details?.ipucu).toBe('title');
  });

  it('aynı kolondaki satırlar tek bulgu, farklı kolon ayrı bulgu', () => {
    const rows = [1, 2, 3].map((n) => item(`Satır ${n}`, { selector: `#veri > tbody > tr:nth-of-type(${n}) > td:nth-of-type(1)` }));
    const other = item('Diğer', { selector: '#veri > tbody > tr:nth-of-type(1) > td:nth-of-type(2)' });
    const findings = clippedTextFindings([...rows, other]);
    expect(findings.map((f) => [f.selector, f.details?.tekrar])).toEqual([
      ['#veri > tbody > tr:nth-of-type(1) > td:nth-of-type(1)', 3],
      ['#veri > tbody > tr:nth-of-type(1) > td:nth-of-type(2)', 1],
    ]);
  });

  it('SVG kısaltılmış etiket: neden yazılır, genişlik yok', () => {
    const [finding] = clippedTextFindings([item('Gün Öncesi…', { kind: 'svg', reason: 'kisaltilmis', neededWidth: undefined, shownWidth: undefined })]);
    expect(finding?.details).toEqual({ metin: 'Gün Öncesi…', tur: 'svg', ipucu: 'yok', neden: 'kisaltilmis', tekrar: 1 });
  });

  it('uzun metin kısaltılır', () => {
    const [finding] = clippedTextFindings([item('a'.repeat(500))]);
    expect(String(finding?.details?.metin)).toHaveLength(MAX_SHOWN_LENGTH);
    expect(finding?.message).toMatch(MESSAGE);
  });
});

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn("Google Chrome bulunamadı; 'kirpik-metin' tarayıcı testleri atlandı.");

describe.skipIf(!chromeInstalled)("'kirpik-metin' fixture'larda (gerçek Chrome)", () => {
  let harness: CheckHarness;

  beforeAll(async () => {
    harness = await startCheckHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('pozitif: kırpılmış kolon başlığı orta, title ile verilen bilgi; kolon tek bulgu; SVG etiketleri', async () => {
    const run = await harness.run(kirpikMetin, 'kontroller/kirpik-metin-var.html');
    expect(run.error).toBeUndefined();
    expect(run.findings.map((f) => [f.selector, f.severity, f.details?.tur, f.details?.tekrar])).toEqual([
      ['#baslik', 'orta', 'html', 1],
      ['#ipuclu', 'bilgi', 'html', 1],
      ['#veri > tbody > tr:nth-of-type(1) > td:nth-of-type(1)', 'orta', 'html', 5],
      ['#hucre', 'orta', 'html', 1],
      ['#kisa-etiket', 'orta', 'svg', 1],
      ['#tasan-etiket', 'orta', 'svg', 1],
    ]);
    const byId = new Map(run.findings.map((f) => [f.selector, f]));
    expect(byId.get('#baslik')?.message).toBe('Metin kırpılmış: "Toplam Ticaret Hacmi Uzlaştırma Dönemi (MWh)".');
    expect(byId.get('#ipuclu')?.details?.ipucu).toBe('title');
    expect(byId.get('#kisa-etiket')?.details?.neden).toBe('kisaltilmis');
    expect(byId.get('#tasan-etiket')?.details?.neden).toBe('tasiyor');
    for (const finding of run.findings) {
      expect(finding.message).toMatch(MESSAGE);
      expect(finding.box?.width).toBeGreaterThan(0);
      expect(finding.box?.height).toBeGreaterThan(0);
    }
    const html = byId.get('#baslik')?.details;
    expect(Number(html?.gerekenGenislik)).toBeGreaterThan(Number(html?.gorunenGenislik));
  });

  it('negatif: sığan metin, kaydırıcı ve kart kapları, görünmez metin ve sığan SVG etiketi bulgu üretmez', async () => {
    const run = await harness.run(kirpikMetin, 'kontroller/kirpik-metin-yok.html');
    expect(run.error).toBeUndefined();
    expect(run.ran).toBe(true);
    expect(run.findings).toEqual([]);
  });
});
