// Kontrol test yardımcısı: bir kontrolü fixture sayfasında, taramadaki gerçek yoldan (runUnit:
// açma, hazır bekleme, kaydırma, olay toplama) çalıştırır. Kurulu Google Chrome ister.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Browser } from 'playwright';
import { parseSettings, type Settings } from '../../src/config/settings.js';
import { launchInstalled } from '../../src/runner/browsers.js';
import { runUnit } from '../../src/runner/page.js';
import type { Check, Finding, PageEvents, RunUnit, Viewport } from '../../src/types.js';
import { startStaticServer, type StaticServer } from './staticServer.js';

/** Chrome kurulu mu? Değilse tarayıcı testleri `describe.skipIf` ile atlanır. */
export async function chromeAvailable(): Promise<boolean> {
  return launchInstalled('chrome', false).then(
    async (browser) => {
      await browser.close();
      return true;
    },
    () => false,
  );
}

export interface CheckRunOptions {
  /** Varsayılan 1280x720. */
  viewport?: Viewport;
  /** `ayarlar.yaml`'a `urunler` dışında eklenecek satırlar (ör. `yok_sayilacak_hatalar: [...]`). */
  settingsYaml?: string;
  /** urller.txt'deki `ready` seçicisi. */
  ready?: string;
  readyTimeoutMs?: number;
  checkTimeoutMs?: number;
}

export interface CheckRun {
  findings: Finding[];
  error?: string;
  /** Kontrollere verilen olaylar (kontrol hiç çalışmadıysa boş). */
  events: PageEvents;
  /** Kontrol çalıştı mı (sayfa açılamadıysa çalışmaz). */
  ran: boolean;
  /** Tam sayfa görüntünün `reportDir`'e göreli yolu (alınamadıysa ''). */
  screenshot: string;
  /** Görüntülerin yazıldığı geçici klasör (`close` ile silinir). */
  reportDir: string;
}

export interface CheckHarness {
  server: StaticServer;
  /** `fixture`: tests/fixtures/ altına göreli yol, ör. 'kontroller/deneme-var.html'. */
  run(check: Check, fixture: string, options?: CheckRunOptions): Promise<CheckRun>;
  close(): Promise<void>;
}

const DEFAULT_VIEWPORT: Viewport = { label: '1280x720', width: 1280, height: 720, scale: 1 };

export async function startCheckHarness(): Promise<CheckHarness> {
  const server = await startStaticServer();
  const browser: Browser = await launchInstalled('chrome', false);
  const reportDir = mkdtempSync(path.join(tmpdir(), 'ui-denetci-kontrol-'));
  let count = 0;

  const settingsFor = (extra = ''): Settings =>
    parseSettings(`urunler:\n  fixture:\n    canli: https://canli.example.com\n    test: ${server.url}\n${extra}`);

  return {
    server,
    async run(check, fixture, options = {}) {
      const url = `${server.url}/${fixture}`;
      const unit: RunUnit = {
        target: {
          product: 'fixture',
          env: 'test',
          url,
          entry: { raw: url, line: 1, screens: 'varsayilan', ...(options.ready === undefined ? {} : { ready: options.ready }) },
        },
        viewport: options.viewport ?? DEFAULT_VIEWPORT,
        browser: 'chrome',
      };
      let events: PageEvents = { consoleErrors: [], pageErrors: [], failedRequests: [], errorResponses: [] };
      let ran = false;
      const observed: Check = {
        id: check.id,
        title: check.title,
        run(ctx) {
          ran = true;
          events = ctx.events;
          return check.run(ctx);
        },
      };
      count++;
      const { result } = await runUnit(browser, unit, {
        reportDir,
        screenshotFile: `${String(count).padStart(3, '0')}.png`,
        preSteps: [],
        checks: [observed],
        settings: settingsFor(options.settingsYaml),
        readyTimeoutMs: options.readyTimeoutMs,
        checkTimeoutMs: options.checkTimeoutMs,
      });
      const run: CheckRun = { findings: result.findings, events, ran, screenshot: result.screenshot, reportDir };
      if (result.error !== undefined) run.error = result.error;
      return run;
    },
    async close() {
      await browser.close().catch(() => undefined);
      await server.close();
      rmSync(reportDir, { recursive: true, force: true });
    },
  };
}
