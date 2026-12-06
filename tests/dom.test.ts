// Ortak DOM yardımcısının tarayıcı testleri: seçici, kutu ve tsx `__name` dolgusu. Kurulu Chrome ister.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright';
import { collectTextSamples, installDomHelpers, installNameShim, toRegexSource } from '../src/checks/dom.js';
import { collectBrokenAssets } from '../src/checks/kirik-gorsel.js';
import { collectClippedText } from '../src/checks/kirpik-metin.js';
import { collectOverflow } from '../src/checks/yatay-tasma.js';
import { launchInstalled } from '../src/runner/browsers.js';
import { scrollToEnd } from '../src/runner/page.js';
import { chromeAvailable } from './helpers/checkHarness.js';
import { startStaticServer, type StaticServer } from './helpers/staticServer.js';

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn('Google Chrome bulunamadı; DOM yardımcısı testleri atlandı.');

describe.skipIf(!chromeInstalled)('collectTextSamples (gerçek Chrome)', () => {
  let server: StaticServer;
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    server = await startStaticServer();
    browser = await launchInstalled('chrome', false);
    page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.goto(`${server.url}/kontroller/dom-secici.html`);
  });

  afterAll(async () => {
    await browser.close();
    await server.close();
  });

  it('her örnek için sayfada tek öğe bulan seçici ve belge koordinatlı kutu üretir', async () => {
    const samples = await collectTextSamples(page, toRegexSource(/NaN/));
    expect(samples.map((s) => [s.text, s.selector])).toEqual([
      ['NaN birinci', '#ozet > p:nth-of-type(1)'],
      ['NaN ikinci', '#ozet > p:nth-of-type(2)'],
      ['NaN otomatik kimlik', 'body > div:nth-of-type(2) > span'],
      ['NaN test kimliği', '[data-testid="kart"] > span'],
      ['NaN tekrar 1', 'body > div:nth-of-type(4) > b'],
      ['NaN tekrar 2', 'body > div:nth-of-type(5) > b'],
      ['NaN liste', 'body > section > ul > li:nth-of-type(2)'],
      ['NaN altta', '#alt'],
    ]);
    for (const s of samples) {
      expect(await page.locator(s.selector).count()).toBe(1);
      expect(await page.locator(s.selector).textContent()).toBe(s.text);
      expect(s.box.width).toBeGreaterThan(0);
      expect(s.box.height).toBeGreaterThan(0);
    }
    // Kaydırılmış olsa da kutu belge koordinatındadır
    const before = samples.find((s) => s.text === 'NaN altta')?.box.y;
    await page.evaluate(() => window.scrollTo(0, 1000));
    const after = (await collectTextSamples(page, toRegexSource(/altta/)))[0]?.box.y;
    expect(before).toBeGreaterThan(2000);
    expect(after).toBe(before);
  });

  it("__name dolgusu: tsx'in eklediği __name çağrısı tarayıcıda çalışır", async () => {
    await installNameShim(page);
    expect(await page.evaluate('__name(() => 7, "f")()')).toBe(7);
  });

  it('installDomHelpers sadece JS globali tanımlar, DOM değişmez', async () => {
    await page.goto(`${server.url}/kontroller/dom-secici.html`);
    const before = await page.evaluate(() => document.documentElement.outerHTML);
    await installDomHelpers(page);
    await installDomHelpers(page);
    expect(await page.evaluate('typeof globalThis.__uiDenetci.selectorFor')).toBe('function');
    expect(await page.evaluate(() => document.documentElement.outerHTML)).toBe(before);
  });

  it("yatay-tasma ve kirpik-metin seçicileri sayfada tek öğe bulur (SVG dahil)", async () => {
    const selectors: string[] = [];
    await page.goto(`${server.url}/kontroller/yatay-tasma-var.html`);
    selectors.push(...(await collectOverflow(page)).items.map((i) => i.selector));
    for (const selector of selectors) expect(await page.locator(selector).count()).toBe(1);
    await page.goto(`${server.url}/kontroller/kirpik-metin-var.html`);
    const clipped = (await collectClippedText(page)).map((i) => i.selector);
    expect(clipped).toHaveLength(10);
    for (const selector of clipped) expect(await page.locator(selector).count()).toBe(1);
  });

  it('kirik-gorsel seçicileri sayfada tek öğe bulur', async () => {
    await page.goto(`${server.url}/kontroller/kirik-gorsel-var.html`);
    const scan = await collectBrokenAssets(page);
    const selectors = [...scan.images, ...scan.fonts].map((i) => i.selector);
    expect(selectors).toHaveLength(7);
    for (const selector of selectors) expect(await page.locator(selector).count()).toBe(1);
  });

  it("kirik-gorsel-yok fixture'ı Hariç durumlarını gerçekten içeriyor (kaydırmadan sonra)", async () => {
    await page.goto(`${server.url}/kontroller/kirik-gorsel-yok.html`);
    await scrollToEnd(page, 720);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const state = await page.evaluate(() => {
      const img = (id: string): HTMLImageElement => document.getElementById(id) as HTMLImageElement;
      const font = (family: string): string | undefined => {
        let status: string | undefined;
        document.fonts.forEach((face) => {
          if (face.family.replace(/"/g, '') === family) status = face.status;
        });
        return status;
      };
      return {
        tetiklenmeyen: img('tetiklenmeyen').complete,
        altLazy: [img('alt-lazy').complete, img('alt-lazy').naturalWidth > 0],
        jsLazy: img('js-lazy').currentSrc,
        sifir: [img('sifir').complete, img('sifir').naturalWidth],
        gizli: [img('gizli-none').complete, img('gizli-none').naturalWidth],
        yedekli: font('Yedekli'),
        kullanilmayan: font('Kullanilmayan'),
      };
    });
    expect(state).toEqual({
      tetiklenmeyen: false,
      altLazy: [true, true],
      jsLazy: '',
      sifir: [true, 0],
      gizli: [true, 0],
      yedekli: 'loaded',
      kullanilmayan: 'unloaded',
    });
  });
});
