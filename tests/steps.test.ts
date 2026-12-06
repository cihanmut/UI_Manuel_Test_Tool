// İP-22: sayfa içi adımların saf parçaları (ekranlar, plan, tekrar eden bulgu, parmak izi, görüntü adı).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { resolveTargets } from '../src/config/environment.js';
import { parseSettings } from '../src/config/settings.js';
import { parseUrlList } from '../src/config/urlList.js';
import { fingerprint, unitKey } from '../src/report/fingerprint.js';
import { buildPlan } from '../src/runner/plan.js';
import { dropRepeatedStageFindings, pageLabel, parseStep, stagesOf } from '../src/runner/steps.js';
import type { Finding, RunUnit, UnitResult } from '../src/types.js';
import { screenshotName } from '../src/util/platform.js';

const SETTINGS = parseSettings(`urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
    test: https://seffaflik-test.example.com
`);

function plan(urls: string, fast = false): RunUnit[] {
  const { targets } = resolveTargets(parseUrlList(urls), SETTINGS, 'test');
  return buildPlan(targets, SETTINGS, { fast });
}

const CHAIN = 'https://seffaflik.epias.com.tr/fiyat | adim: buton "Detay" | bekle: .modal | adim: buton "İlerle"';

describe('parseStep', () => {
  it('kısa yazım ve seçici', () => {
    expect(parseStep('buton "Detay"')).toEqual({ text: 'buton "Detay"', kind: 'buton', value: 'Detay' });
    expect(parseStep('role=tab[name="Grafik"]')).toEqual({
      text: 'role=tab[name="Grafik"]',
      kind: 'secici',
      value: 'role=tab[name="Grafik"]',
    });
  });

  it('yasak kelime büyük harf ve İngilizce yazımda da yakalanır', () => {
    expect(parseStep('buton "KAYDET"')).toMatch(/yasak bir kelime içeriyor \('kaydet'\)/);
    expect(parseStep('button.submit')).toMatch(/\('submit'\)/);
  });
});

describe('adımlı ekranlar ve plan', () => {
  it('2 adımlı satır: sayfa + 2 ekran; etiketler zincirlenir', () => {
    const [unit] = plan(CHAIN, true);
    if (unit === undefined) throw new Error('birim yok');
    expect(stagesOf(unit.target)).toEqual([undefined, { index: 1, label: 'Detay' }, { index: 2, label: 'Detay › İlerle' }]);
  });

  it('her ekran × ekran boyutu × tarayıcı birim olur; sıra hedef, ekran, tarayıcı, boyut', () => {
    const units = plan(`${CHAIN}\nhttps://seffaflik.epias.com.tr/home`);
    // Satır başına 4 Chrome + 2 Edge = 6; adımlı satırda 3 ekran: 18 + 6 = 24
    expect(units).toHaveLength(24);
    expect(units.slice(0, 6).every((unit) => unit.stage === undefined)).toBe(true);
    expect(units.slice(6, 12).every((unit) => unit.stage?.label === 'Detay')).toBe(true);
    expect(units.slice(12, 18).every((unit) => unit.stage?.label === 'Detay › İlerle')).toBe(true);
    expect(units[18]?.stage).toBeUndefined();
    expect(units[18]).not.toHaveProperty('stage');
  });

  it('--hizli adımlı satırın her ekranını tek boyut ve Chrome ile tarar', () => {
    const units = plan(CHAIN, true);
    expect(units.map((unit) => [unit.stage?.index ?? 0, unit.viewport.label, unit.browser])).toEqual([
      [0, '1920x1080', 'chrome'],
      [1, '1920x1080', 'chrome'],
      [2, '1920x1080', 'chrome'],
    ]);
  });

  it('sayfa etiketi ve görüntü adı adımı içerir (ASCII, boşluksuz)', () => {
    const [base, first, second] = plan(CHAIN, true);
    if (base === undefined || first === undefined || second === undefined) throw new Error('birim yok');
    expect(pageLabel(base)).toBe('https://seffaflik-test.example.com/fiyat');
    expect(pageLabel(second)).toBe('https://seffaflik-test.example.com/fiyat › Detay › İlerle');
    expect(screenshotName(0, base)).toBe('001-seffaflik-fiyat-1920x1080-chrome.png');
    expect(screenshotName(2, second)).toBe('003-seffaflik-fiyat-a2-detay-ilerle-1920x1080-chrome.png');
  });
});

describe('parmak izi', () => {
  const finding: Finding = { checkId: 'yatay-tasma', severity: 'orta', message: 'Taşma.', selector: '#genis' };

  it('adımsız birimin izi önceki sürümle aynı (gizlenenler.txt satırları bozulmaz)', () => {
    const [base] = plan(CHAIN, true);
    if (base === undefined) throw new Error('birim yok');
    const old = createHash('sha1')
      .update(['yatay-tasma', 'seffaflik', '/fiyat', '1920x1080', 'chrome', '#genis'].join('\n'), 'utf8')
      .digest('hex')
      .slice(0, 16);
    expect(fingerprint(finding, base)).toBe(old);
  });

  it('her adım ekranının izi ve kimliği farklı', () => {
    const units = plan(CHAIN, true);
    expect(new Set(units.map((unit) => fingerprint(finding, unit))).size).toBe(3);
    expect(new Set(units.map((unit) => unitKey(unit))).size).toBe(3);
  });
});

describe('dropRepeatedStageFindings', () => {
  const overflow: Finding = { checkId: 'yatay-tasma', severity: 'orta', message: 'Taşma.', selector: '#genis' };
  const consoleError: Finding = {
    checkId: 'sessiz-hata',
    severity: 'kritik',
    message: 'Konsol.',
    details: { tur: 'konsol', anahtar: 'konsol x', tekrar: 1 },
  };
  const modal: Finding = { checkId: 'kirpik-metin', severity: 'bilgi', message: 'Kırpık.', selector: '.modal h2' };
  const image: Finding = { checkId: 'kirik-gorsel', severity: 'orta', message: 'Kırık.', selector: '#adim2 img' };

  function result(unit: RunUnit, findings: Finding[], error?: string): UnitResult {
    return { unit, findings, screenshot: '', durationMs: 1, ...(error === undefined ? {} : { error }) };
  }

  it('önceki ekranlarda olan bulgu sonraki ekrandan atılır; yeni olan kalır; sıra korunur', () => {
    const [base, first, second] = plan(CHAIN, true);
    if (base === undefined || first === undefined || second === undefined) throw new Error('birim yok');
    const results = dropRepeatedStageFindings([
      result(second, [overflow, modal, image]),
      result(base, [overflow, consoleError]),
      result(first, [overflow, consoleError, modal]),
    ]);
    expect(results.map((item) => item.findings)).toEqual([[image], [overflow, consoleError], [modal]]);
  });

  it('önceki ekran hatalıysa onun bulguları atma için kullanılmaz', () => {
    const [base, first] = plan(CHAIN, true);
    if (base === undefined || first === undefined) throw new Error('birim yok');
    const results = dropRepeatedStageFindings([result(base, [overflow], 'Sayfa açılamadı.'), result(first, [overflow])]);
    expect(results[1]?.findings).toEqual([overflow]);
  });

  it('farklı ekran boyutu ya da tarayıcının bulgusu atılmaz', () => {
    const units = plan(CHAIN);
    const base = units.find((unit) => unit.stage === undefined && unit.viewport.label === '1366x768');
    const first = units.find((unit) => unit.stage?.index === 1 && unit.viewport.label === '1920x1080');
    if (base === undefined || first === undefined) throw new Error('birim yok');
    expect(dropRepeatedStageFindings([result(base, [overflow]), result(first, [overflow])])[1]?.findings).toEqual([overflow]);
  });
});
