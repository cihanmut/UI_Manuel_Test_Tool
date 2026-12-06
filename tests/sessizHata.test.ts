import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_TEXT_LENGTH, foldCase, sessizHata, silentErrorFindings, truncate, urlKey } from '../src/checks/sessiz-hata.js';
import type { Finding, PageEvents } from '../src/types.js';
import { chromeAvailable, startCheckHarness, type CheckHarness } from './helpers/checkHarness.js';

function events(partial: Partial<PageEvents>): PageEvents {
  return { consoleErrors: [], pageErrors: [], failedRequests: [], errorResponses: [], ...partial };
}

const SAMPLE = events({
  consoleErrors: [
    { text: 'Konsol hatası', location: 'https://t.example.com/app.js:10' },
    { text: 'Failed to load resource: the server responded with a status of 404 (Not Found)', location: 'https://t.example.com/yok.png' },
    { text: 'Konsol hatası', location: 'https://t.example.com/app.js:10' },
  ],
  pageErrors: [{ message: 'x is not defined' }],
  failedRequests: [
    { url: 'https://t.example.com/api/kapali', method: 'GET', error: 'net::ERR_CONNECTION_REFUSED' },
    { url: 'https://t.example.com/api/iptal', method: 'GET', error: 'net::ERR_ABORTED' },
  ],
  errorResponses: [
    { url: 'https://t.example.com/api/veri?_=1', method: 'POST', status: 500 },
    { url: 'https://t.example.com/api/veri?_=2#a', method: 'POST', status: 500 },
    { url: 'https://t.example.com/yok.png', method: 'GET', status: 404 },
  ],
});

describe('silentErrorFindings', () => {
  it('her tür için Türkçe tek cümle, kritik, anahtarlı bulgu üretir; sıra konsol, js, istek, yanıt', () => {
    const findings = silentErrorFindings(SAMPLE, []);
    expect(findings).toEqual<Finding[]>([
      {
        checkId: 'sessiz-hata',
        severity: 'kritik',
        message: 'Konsolda hata var: Konsol hatası.',
        details: { tur: 'konsol', anahtar: 'konsol Konsol hatası', tekrar: 2, konum: 'https://t.example.com/app.js:10' },
      },
      {
        checkId: 'sessiz-hata',
        severity: 'kritik',
        message: 'Yakalanmamış JavaScript hatası: x is not defined.',
        details: { tur: 'js', anahtar: 'js x is not defined', tekrar: 1 },
      },
      {
        checkId: 'sessiz-hata',
        severity: 'kritik',
        message: 'İstek tamamlanamadı (net::ERR_CONNECTION_REFUSED): GET https://t.example.com/api/kapali.',
        details: {
          tur: 'istek',
          anahtar: 'istek GET https://t.example.com/api/kapali net::ERR_CONNECTION_REFUSED',
          tekrar: 1,
          url: 'https://t.example.com/api/kapali',
        },
      },
      {
        checkId: 'sessiz-hata',
        severity: 'kritik',
        message: 'Sunucu 500 yanıtı döndü: POST https://t.example.com/api/veri?_=1.',
        details: { tur: 'yanit', anahtar: 'yanit 500 POST https://t.example.com/api/veri', tekrar: 2, url: 'https://t.example.com/api/veri?_=1', durum: 500 },
      },
      {
        checkId: 'sessiz-hata',
        severity: 'kritik',
        message: 'Sunucu 404 yanıtı döndü: GET https://t.example.com/yok.png.',
        details: { tur: 'yanit', anahtar: 'yanit 404 GET https://t.example.com/yok.png', tekrar: 1, url: 'https://t.example.com/yok.png', durum: 404 },
      },
    ]);
    for (const finding of findings) expect(finding.message).toMatch(/^[A-ZÇĞİÖŞÜ][^\n]*\.$/);
  });

  it("'Failed to load resource' konsol satırı ve ERR_ABORTED isteği raporlanmaz", () => {
    const findings = silentErrorFindings(SAMPLE, []);
    expect(findings.some((f) => f.message.includes('Failed to load resource'))).toBe(false);
    expect(findings.some((f) => String(f.details?.url).includes('iptal'))).toBe(false);
  });

  it('yok_sayilacak_hatalar: büyük-küçük harf duyarsız; URL, mesaj ve konumda aranır', () => {
    expect(silentErrorFindings(SAMPLE, ['APP.JS']).map((f) => f.details?.tur)).toEqual(['js', 'istek', 'yanit', 'yanit']);
    expect(silentErrorFindings(SAMPLE, ['not defined']).map((f) => f.details?.tur)).toEqual(['konsol', 'istek', 'yanit', 'yanit']);
    expect(silentErrorFindings(SAMPLE, ['connection_refused']).map((f) => f.details?.tur)).toEqual(['konsol', 'js', 'yanit', 'yanit']);
    expect(silentErrorFindings(SAMPLE, ['/api/']).map((f) => f.details?.tur)).toEqual(['konsol', 'js', 'yanit']);
    expect(silentErrorFindings(SAMPLE, ['yok.png', '']).map((f) => f.details?.anahtar)).not.toContain('yanit 404 GET https://t.example.com/yok.png');
  });

  it('Türkçe ı/İ büyük-küçük harf farkında eşleşir', () => {
    expect(foldCase('KONSOL HATASI')).toBe(foldCase('konsol hatası'));
    expect(foldCase('İSTEK')).toBe('istek');
    const turkish = events({ consoleErrors: [{ text: 'Sunucu hatası oluştu' }] });
    expect(silentErrorFindings(turkish, ['HATASI'])).toEqual([]);
    expect(silentErrorFindings(turkish, ['SUNUCU HATASI OLUŞTU'])).toEqual([]);
  });

  it("varsayılan 'favicon.ico' girdisi favicon 404'ünü eler", () => {
    const favicon = events({ errorResponses: [{ url: 'https://t.example.com/favicon.ico', method: 'GET', status: 404 }] });
    expect(silentErrorFindings(favicon, ['favicon.ico'])).toEqual([]);
    expect(silentErrorFindings(favicon, [])).toHaveLength(1);
  });

  it('uzun ve çok satırlı metni tek satıra indirip 200 karakterde keser', () => {
    const long = `Hata\n    at f (a.js:1)\n${'x'.repeat(400)}`;
    const [finding] = silentErrorFindings(events({ pageErrors: [{ message: long }] }), []);
    const shown = truncate(long);
    expect(shown).toHaveLength(MAX_TEXT_LENGTH);
    expect(shown.endsWith('…')).toBe(true);
    expect(shown).not.toContain('\n');
    expect(finding?.message).toBe(`Yakalanmamış JavaScript hatası: ${shown}.`);
  });

  it('urlKey sorguyu ve # işaretini atar', () => {
    expect(urlKey('https://a.example.com/x/y?z=1#k')).toBe('https://a.example.com/x/y');
    expect(urlKey('bozuk?adres#x')).toBe('bozuk');
  });
});

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn("Google Chrome bulunamadı; 'sessiz-hata' tarayıcı testleri atlandı.");

describe.skipIf(!chromeInstalled)("'sessiz-hata' fixture'larda (gerçek Chrome)", () => {
  let harness: CheckHarness;

  beforeAll(async () => {
    harness = await startCheckHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it("pozitif: JS hatası, 404, konsol hatası ve kapalı port raporlanır; tekrarlar tek bulgu", async () => {
    const run = await harness.run(sessizHata, 'kontroller/sessiz-hata-var.html');
    expect(run.error).toBeUndefined();
    const base = harness.server.url;
    const keys = run.findings.map((f) => f.details?.anahtar);
    expect(keys).toEqual([
      'konsol sessiz konsol hatası',
      'js sessiz yakalanmamış hata',
      // Hata metni Chrome'a göre değişebilir (ör. ERR_UNSAFE_PORT, ERR_CONNECTION_REFUSED)
      expect.stringMatching(/^istek GET http:\/\/127\.0\.0\.1:9\/kapali net::ERR_[A-Z_]+$/),
      `yanit 404 GET ${base}/kontroller/yok.png`,
      `yanit 404 GET ${base}/kontroller/yok.json`,
    ]);
    const byKey = new Map(run.findings.map((f) => [f.details?.anahtar, f]));
    expect(byKey.get('konsol sessiz konsol hatası')?.details?.tekrar).toBe(2);
    expect(byKey.get(`yanit 404 GET ${base}/kontroller/yok.json`)?.details?.tekrar).toBe(2);
    expect(byKey.get('js sessiz yakalanmamış hata')?.message).toBe('Yakalanmamış JavaScript hatası: sessiz yakalanmamış hata.');
    for (const finding of run.findings) {
      expect(finding.checkId).toBe('sessiz-hata');
      expect(finding.severity).toBe('kritik');
      expect(finding.message).not.toContain('Failed to load resource');
    }
  });

  it('pozitif sayfa: yok_sayilacak_hatalar ile eşleşenler raporlanmaz (büyük-küçük harf duyarsız)', async () => {
    const run = await harness.run(sessizHata, 'kontroller/sessiz-hata-var.html', {
      settingsYaml: 'yok_sayilacak_hatalar: [YOK.PNG, yok.json, "127.0.0.1:9", Yakalanmamış, KONSOL HATASI]\n',
    });
    expect(run.error).toBeUndefined();
    expect(run.findings).toEqual([]);
    // Olaylar gerçekten oluştu; sadece elendi
    expect(run.events.pageErrors.length).toBeGreaterThan(0);
    expect(run.events.errorResponses.length).toBeGreaterThan(0);
  });

  it('negatif: log/uyarı, yakalanan hata, iptal edilen istek ve favicon 404 bulgu üretmez', async () => {
    const run = await harness.run(sessizHata, 'kontroller/sessiz-hata-yok.html');
    expect(run.error).toBeUndefined();
    expect(run.ran).toBe(true);
    expect(run.findings).toEqual([]);
    // İstisnalar gerçekten sınandı: favicon 404'ü (Playwright favicon için 'response' olayı vermez,
    // Chrome sadece "Failed to load resource" konsol satırı yazar) ve iptal edilen istek olaylarda var
    expect(run.events.consoleErrors.some((e) => e.location?.includes('/favicon.ico') === true)).toBe(true);
    expect(run.events.failedRequests.some((r) => r.error.includes('ERR_ABORTED'))).toBe(true);
  });
});
