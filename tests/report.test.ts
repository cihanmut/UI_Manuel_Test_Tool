// HTML rapor (İP-12): saf hesaplar ve gerçek Chrome'da file:// ile açılan rapor (özet, tablo,
// filtreler, bulgu detayları, kopyala/gizle, taşınan klasörde görseller).
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, BrowserContext, Page } from 'playwright';
import { fingerprint } from '../src/report/fingerprint.js';
import {
  escapeHtml,
  formatDuration,
  issueText,
  renderReport,
  summarize,
  writeReport,
  type ReportComparison,
} from '../src/report/html.js';
import { launchInstalled } from '../src/runner/browsers.js';
import type { Finding, RunResult, RunUnit, UnitResult } from '../src/types.js';
import { chromeAvailable } from './helpers/checkHarness.js';

function unitOf(url: string, label: string, browser: RunUnit['browser'] = 'chrome'): RunUnit {
  const [width = 0, height = 0] = label.split('x').map(Number);
  return {
    target: { product: 'seffaflik', env: 'test', url, entry: { raw: url, line: 1, screens: 'varsayilan' } },
    viewport: { label, width, height, scale: 1 },
    browser,
  };
}

const HOME = 'https://test.example.com/home';
const PRICE = 'https://test.example.com/fiyat?tarih=2024-01-01';

const silent: Finding = {
  checkId: 'sessiz-hata',
  severity: 'kritik',
  message: 'Sunucu 404 yanıtı döndü: GET https://test.example.com/yok.png.',
  details: { tur: 'yanit', anahtar: 'yanit 404 GET https://test.example.com/yok.png', tekrar: 1 },
};
const overflow: Finding = {
  checkId: 'yatay-tasma',
  severity: 'orta',
  message: 'Öğe sayfanın sağ kenarını 240 px aşıyor, sayfa yatay kayıyor.',
  selector: '#genis',
  box: { x: 10, y: 10, width: 100, height: 20 },
  details: { tasma: 240 },
  screenshot: 'ekranlar/001-k01.png',
};
const clipped: Finding = {
  checkId: 'kirpik-metin',
  severity: 'bilgi',
  message: 'Metin kırpılmış, tam hali ipucunda var: "Uzun başlık".',
  selector: 'th:nth-of-type(2)',
  box: { x: 10, y: 50, width: 60, height: 20 },
  details: { metin: 'Uzun başlık', tekrar: 1 },
  screenshot: 'ekranlar/001-k02.png',
};
const scripted: Finding = {
  checkId: 'bozuk-metin',
  severity: 'orta',
  message: 'Sayfada \'undefined\' görünüyor: "<script>alert(1)</script>".',
  selector: '#x',
  details: { metin: '</script><b>kalın</b>' },
};

function sampleResult(): RunResult {
  const units: UnitResult[] = [
    { unit: unitOf(HOME, '1920x1080'), findings: [overflow, silent, clipped], screenshot: 'ekranlar/001.png', durationMs: 4200 },
    { unit: unitOf(HOME, '1920x1080', 'msedge'), findings: [], screenshot: '', durationMs: 900, error: 'Sayfa açılamadı: zaman aşımı.' },
    { unit: unitOf(HOME, '1366x768'), findings: [], screenshot: 'ekranlar/003.png', durationMs: 3000 },
    { unit: unitOf(PRICE, '1920x1080'), findings: [scripted], screenshot: 'ekranlar/004.png', durationMs: 2500 },
  ];
  return {
    startedAt: '2026-12-05T08:30:00.000Z',
    finishedAt: '2026-12-05T08:33:12.000Z',
    env: 'test',
    os: 'macos',
    units: structuredClone(units),
  };
}

function comparisonFor(result: RunResult): ReportComparison {
  const first = result.units[0];
  if (first === undefined) throw new Error('birim yok');
  return { statuses: new Map([[fingerprint(clipped, first.unit), 'devam-eden']]), resolved: 2 };
}

describe('parmak izi', () => {
  it('16 haneli, kararlı; ekran, tarayıcı ve seçici farkı farklı iz verir; alan adı ve # etkilemez', () => {
    const unit = unitOf(HOME, '1920x1080');
    const print = fingerprint(overflow, unit);
    expect(print).toMatch(/^[0-9a-f]{16}$/);
    expect(fingerprint(structuredClone(overflow), structuredClone(unit))).toBe(print);
    expect(fingerprint(overflow, unitOf(HOME, '1366x768'))).not.toBe(print);
    expect(fingerprint(overflow, unitOf(HOME, '1920x1080', 'msedge'))).not.toBe(print);
    expect(fingerprint({ ...overflow, selector: '#baska' }, unit)).not.toBe(print);
    expect(fingerprint(overflow, unitOf('https://seffaflik.epias.com.tr/home#ust', '1920x1080'))).toBe(print);
    expect(fingerprint(overflow, unitOf(`${HOME}?a=1`, '1920x1080'))).not.toBe(print);
  });

  it('seçicisi olmayan bulguda details.anahtar kullanılır', () => {
    const unit = unitOf(HOME, '1920x1080');
    const other = { ...silent, details: { ...silent.details, anahtar: 'konsol x' } };
    expect(fingerprint(other, unit)).not.toBe(fingerprint(silent, unit));
    const reworded: Finding = { ...silent, message: 'Başka mesaj.' };
    expect(fingerprint(reworded, unit)).toBe(fingerprint(silent, unit));
  });
});

describe('rapor hesapları', () => {
  it('süre biçimi', () => {
    expect(formatDuration(400)).toBe('0 sn');
    expect(formatDuration(42_000)).toBe('42 sn');
    expect(formatDuration(192_000)).toBe('3 dk 12 sn');
    expect(formatDuration(3_900_000)).toBe('1 sa 5 dk');
  });

  it('özet: sayfa, birim, önem, yeni/devam eden/çözülen ve süre', () => {
    const result = sampleResult();
    expect(summarize(result)).toEqual({
      pages: 2,
      units: 4,
      failedUnits: 1,
      findings: 4,
      bySeverity: { kritik: 1, orta: 2, bilgi: 1 },
      newFindings: 4,
      ongoing: 0,
      suppressed: 0,
      resolved: 0,
      durationMs: 192_000,
    });
    expect(summarize(result, comparisonFor(result))).toMatchObject({ newFindings: 3, ongoing: 1, resolved: 2 });
  });

  it('kopyala metni hata kaydı biçiminde; seçicisiz bulguda seçici satırı yok', () => {
    const result = sampleResult();
    const [first] = result.units;
    if (first === undefined) throw new Error('birim yok');
    const lines = issueText(result, first, overflow).split('\n');
    expect(lines).toEqual([
      '[orta] yatay-tasma: Öğe sayfanın sağ kenarını 240 px aşıyor, sayfa yatay kayıyor.',
      `Adres: ${HOME}`,
      'Ekran: 1920x1080 · Tarayıcı: chrome · Ortam: test · İşletim sistemi: macos',
      'Seçici: #genis',
      'Ayrıntılar: tasma=240',
      'Görüntü: ekranlar/001-k01.png',
      expect.stringMatching(/^Tarih: \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/),
      `Parmak izi: ${fingerprint(overflow, first.unit)}`,
    ]);
    const silentText = issueText(result, first, silent);
    expect(silentText).not.toContain('Seçici:');
    expect(silentText).toContain('Görüntü: ekranlar/001.png');
  });

  it('adımlı ekran tabloda ayrı satır, başlıkta ve kopyala metninde adımlarıyla görünür (İP-22)', () => {
    const base = unitOf(PRICE, '1920x1080');
    const detail: RunUnit = { ...unitOf(PRICE, '1920x1080'), stage: { index: 1, label: 'Detay' } };
    const result: RunResult = {
      ...sampleResult(),
      units: [
        { unit: base, findings: [], screenshot: '', durationMs: 1 },
        { unit: detail, findings: [overflow], screenshot: '', durationMs: 1 },
      ],
    };
    const html = renderReport(result);
    const label = escapeHtml(`${PRICE} › Detay`);
    expect(html).toContain(`<td class="adres">${escapeHtml(PRICE)}</td>`);
    expect(html).toContain(`<td class="adres">${label}</td>`);
    expect(html).toContain(`<h3>${label} · 1920x1080 · Chrome</h3>`);
    expect(summarize(result).pages).toBe(1);
    const text = issueText(result, { unit: detail, findings: [overflow], screenshot: '', durationMs: 1 }, overflow);
    expect(text).toContain(`Adres: ${PRICE}\nAdımlar: Detay\nEkran: 1920x1080`);
    expect(text).toContain(`Parmak izi: ${fingerprint(overflow, detail)}`);
    expect(fingerprint(overflow, detail)).not.toBe(fingerprint(overflow, base));
  });

  it('HTML kaçışlanır; dış kaynak ve mutlak yol yok', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&#60;a href=&#34;x&#34;&#62;&#39;&#38;&#39;&#60;/a&#62;');
    const html = renderReport(sampleResult());
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<b>kalın</b>');
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html.match(/<\/script/g)).toHaveLength(1);
    expect(html).not.toMatch(/<link|<script src|@import|url\(|src="(https?:|\/|file:)|href="(\/|file:)/i);
    expect(html).not.toContain(tmpdir());
  });
});

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn('Google Chrome bulunamadı; HTML rapor tarayıcı testleri atlandı.');

describe.skipIf(!chromeInstalled)('HTML rapor (gerçek Chrome, file://)', () => {
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let tempDir: string;
  let reportDir: string;
  let result: RunResult;

  /** Panoya yazılanları kaydeden sahte `navigator.clipboard`. */
  const RECORD_CLIPBOARD = `
    window.__pano = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text) => { window.__pano.push(text); return Promise.resolve(); } },
    });`;

  async function openReport(dir: string, init?: string): Promise<Page> {
    const tab = await context.newPage();
    if (init !== undefined) await tab.addInitScript(init);
    await tab.goto(pathToFileURL(path.join(dir, 'rapor.html')).href);
    return tab;
  }

  beforeAll(async () => {
    browser = await launchInstalled('chrome', false);
    context = await browser.newContext();
    tempDir = mkdtempSync(path.join(tmpdir(), 'ui-denetci-rapor-'));
    reportDir = path.join(tempDir, 'asil');
    mkdirSync(path.join(reportDir, 'ekranlar'), { recursive: true });
    // Gerçek PNG'ler: raporun bağladığı her görüntü Chrome ile üretilir
    const painter = await context.newPage();
    await painter.setViewportSize({ width: 200, height: 120 });
    for (const [file, color] of [
      ['001.png', '#cde'],
      ['001-k01.png', '#e00000'],
      ['001-k02.png', '#0a0'],
      ['003.png', '#eee'],
      ['004.png', '#ddd'],
    ] as const) {
      await painter.setContent(`<body style="margin:0;background:${color}"></body>`);
      await painter.screenshot({ path: path.join(reportDir, 'ekranlar', file) });
    }
    await painter.close();
    result = sampleResult();
    writeReport(reportDir, result, comparisonFor(result));
    page = await openReport(reportDir, RECORD_CLIPBOARD);
  });

  afterAll(async () => {
    await browser.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('özet sayıları', async () => {
    const tiles = await page.locator('#ozet > div').evaluateAll((divs) =>
      divs.map((div) => [div.querySelector('span')?.textContent ?? '', div.querySelector('b')?.textContent ?? '']),
    );
    expect(Object.fromEntries(tiles)).toEqual({
      sayfa: '2',
      'birim (sayfa × ekran × tarayıcı)': '4',
      'hatalı birim': '1',
      kritik: '1',
      orta: '2',
      bilgi: '1',
      yeni: '3',
      'devam eden': '1',
      çözülen: '2',
      gizlenen: '0',
      süre: '3 dk 12 sn',
      ortam: 'test',
      'işletim sistemi': 'macos',
    });
  });

  it('sayfa × ekran tablosu: hücrede tarayıcı başına rozet, rozet birime götürür', async () => {
    const rows = await page.locator('#matris tr').evaluateAll((trs) =>
      trs.map((tr) => Array.from(tr.children).map((cell) => (cell.textContent ?? '').trim())),
    );
    expect(rows).toEqual([
      ['Adres', '1920x1080', '1366x768'],
      [HOME, 'Chrome 3Edge hata', 'Chrome 0'],
      [PRICE, 'Chrome 1', '—'],
    ]);
    expect(await page.locator('#matris a.rozet').evaluateAll((links) => links.map((a) => [a.textContent, a.className, a.getAttribute('href')]))).toEqual([
      ['Chrome 3', 'rozet onem-kritik', '#birim-001'],
      ['Edge hata', 'rozet hata', '#birim-002'],
      ['Chrome 0', 'rozet temiz', '#birim-003'],
      ['Chrome 1', 'rozet onem-orta', '#birim-004'],
    ]);
    await page.locator('#matris a', { hasText: 'Edge hata' }).click();
    expect(await page.evaluate(() => location.hash)).toBe('#birim-002');
    await expect.poll(() => page.locator('#birim-002 .birim-hata').textContent()).toBe('Hata: Sayfa açılamadı: zaman aşımı.');
  });

  it('bulgu detayları: önem sırası, mesaj, seçici, ayrıntılar ve yakın görüntü', async () => {
    const first = page.locator('#birim-001 article.bulgu');
    expect(await first.evaluateAll((cards) => cards.map((card) => [card.getAttribute('data-onem'), card.getAttribute('data-durum')]))).toEqual([
      ['kritik', 'yeni'],
      ['orta', 'yeni'],
      ['bilgi', 'devam-eden'],
    ]);
    const card = first.nth(1);
    expect(await card.locator('.mesaj').textContent()).toBe(overflow.message);
    expect(await card.locator('table.ayrinti').innerText()).toMatch(/seçici\s+#genis\s+tasma\s+240/);
    const img = card.locator('img');
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    expect(await card.locator('a.gorsel').getAttribute('href')).toBe('ekranlar/001.png');
    // Kaçışlanan metin sayfada metin olarak görünür, işlenmez
    expect(await page.locator('#birim-004 .mesaj').textContent()).toBe(scripted.message);
    expect(await page.locator('#birim-004 b').count()).toBe(0);
    expect(await page.locator('#birim-003 .bos').textContent()).toBe('Bulgu yok.');
  });

  it('önem ve "sadece yeniler" filtreleri; hatalı birim görünür kalır', async () => {
    const tab = await openReport(reportDir);
    const visible = (): Promise<(string | null)[]> =>
      tab.locator('article.bulgu:visible').evaluateAll((cards) => cards.map((card) => card.querySelector('code')?.textContent ?? null));
    expect(await visible()).toEqual(['sessiz-hata', 'yatay-tasma', 'kirpik-metin', 'bozuk-metin']);
    expect(await tab.locator('#gorunen-sayi').textContent()).toBe('4 bulgu gösteriliyor');

    await tab.locator('[data-filtre-onem="orta"]').uncheck();
    expect(await visible()).toEqual(['sessiz-hata', 'kirpik-metin']);
    expect(await tab.locator('#gorunen-sayi').textContent()).toBe('2 bulgu gösteriliyor');
    expect(await tab.locator('#birim-004').isVisible()).toBe(false);
    expect(await tab.locator('#birim-002').isVisible()).toBe(true);
    expect(await tab.locator('#birim-003').isVisible()).toBe(true);

    await tab.locator('#sadece-yeniler').check();
    expect(await visible()).toEqual(['sessiz-hata']);
    await tab.locator('[data-filtre-onem="kritik"]').uncheck();
    expect(await visible()).toEqual([]);
    expect(await tab.locator('#birim-001').isVisible()).toBe(false);
    expect(await tab.locator('#birim-002').isVisible()).toBe(true);
    expect(await tab.locator('#gorunen-sayi').textContent()).toBe('0 bulgu gösteriliyor');

    await tab.locator('#sadece-yeniler').uncheck();
    await tab.locator('[data-filtre-onem="kritik"]').check();
    await tab.locator('[data-filtre-onem="orta"]').check();
    expect(await visible()).toHaveLength(4);
    await tab.close();
  });

  it('kopyala hata kaydı metnini, gizle gizleme satırını panoya koyar', async () => {
    const [first, , , fourth] = result.units;
    if (first === undefined || fourth === undefined) throw new Error('birim yok');
    const card = page.locator('#birim-001 article.bulgu').nth(1);
    await card.getByRole('button', { name: 'Kopyala' }).click();
    await expect.poll(() => card.locator('.bildirim').textContent()).toBe('Kopyalandı');
    await card.getByRole('button', { name: 'Gizle' }).click();
    await page.locator('#birim-004 article.bulgu').getByRole('button', { name: 'Kopyala' }).click();
    const clipboard = await page.evaluate(() => (window as unknown as { __pano: string[] }).__pano);
    const today = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    expect(clipboard).toEqual([
      issueText(result, first, overflow),
      `${fingerprint(overflow, first.unit)} | ${today} | <gerekçe yazın>`,
      issueText(result, fourth, scripted),
    ]);
    expect(clipboard[1]).toMatch(/^[0-9a-f]{16} \| \d{4}-\d{2}-\d{2} \| <gerekçe yazın>$/);
    expect(await card.locator('code.iz').textContent()).toBe(fingerprint(overflow, first.unit));
  });

  it('clipboard yoksa execCommand yedeğiyle kopyalar; o da olmazsa metin elle seçilecek kutuda açılır', async () => {
    const [first] = result.units;
    if (first === undefined) throw new Error('birim yok');
    const noClipboard = `
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      window.__kopya = [];
      document.addEventListener('copy', () => window.__kopya.push(document.querySelector('body > textarea').value));`;
    const tab = await openReport(reportDir, noClipboard);
    const card = tab.locator('#birim-001 article.bulgu').nth(1);
    await card.getByRole('button', { name: 'Kopyala' }).click();
    await expect.poll(() => card.locator('.bildirim').textContent()).toBe('Kopyalandı');
    expect(await tab.evaluate(() => (window as unknown as { __kopya: string[] }).__kopya)).toEqual([issueText(result, first, overflow)]);

    await tab.evaluate(() => {
      document.execCommand = () => false;
    });
    await card.getByRole('button', { name: 'Kopyala' }).click();
    await expect.poll(() => card.locator('.bildirim').textContent()).toBe('Kopyalanamadı, metni elle seçin');
    expect(await card.locator('textarea.elle').isVisible()).toBe(true);
    expect(await card.locator('textarea.elle').inputValue()).toBe(issueText(result, first, overflow));
    await tab.close();
  });

  it('gizlenen bulgu başta görünmez, kutucukla gerekçesiyle açılır; süresi dolan not alır; yeniler önde (İP-13)', async () => {
    const own = sampleResult();
    const [first] = own.units;
    if (first === undefined) throw new Error('birim yok');
    const hiddenPrint = fingerprint(overflow, first.unit);
    const expiredPrint = fingerprint(silent, first.unit);
    const comparison: ReportComparison = {
      statuses: new Map([
        [hiddenPrint, 'gizlenen'],
        [expiredPrint, 'devam-eden'],
      ]),
      resolved: 1,
      suppressed: new Map([[hiddenPrint, { date: '2026-12-01', reason: 'Bilinen taşma, JIRA-12', line: 2 }]]),
      expired: new Map([[expiredPrint, { date: '2026-10-01', reason: 'Eski gizleme', line: 3 }]]),
      previous: '2026-12-04_0830-test-macos',
    };
    const dir = path.join(tempDir, 'gizli');
    mkdirSync(dir, { recursive: true });
    writeReport(dir, own, comparison);
    const tab = await openReport(dir);
    const visible = (): Promise<(string | null)[]> =>
      tab.locator('article.bulgu:visible').evaluateAll((cards) => cards.map((card) => card.querySelector('code')?.textContent ?? null));

    expect(await tab.locator('#karsilastirma').textContent()).toBe('Karşılaştırılan çalıştırma: 2026-12-04_0830-test-macos');
    const tiles = Object.fromEntries(
      await tab.locator('#ozet > div').evaluateAll((divs) =>
        divs.map((div) => [div.querySelector('span')?.textContent ?? '', div.querySelector('b')?.textContent ?? '']),
      ),
    );
    expect(tiles).toMatchObject({ kritik: '1', orta: '1', bilgi: '1', yeni: '2', 'devam eden': '1', çözülen: '1', gizlenen: '1' });
    expect(await tab.locator('#matris a.rozet').first().textContent()).toBe('Chrome 2');

    // Birim içinde yeniler önde: yeni, devam eden, gizlenen
    expect(
      await tab.locator('#birim-001 article.bulgu').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-durum'))),
    ).toEqual(['yeni', 'devam-eden', 'gizlenen']);
    expect(await visible()).toEqual(['kirpik-metin', 'sessiz-hata', 'bozuk-metin']);
    expect(await tab.locator('#gorunen-sayi').textContent()).toBe('3 bulgu gösteriliyor');
    expect(await tab.locator('#birim-001 .suresi-doldu').textContent()).toBe('Gizleme süresi doldu (2026-10-01): Eski gizleme');

    await tab.locator('#gizlenenleri-goster').check();
    expect(await visible()).toEqual(['kirpik-metin', 'sessiz-hata', 'yatay-tasma', 'bozuk-metin']);
    const hidden = tab.locator('article.bulgu[data-durum="gizlenen"]');
    expect(await hidden.locator('.durum').textContent()).toBe('gizlenen');
    expect(await hidden.locator('.gizleme').textContent()).toBe('Gizlendi (2026-12-01): Bilinen taşma, JIRA-12');

    await tab.locator('#sadece-yeniler').check();
    expect(await visible()).toEqual(['kirpik-metin', 'bozuk-metin']);
    await tab.close();
  });

  it('klasör başka yere taşınınca görseller açılır', async () => {
    const moved = path.join(tempDir, 'tasinan', 'baska-klasor');
    cpSync(reportDir, moved, { recursive: true });
    rmSync(reportDir, { recursive: true, force: true });
    const tab = await openReport(moved);
    const images = tab.locator('img');
    expect(await images.count()).toBe(2);
    for (let i = 0; i < 2; i++) {
      const img = images.nth(i);
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    }
    const links = await tab.locator('a[target="_blank"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) expect(href.startsWith(pathToFileURL(moved).href)).toBe(true);
    await tab.close();
  });
});
