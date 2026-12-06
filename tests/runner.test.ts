// Tarayıcı testleri: bilgisayarda kurulu Google Chrome ile çalışır (tarayıcı indirilmez).
// Chrome yoksa bu dosya atlanır; diğer testler etkilenmez.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveTargets } from '../src/config/environment.js';
import { parseSettings, type Settings } from '../src/config/settings.js';
import { parseUrlList } from '../src/config/urlList.js';
import { launchInstalled, openBrowsers, type BrowserLauncher } from '../src/runner/browsers.js';
import { READY_TIMEOUT_MS } from '../src/runner/page.js';
import { buildPlan } from '../src/runner/plan.js';
import { runAll, SCREENSHOT_DIR } from '../src/runner/run.js';
import type { RunUnit, UnitResult } from '../src/types.js';
import { startStaticServer, type StaticServer } from './helpers/staticServer.js';

const chromeInstalled = await launchInstalled('chrome', false).then(
  async (browser) => {
    await browser.close();
    return true;
  },
  () => false,
);

if (!chromeInstalled) console.warn('Google Chrome bulunamadı; tarayıcı testleri atlandı.');

/** Edge yokmuş gibi davranan launcher: Chrome gerçek, Edge her zaman açılamaz. */
const withoutEdge: BrowserLauncher = (name, headed) =>
  name === 'msedge' ? Promise.reject(new Error('msedge bulunamadı')) : launchInstalled(name, headed);

/** PNG başlığından (IHDR) piksel boyutunu okur. */
function pngSize(file: string): { width: number; height: number } {
  const data = readFileSync(file);
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

describe.skipIf(!chromeInstalled)('runner (gerçek Chrome)', () => {
  let server: StaticServer;
  let reportDir: string;

  beforeAll(async () => {
    server = await startStaticServer();
  });

  afterAll(async () => {
    await server.close();
  });

  function setup(urls: string, extra = ''): { settings: Settings; units: RunUnit[] } {
    // Canlı adres sahte; test ortamı fixture sunucusu. Satırlar canlı adresle yazılıp teste çevrilir.
    const settings = parseSettings(`urunler:
  fixture:
    canli: https://canli.example.com/runner
    test: ${server.url}/runner
${extra}`);
    const { targets } = resolveTargets(parseUrlList(urls), settings, 'test');
    return { settings, units: buildPlan(targets, settings, { fast: false }) };
  }

  function freshReportDir(): string {
    reportDir = mkdtempSync(path.join(tmpdir(), 'ui-denetci-rapor-'));
    return reportDir;
  }

  afterAll(() => {
    if (reportDir !== undefined) rmSync(reportDir, { recursive: true, force: true });
  });

  it('fixture sunucusundaki 3 sayfayı bütün ekranlarda açar; Edge yoksa uyarıyla atlar', async () => {
    const { settings, units } = setup(
      `https://canli.example.com/runner/uzun.html
https://canli.example.com/runner/gec-hazir.html
https://canli.example.com/runner/on-adim.html
`,
      `sayfalar:
  "https://canli.example.com/runner/on-adim.html":
    on_adimlar:
      - tikla: "role=tab[name='Grafik']"
      - sec: { hedef: "#bolge", deger: "Trakya" }
`,
    );
    expect(units).toHaveLength(18);

    const dir = freshReportDir();
    const outcome = await runAll(units, { settings, parallel: 4, headed: false, reportDir: dir, launcher: withoutEdge });

    expect(outcome.skipped).toBe(6);
    expect(outcome.warnings.join(' ')).toContain('Microsoft Edge bu bilgisayarda kurulu değil');
    expect(outcome.results).toHaveLength(12);
    expect(outcome.results.filter((r) => r.error !== undefined)).toEqual([]);

    // Her birim için ekranlar/ altında bir tam sayfa görüntü
    const files = readdirSync(path.join(dir, SCREENSHOT_DIR));
    expect(files).toHaveLength(12);
    for (const result of outcome.results) {
      expect(result.screenshot.startsWith(`${SCREENSHOT_DIR}/`)).toBe(true);
      expect(files).toContain(path.basename(result.screenshot));
      expect(result.screenshot).toMatch(/^[a-z0-9._/-]+$/);
    }

    const shotOf = (page: string, label: string): UnitResult | undefined =>
      outcome.results.find((r) => r.unit.target.url.endsWith(page) && r.unit.viewport.label === label);

    // Tam sayfa: ekrandan uzun, kaydırınca yüklenen blok da görüntüde (2 blok + lazy blok)
    const long = shotOf('uzun.html', '1920x1080');
    const longSize = pngSize(path.join(dir, long?.screenshot ?? ''));
    expect(longSize.height).toBeGreaterThan(2700);

    // Ölçekli ekran: 1536 × 1.25 = 1920 piksel genişlik
    const scaled = shotOf('gec-hazir.html', '1536x864@1.25');
    expect(pngSize(path.join(dir, scaled?.screenshot ?? '')).width).toBe(1920);

    // Ön adımlar ortama çevrilmiş sayfada uygulandı
    expect(server.requests).toContain('/runner/isaret?sekme=grafik');
    expect(server.requests).toContain('/runner/isaret?bolge=Trakya');
    expect(server.requests).not.toContain('/runner/isaret?sekme=tablo');
  }, 120_000);

  it("'ready' gelmezse birim zaman aşımı hatasıyla biter, diğer birimler devam eder", async () => {
    const { settings, units } = setup(
      `https://canli.example.com/runner/hic-hazir-olmaz.html | ready: #hic-yok
https://canli.example.com/runner/gec-hazir.html | ready: #hazir
`,
      'ekranlar: [1280x720]\ntarayicilar: [chrome]\nedge_ekranlari: []\n',
    );
    const dir = freshReportDir();
    const started = Date.now();
    const outcome = await runAll(units, { settings, parallel: 2, headed: false, reportDir: dir, readyTimeoutMs: 2000 });
    expect(Date.now() - started).toBeLessThan(20_000);

    const [never, late] = outcome.results;
    expect(never?.error).toContain("'#hic-yok' seçicisi 2 saniyede görünmedi (urller.txt, satır 1)");
    expect(never?.screenshot).not.toBe(''); // kanıt için yine de görüntü alınır
    expect(late?.error).toBeUndefined();
    expect(readdirSync(path.join(dir, SCREENSHOT_DIR))).toHaveLength(2);
  }, 60_000);

  it('adımlı satırda her ekran ayrı taranır; yasak yazılı öğeye tıklanmaz; bulunamayan adım hata verir (İP-22)', async () => {
    const { settings, units } = setup(
      `https://canli.example.com/runner/popup-zincir.html | ready: h1 | adim: buton "Detay" | bekle: #modal | adim: buton "İlerle"
https://canli.example.com/runner/popup-zincir.html?yasak | ready: h1 | adim: #islem
https://canli.example.com/runner/popup-zincir.html?eksik | ready: h1 | adim: buton "Yok"
`,
      'ekranlar: [1280x720]\ntarayicilar: [chrome]\nedge_ekranlari: []\n',
    );
    expect(units).toHaveLength(7);
    const dir = freshReportDir();
    const outcome = await runAll(units, { settings, parallel: 4, headed: false, reportDir: dir });
    const [base, detail, next, forbiddenBase, forbidden, missingBase, missing] = outcome.results;
    const checksOf = (result: UnitResult | undefined): string[] => (result?.findings ?? []).map((f) => f.checkId);

    // Sayfanın kendisi temiz; taşma sadece modal ekranında, kırık görsel sadece 2. ekranda
    expect(base?.error).toBeUndefined();
    expect(checksOf(base)).toEqual([]);
    expect(detail?.unit.stage).toEqual({ index: 1, label: 'Detay' });
    expect(detail?.error).toBeUndefined();
    expect(checksOf(detail)).toContain('yatay-tasma');
    expect(checksOf(detail)).not.toContain('kirik-gorsel');
    expect(next?.unit.stage?.label).toBe('Detay › İlerle');
    expect(next?.error).toBeUndefined();
    expect(checksOf(next)).toContain('kirik-gorsel');
    expect(checksOf(next)).not.toContain('yatay-tasma');
    expect(detail?.screenshot).toContain('-a1-detay-');

    // Seçici "Kaydet" butonunu gösteriyor: tıklanmadı, istek gitmedi
    expect(forbiddenBase?.error).toBeUndefined();
    expect(forbidden?.error).toContain("urller.txt, satır 2: 1. adım '#islem' tıklanmadı: öğenin yazısında yasak bir kelime var ('kaydet')");
    expect(server.requests).not.toContain('/runner/isaret?kaydet=1');

    // Bulunamayan adım: sadece o ekran hatalı
    expect(missingBase?.error).toBeUndefined();
    expect(missing?.error).toContain(`urller.txt, satır 3: 1. adım 'buton "Yok"' 10 saniyede bulunamadı ya da tıklanamadı.`);
  }, 120_000);

  it('hazır bekleme süresi varsayılan olarak 30 saniye', () => {
    expect(READY_TIMEOUT_MS).toBe(30_000);
  });
});

describe('openBrowsers', () => {
  it('hiçbir tarayıcı açılamazsa Türkçe hata verir', async () => {
    const none: BrowserLauncher = () => Promise.reject(new Error('yok'));
    await expect(openBrowsers(['chrome', 'msedge'], false, none)).rejects.toThrow(
      /Hiçbir tarayıcı açılamadı.*Google Chrome ya da Microsoft Edge kurun/,
    );
  });
});
