import { describe, expect, it } from 'vitest';
import { ConfigError } from '../src/config/configError.js';
import { resolveTargets } from '../src/config/environment.js';
import { parseSettings, type Settings } from '../src/config/settings.js';
import { parseUrlList } from '../src/config/urlList.js';
import { buildPlan, findPreSteps, validateEdgeViewports } from '../src/runner/plan.js';
import type { RunUnit, Target } from '../src/types.js';

const BASE = `urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
    test: https://seffaflik-test.example.com
`;

const URLS = `https://seffaflik.epias.com.tr/home
https://seffaflik.epias.com.tr/fiyat?tarih=2024-01-01
https://seffaflik-test.example.com/uretim
`;

function setup(extra = '', urls = URLS): { settings: Settings; targets: Target[] } {
  const settings = parseSettings(`${BASE}${extra}`);
  const { targets } = resolveTargets(parseUrlList(urls), settings, 'test');
  return { settings, targets };
}

function count(units: RunUnit[], browser: string): number {
  return units.filter((unit) => unit.browser === browser).length;
}

describe('buildPlan', () => {
  it('3 sayfa × 4 ekran × 2 tarayıcı: Edge budamasıyla 18 birim', () => {
    const { settings, targets } = setup();
    const units = buildPlan(targets, settings, { fast: false });
    expect(units).toHaveLength(18);
    expect(count(units, 'chrome')).toBe(12);
    expect(count(units, 'msedge')).toBe(6);
    expect(new Set(units.filter((u) => u.browser === 'msedge').map((u) => u.viewport.label))).toEqual(
      new Set(['1920x1080', '1366x768']),
    );
    expect(units[0]).toMatchObject({ browser: 'chrome', viewport: { label: '1920x1080' } });
    expect(units.find((u) => u.viewport.label === '1536x864@1.25')?.viewport.scale).toBe(1.25);
  });

  it("'ekran: tumu' satırına tablet ve mobili sadece Chrome'da ekler", () => {
    const { settings, targets } = setup('', 'https://seffaflik.epias.com.tr/home | ekran: tumu\n');
    const units = buildPlan(targets, settings, { fast: false });
    expect(count(units, 'chrome')).toBe(6);
    expect(count(units, 'msedge')).toBe(2);
    expect(units.map((u) => u.viewport.label)).toContain('390x844');
  });

  it("'tarayicilar: [chrome]' ise Edge birimi yok", () => {
    const { settings, targets } = setup('tarayicilar: [chrome]\n');
    expect(buildPlan(targets, settings, { fast: false })).toHaveLength(12);
  });

  it('--hizli: sadece 1920x1080 ve Chrome', () => {
    const { settings, targets } = setup('ekranlar: [1366x768]\nedge_ekranlari: []\n');
    const units = buildPlan(targets, settings, { fast: true });
    expect(units.map((u) => `${u.viewport.label} ${u.browser}`)).toEqual([
      '1920x1080 chrome',
      '1920x1080 chrome',
      '1920x1080 chrome',
    ]);
  });

  it('--grep: harf duyarsız, ham ya da çevrilmiş adreste arar', () => {
    const { settings, targets } = setup();
    const byRaw = buildPlan(targets, settings, { fast: true, grep: 'EPIAS.com.tr/HOME' });
    expect(byRaw.map((u) => u.target.url)).toEqual(['https://seffaflik-test.example.com/home']);
    const byTranslated = buildPlan(targets, settings, { fast: true, grep: 'seffaflik-test' });
    expect(byTranslated).toHaveLength(3);
    expect(buildPlan(targets, settings, { fast: false, grep: 'yok' })).toEqual([]);
  });
});

describe('validateEdgeViewports', () => {
  it('varsayılanlarda hata vermez', () => {
    expect(() => validateEdgeViewports(setup().settings)).not.toThrow();
  });

  it("'ekranlar'da olmayan Edge ekranını reddeder", () => {
    const { settings } = setup('ekranlar: [1920x1080]\nedge_ekranlari: [1920x1080, 1366x768]\n');
    expect(() => validateEdgeViewports(settings)).toThrow(ConfigError);
    expect(() => validateEdgeViewports(settings)).toThrow(/1366x768 ekranı 'ekranlar' listesinde yok/);
  });
});

describe('findPreSteps', () => {
  const pages = `sayfalar:
  "https://seffaflik.epias.com.tr/home/":
    on_adimlar:
      - tikla: "role=tab[name='Grafik']"
  "https://seffaflik-test.example.com/fiyat?tarih=2024-01-01":
    on_adimlar:
      - sec: { hedef: "#bolge", deger: "Trakya" }
`;

  it('canlı adresle yazılan anahtarı test ortamına çevirip eşler (sondaki / önemsiz)', () => {
    const { settings, targets } = setup(pages);
    const home = targets.find((t) => t.url.endsWith('/home'));
    expect(home && findPreSteps(home, settings)).toEqual([{ action: 'click', target: "role=tab[name='Grafik']" }]);
  });

  it('test adresiyle yazılan anahtarı eşler; parametreler dahil', () => {
    const { settings, targets } = setup(pages);
    const price = targets.find((t) => t.url.includes('/fiyat'));
    expect(price && findPreSteps(price, settings)).toEqual([{ action: 'select', target: '#bolge', value: 'Trakya' }]);
  });

  it('eşleşmeyen sayfada ön adım yok', () => {
    const { settings, targets } = setup(pages);
    const other = targets.find((t) => t.url.endsWith('/uretim'));
    expect(other && findPreSteps(other, settings)).toEqual([]);
  });
});
