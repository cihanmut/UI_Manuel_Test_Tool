import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { horizontalOverflowFindings, yatayTasma, type OverflowScan } from '../src/checks/yatay-tasma.js';
import { chromeAvailable, startCheckHarness, type CheckHarness } from './helpers/checkHarness.js';

const MESSAGE = /^[A-ZÇĞİÖŞÜ][^\n]*\.$/;

const scan = (scrolls: boolean): OverflowScan => ({
  viewportWidth: 1280,
  pageWidth: 1520,
  scrolls,
  items: [{ selector: '#genis', box: { x: 0, y: 40, width: 1520, height: 30 }, overflow: 240 }],
});

describe('horizontalOverflowFindings', () => {
  it('kayan sayfada mesaj ve details', () => {
    expect(horizontalOverflowFindings(scan(true))).toEqual([
      {
        checkId: 'yatay-tasma',
        severity: 'orta',
        message: 'Öğe sayfanın sağ kenarını 240 px aşıyor, sayfa yatay kayıyor.',
        selector: '#genis',
        box: { x: 0, y: 40, width: 1520, height: 30 },
        details: { tasma: 240, ekranGenisligi: 1280, sayfaGenisligi: 1520, kayiyor: 'evet' },
      },
    ]);
  });

  it('kaymayan sayfada (overflow-x: hidden) içeriğin kesildiği söylenir', () => {
    const [finding] = horizontalOverflowFindings(scan(false));
    expect(finding?.message).toBe('Öğe sayfanın sağ kenarını 240 px aşıyor, taşan kısım kesilip görünmüyor.');
    expect(finding?.details?.kayiyor).toBe('hayir');
    expect(finding?.message).toMatch(MESSAGE);
  });

  it('taşan öğe yoksa bulgu yok', () => {
    expect(horizontalOverflowFindings({ ...scan(false), items: [] })).toEqual([]);
  });
});

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn("Google Chrome bulunamadı; 'yatay-tasma' tarayıcı testleri atlandı.");

describe.skipIf(!chromeInstalled)("'yatay-tasma' fixture'larda (gerçek Chrome)", () => {
  let harness: CheckHarness;

  beforeAll(async () => {
    harness = await startCheckHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('pozitif: iç içe taşan öğelerden sadece en dıştaki tek bulgu', async () => {
    const run = await harness.run(yatayTasma, 'kontroller/yatay-tasma-var.html');
    expect(run.error).toBeUndefined();
    expect(run.findings).toHaveLength(1);
    const [finding] = run.findings;
    expect(finding).toMatchObject({ checkId: 'yatay-tasma', severity: 'orta', selector: '#genis' });
    expect(finding?.box).toMatchObject({ x: 0, width: 1600 });
    expect(finding?.details).toMatchObject({ tasma: 1600 - Number(finding?.details?.ekranGenisligi), kayiyor: 'evet' });
    expect(finding?.message).toMatch(MESSAGE);
  });

  it('pozitif: mobil ekranda (390x844) da tek bulgu', async () => {
    const run = await harness.run(yatayTasma, 'kontroller/yatay-tasma-var.html', {
      viewport: { label: '390x844', width: 390, height: 844, scale: 1 },
    });
    expect(run.findings.map((f) => [f.selector, f.details?.ekranGenisligi])).toEqual([['#genis', 390]]);
  });

  it('pozitif: body overflow-x: hidden olsa da kesilen öğe raporlanır', async () => {
    const run = await harness.run(yatayTasma, 'kontroller/yatay-tasma-gizli.html');
    expect(run.findings.map((f) => [f.selector, f.details?.kayiyor])).toEqual([['#kesilen', 'hayir']]);
  });

  it('negatif: kendi içinde kaydırılan tablo, scroll kap ve görünmeyenler bulgu üretmez', async () => {
    const run = await harness.run(yatayTasma, 'kontroller/yatay-tasma-yok.html');
    expect(run.error).toBeUndefined();
    expect(run.ran).toBe(true);
    expect(run.findings).toEqual([]);
  });
});
