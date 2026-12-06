// Kanıt görüntüsü (İP-11): saf hesaplar ve gerçek Chrome'da kırmızı kutu, etiket, yakın görüntü.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright';
import { collectClippedText } from '../src/checks/kirpik-metin.js';
import { collectOverflow, yatayTasma } from '../src/checks/yatay-tasma.js';
import {
  BORDER_PX,
  CROP_MARGIN_PX,
  MAX_CROPS_PER_UNIT,
  OVERLAY_ATTRIBUTE,
  addOverlay,
  captureEvidence,
  cropClip,
  cropFileName,
  drawnBox,
  overlayBoxes,
  removeOverlay,
} from '../src/evidence/screenshot.js';
import { launchInstalled } from '../src/runner/browsers.js';
import type { Check, Finding } from '../src/types.js';
import { chromeAvailable, startCheckHarness, type CheckHarness } from './helpers/checkHarness.js';

const finding = (checkId: string, box?: Finding['box']): Finding => ({
  checkId,
  severity: 'orta',
  message: 'Deneme.',
  ...(box === undefined ? {} : { box }),
});

describe('kanıt hesapları', () => {
  it('boyutu sıfır olan kutu ortası korunarak en az 8 px çizilir', () => {
    expect(drawnBox({ x: 10, y: 10, width: 0, height: 0 })).toEqual({ x: 6, y: 6, width: 8, height: 8 });
    expect(drawnBox({ x: 1, y: 2, width: 30, height: 40 })).toEqual({ x: 1, y: 2, width: 30, height: 40 });
  });

  it('aynı kutudaki kimlikler tek etikette birleşir; kutusuz bulgu çizilmez', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    const b = { x: 5, y: 5, width: 10, height: 10 };
    expect(
      overlayBoxes([finding('yatay-tasma', a), finding('sessiz-hata'), finding('kirpik-metin', a), finding('yatay-tasma', a), finding('kirpik-metin', b)]),
    ).toEqual([
      { box: a, label: 'yatay-tasma, kirpik-metin' },
      { box: b, label: 'kirpik-metin' },
    ]);
  });

  it('yakın görüntü alanı: kutu + pay, sayfa sınırında kesilir', () => {
    const page = { width: 1000, height: 800 };
    expect(cropClip({ x: 200, y: 300, width: 100, height: 50 }, page)).toEqual({
      x: 200 - CROP_MARGIN_PX,
      y: 300 - CROP_MARGIN_PX,
      width: 100 + 2 * CROP_MARGIN_PX,
      height: 50 + 2 * CROP_MARGIN_PX,
    });
    expect(cropClip({ x: 0, y: 0, width: 1200, height: 20 }, page)).toEqual({ x: 0, y: 0, width: 1000, height: 100 });
    expect(cropClip({ x: 50, y: 50, width: 0, height: 0 }, page)).toEqual({ x: 0, y: 0, width: 134, height: 134 });
    expect(cropClip({ x: 2000, y: 2000, width: 10, height: 10 }, page)).toBeUndefined();
  });

  it('yakın görüntü dosya adı tam sayfa görüntünün adından türer', () => {
    expect(cropFileName('ekranlar/001-seffaflik-home-1920x1080-chrome.png', 0)).toBe('ekranlar/001-seffaflik-home-1920x1080-chrome-k01.png');
    expect(cropFileName('001.png', 11)).toBe('001-k12.png');
  });
});

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn('Google Chrome bulunamadı; kanıt görüntüsü tarayıcı testleri atlandı.');

type Rgb = [number, number, number];
const isRed = ([r, g, b]: Rgb): boolean => r > 200 && g < 40 && b < 40;

describe.skipIf(!chromeInstalled)('kanıt görüntüsü (gerçek Chrome)', () => {
  let harness: CheckHarness;
  let browser: Browser;
  let viewer: Page;
  let work: Page;
  let tempDir: string;

  /** PNG'yi tarayıcıda canvas'a çizip verilen noktaların rengini okur (ek kütüphane gerekmez). */
  const pixels = async (file: string, points: [number, number][]): Promise<Rgb[]> => {
    const dataUrl = `data:image/png;base64,${readFileSync(file).toString('base64')}`;
    return viewer.evaluate(
      async ({ dataUrl, points }) => {
        const img = new Image();
        img.src = dataUrl;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas yok');
        ctx.drawImage(img, 0, 0);
        return points.map(([x, y]) => {
          const d = ctx.getImageData(x, y, 1, 1).data;
          return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0] as [number, number, number];
        });
      },
      { dataUrl, points },
    );
  };

  beforeAll(async () => {
    harness = await startCheckHarness();
    browser = await launchInstalled('chrome', false);
    viewer = await browser.newPage();
    work = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    tempDir = mkdtempSync(path.join(tmpdir(), 'ui-denetci-kanit-'));
  });

  afterAll(async () => {
    await browser.close();
    await harness.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('taşma fixture görüntüsünde suçlu öğe kırmızı kutulu ve kontrol adı etiketli; yakın görüntü var', async () => {
    const run = await harness.run(yatayTasma, 'kontroller/yatay-tasma-var.html');
    expect(run.error).toBeUndefined();
    const [first] = run.findings;
    const box = first?.box;
    if (first === undefined || box === undefined) throw new Error('kutulu bulgu yok');

    // Tam sayfa görüntü: kutunun üst, alt ve sağ kenarı kırmızı; içi kırmızı değil; etiket zemini kırmızı
    const x = box.x + 20;
    const labelTop = box.y - BORDER_PX - 18;
    const full = await pixels(path.join(run.reportDir, run.screenshot), [
      [x, box.y - 2],
      [x, box.y + box.height + 1],
      [box.x + box.width + 1, box.y + Math.floor(box.height / 2)],
      [x, box.y + Math.floor(box.height / 2)],
      [Math.max(0, box.x - BORDER_PX) + 1, labelTop + 1],
    ]);
    expect(full.slice(0, 3).every(isRed)).toBe(true);
    expect(isRed(full[3] ?? [0, 0, 0])).toBe(false);
    expect(isRed(full[4] ?? [0, 0, 0])).toBe(true);

    // Her kutulu bulgunun yakın görüntüsü var; kutunun üst kenarı yakın görüntüde de kırmızı
    for (const [index, f] of run.findings.entries()) {
      expect(f.screenshot).toBe(cropFileName(run.screenshot, index));
      expect(existsSync(path.join(run.reportDir, f.screenshot ?? ''))).toBe(true);
    }
    const clipX = Math.max(0, box.x - CROP_MARGIN_PX);
    const clipY = Math.max(0, box.y - CROP_MARGIN_PX);
    const [cropTop] = await pixels(path.join(run.reportDir, first.screenshot ?? ''), [[x - clipX, box.y - 2 - clipY]]);
    expect(isRed(cropTop ?? [0, 0, 0])).toBe(true);
  });

  it('etiket kontrol kimliğini gösterir; kutular kaldırılınca DOM eski haline döner', async () => {
    await work.goto(`${harness.server.url}/kontroller/yatay-tasma-var.html`);
    const before = await work.evaluate(() => document.documentElement.outerHTML);
    const box = { x: 0, y: 40, width: 200, height: 30 };
    await addOverlay(work, overlayBoxes([finding('yatay-tasma', box), finding('kirpik-metin', box), finding('kirik-gorsel', { ...box, y: 200 })]));
    expect(await work.locator(`[${OVERLAY_ATTRIBUTE}] .ui-denetci-kanit-etiket`).allTextContents()).toEqual([
      'yatay-tasma, kirpik-metin',
      'kirik-gorsel',
    ]);
    await removeOverlay(work);
    expect(await work.evaluate(() => document.documentElement.outerHTML)).toBe(before);
  });

  it('kanıttan sonra sayfa ve kontrol sonuçları değişmez', async () => {
    for (const fixture of ['yatay-tasma-var.html', 'kirpik-metin-var.html']) {
      await work.goto(`${harness.server.url}/kontroller/${fixture}`);
      const overflow = await collectOverflow(work);
      const clipped = await collectClippedText(work);
      const html = await work.evaluate(() => document.documentElement.outerHTML);
      const findings: Finding[] = [...overflow.items, ...clipped].map((item) => finding('deneme', item.box));
      const evidence = await captureEvidence(work, findings, { reportDir: tempDir, file: `sonra-${fixture}.png` });
      expect(evidence.error).toBeUndefined();
      expect(findings.some((f) => f.screenshot !== undefined)).toBe(true);
      expect(await work.locator(`[${OVERLAY_ATTRIBUTE}]`).count()).toBe(0);
      expect(await work.evaluate(() => document.documentElement.outerHTML)).toBe(html);
      expect(await collectOverflow(work)).toEqual(overflow);
      expect(await collectClippedText(work)).toEqual(clipped);
    }
  });

  it('kontroller kanıttan önce çalışır: kontrol sırasında sayfada kutu yok', async () => {
    let overlayDuringCheck = -1;
    const probe: Check = {
      id: 'yoklama',
      title: 'Yoklama',
      async run({ page }) {
        overlayDuringCheck = await page.locator(`[${OVERLAY_ATTRIBUTE}]`).count();
        return [finding('yoklama', { x: 10, y: 10, width: 50, height: 20 })];
      },
    };
    const run = await harness.run(probe, 'kontroller/yatay-tasma-yok.html');
    expect(run.error).toBeUndefined();
    expect(overlayDuringCheck).toBe(0);
    expect(run.findings[0]?.screenshot).toBe(cropFileName(run.screenshot, 0));
  });

  it(`birim başına en fazla ${MAX_CROPS_PER_UNIT} yakın görüntü; kutusuz bulguya görüntü yok`, async () => {
    await work.goto(`${harness.server.url}/kontroller/yatay-tasma-yok.html`);
    const findings = [
      finding('sessiz-hata'),
      ...Array.from({ length: MAX_CROPS_PER_UNIT + 3 }, (_, i) => finding('deneme', { x: 10 + i, y: 10, width: 20, height: 20 })),
    ];
    const evidence = await captureEvidence(work, findings, { reportDir: tempDir, file: 'sinir.png' });
    expect(evidence.error).toBeUndefined();
    expect(findings[0]?.screenshot).toBeUndefined();
    expect(findings.filter((f) => f.screenshot !== undefined)).toHaveLength(MAX_CROPS_PER_UNIT);
  });

  it('görüntü alınamazsa hata yazılır, bulgular korunur, kutular kaldırılır', async () => {
    await work.goto(`${harness.server.url}/kontroller/yatay-tasma-yok.html`);
    const notDir = path.join(tempDir, 'klasor-degil');
    writeFileSync(notDir, '');
    const findings = [finding('deneme', { x: 10, y: 10, width: 20, height: 20 })];
    const evidence = await captureEvidence(work, findings, { reportDir: notDir, file: 'x.png' });
    expect(evidence.screenshot).toBe('');
    expect(evidence.error).toContain('Ekran görüntüsü alınamadı');
    expect(findings).toEqual([finding('deneme', { x: 10, y: 10, width: 20, height: 20 })]);
    expect(await work.locator(`[${OVERLAY_ATTRIBUTE}]`).count()).toBe(0);
  });
});
