// Kontrol altyapısının tarayıcı testleri: kurulu Google Chrome ile çalışır, yoksa atlanır.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sessizHata } from '../src/checks/sessiz-hata.js';
import { resolveTargets } from '../src/config/environment.js';
import { parseSettings, type Settings } from '../src/config/settings.js';
import { parseUrlList } from '../src/config/urlList.js';
import { buildPlan } from '../src/runner/plan.js';
import { runAll } from '../src/runner/run.js';
import type { Check, Finding, RunUnit } from '../src/types.js';
import { chromeAvailable, startCheckHarness, type CheckHarness } from './helpers/checkHarness.js';

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn('Google Chrome bulunamadı; kontrol altyapısının tarayıcı testleri atlandı.');

describe.skipIf(!chromeInstalled)('kontrol altyapısı (gerçek Chrome)', () => {
  let harness: CheckHarness;
  const reportDirs: string[] = [];

  beforeAll(async () => {
    harness = await startCheckHarness();
  });

  afterAll(async () => {
    await harness.close();
    for (const dir of reportDirs) rmSync(dir, { recursive: true, force: true });
  });

  function setup(urls: string, extra = ''): { settings: Settings; units: RunUnit[] } {
    const settings = parseSettings(`urunler:
  fixture:
    canli: https://canli.example.com
    test: ${harness.server.url}
ekranlar: [1280x720]
tarayicilar: [chrome]
edge_ekranlari: []
${extra}`);
    const { targets } = resolveTargets(parseUrlList(urls), settings, 'test');
    return { settings, units: buildPlan(targets, settings, { fast: false }) };
  }

  function reportDir(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'ui-denetci-rapor-'));
    reportDirs.push(dir);
    return dir;
  }

  it('PageEvents: console hatası, yakalanmamış hata, başarısız istek ve 404 toplanır', async () => {
    const run = await harness.run(
      { id: 'olay-okuyucu', title: 'Olay okuyucu', run: () => Promise.resolve([]) },
      'kontroller/olaylar.html',
    );
    expect(run.error).toBeUndefined();
    const { consoleErrors, pageErrors, failedRequests, errorResponses } = run.events;
    expect(consoleErrors.map((e) => e.text)).toContain('deneme konsol hatası');
    expect(consoleErrors.map((e) => e.text)).not.toContain('bu bir hata değil');
    expect(consoleErrors.find((e) => e.text === 'deneme konsol hatası')?.location).toContain('/kontroller/olaylar.html:');
    expect(pageErrors.map((e) => e.message)).toContain('deneme yakalanmamış hata');
    expect(failedRequests.some((r) => r.url === 'http://127.0.0.1:9/kapali' && r.method === 'GET' && r.error !== '')).toBe(true);
    expect(errorResponses).toContainEqual({ url: `${harness.server.url}/kontroller/yok.png`, method: 'GET', status: 404 });
  });

  it('sayfa açılamadıysa kontroller çalışmaz', async () => {
    const counter: Check = { id: 'sayac', title: 'Sayaç', run: () => Promise.resolve([]) };
    const run = await harness.run(counter, 'runner/hic-hazir-olmaz.html', { ready: '#hic-yok', readyTimeoutMs: 1000 });
    expect(run.ran).toBe(false);
    expect(run.findings).toEqual([]);
    expect(run.error).toContain("'#hic-yok' seçicisi");
  });

  it("varsayılan kayıtla 'sessiz-hata' çalışır; hata fırlatan kontrol birimi çökertmez", async () => {
    const { settings, units } = setup('https://canli.example.com/kontroller/sessiz-hata-var.html\nhttps://canli.example.com/kontroller/sessiz-hata-yok.html\n');

    // Varsayılan: kayıtlı kontroller (CHECKS); kontrol kayıt dışında hiçbir yere dokunmadan çalışır.
    const plain = await runAll(units, { settings, parallel: 2, headed: false, reportDir: reportDir() });
    // Fixture'lardaki 404 görseller (yok.png, favicon.ico) kirik-gorsel'e de takılır; burada sessiz-hata sayılır
    const silent = (findings: readonly Finding[]): number => findings.filter((f) => f.checkId === 'sessiz-hata').length;
    const counts = plain.results.map((r) => silent(r.findings));
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[1]).toBe(0);
    expect([...new Set(plain.results[0]?.findings.map((f) => f.checkId))]).toEqual(['sessiz-hata', 'kirik-gorsel']);
    expect(plain.results.every((r) => r.error === undefined)).toBe(true);

    const exploding: Check = { id: 'patlayan', title: 'Patlayan', run: () => Promise.reject(new Error('kontrol içinde hata')) };
    const dir = reportDir();
    const outcome = await runAll(units, { settings, parallel: 2, headed: false, reportDir: dir, checks: [exploding, sessizHata] });
    expect(outcome.results).toHaveLength(2);
    for (const result of outcome.results) {
      expect(result.error).toBe("'patlayan' kontrolü çalışamadı: kontrol içinde hata");
      expect(result.screenshot).not.toBe('');
      expect(existsSync(path.join(dir, result.screenshot))).toBe(true);
    }
    // Hata fırlatandan sonraki kontrol yine çalıştı
    expect(outcome.results.map((r) => r.findings.length)).toEqual(counts);
  }, 60_000);

  it("kapali_kontroller'deki kontrol çalışmaz", async () => {
    const { settings, units } = setup('https://canli.example.com/kontroller/sessiz-hata-var.html\n', 'kapali_kontroller: [sessiz-hata, kirik-gorsel]\n');
    const outcome = await runAll(units, { settings, parallel: 1, headed: false, reportDir: reportDir() });
    expect(outcome.results[0]?.error).toBeUndefined();
    expect(outcome.results[0]?.findings).toEqual([]);
  }, 60_000);
});
