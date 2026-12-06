import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { SessionManager, type AuthOptions } from '../auth/login.js';
import type { Settings } from '../config/settings.js';
import { enabledChecks } from '../checks/index.js';
import type { Check, RunUnit, UnitResult } from '../types.js';
import { screenshotName } from '../util/platform.js';
import { launchInstalled, openBrowsers, type BrowserLauncher } from './browsers.js';
import { runUnit } from './page.js';
import { findPreSteps } from './plan.js';
import { runPool } from './pool.js';
import { dropRepeatedStageFindings } from './steps.js';

/** Rapor klasöründe görüntülerin alt klasörü. */
export const SCREENSHOT_DIR = 'ekranlar';

export interface RunOptions {
  settings: Settings;
  parallel: number;
  /** --gorunur: tarayıcı görünür açılır, paralellik 1. */
  headed: boolean;
  reportDir: string;
  launcher?: BrowserLauncher;
  readyTimeoutMs?: number;
  /** Çalışacak kontroller; verilmezse kayıtlı ve kapatılmamış olanlar (`enabledChecks`). */
  checks?: readonly Check[];
  checkTimeoutMs?: number;
  /** Giriş ve oturum (İP-05). Verilmezse giriş yapılmaz. */
  auth?: AuthOptions;
  /** Girişler bitip tarama başlamadan hemen önce çağrılır. */
  onScanStart?: () => void;
  /** Her birim bitince çağrılır (ilerleme yazdırmak için). */
  onUnitDone?: (result: UnitResult, done: number, total: number) => void;
}

export interface RunOutcome {
  results: UnitResult[];
  /** Kurulu olmadığı için atlanan birim sayısı. */
  skipped: number;
  warnings: string[];
  /** Tarama sırasında yenilenemeyen oturumlar; çalışma 3 koduyla biter. */
  loginFailures: string[];
}

/**
 * Birimleri kurulu tarayıcılarla paralel çalıştırır. Her tarayıcı bir kez açılır, her birim kendi
 * context'inde çalışır. Kurulu olmayan tarayıcının birimleri uyarıyla atlanır. `auth` verilirse
 * taramadan önce oturumlar hazırlanır (giriş başarısızsa `LoginError` fırlatılır).
 */
export async function runAll(units: RunUnit[], options: RunOptions): Promise<RunOutcome> {
  const needed = [...new Set(units.map((unit) => unit.browser))];
  const { browsers, warnings } = await openBrowsers(needed, options.headed, options.launcher ?? launchInstalled);

  const runnable = units.filter((unit) => browsers.has(unit.browser));
  const parallel = options.headed ? 1 : options.parallel;
  const checks = options.checks ?? enabledChecks(options.settings);
  let done = 0;
  const finish = (result: UnitResult): UnitResult => {
    done++;
    options.onUnitDone?.(result, done, runnable.length);
    return result;
  };

  try {
    let sessions: SessionManager | undefined;
    const [first] = browsers;
    if (options.auth !== undefined && first !== undefined) {
      sessions = new SessionManager(options.settings, options.auth, first[1], first[0]);
      await sessions.prepare(runnable);
    }
    mkdirSync(path.join(options.reportDir, SCREENSHOT_DIR), { recursive: true });
    options.onScanStart?.();

    const results = await runPool(
      runnable,
      parallel,
      async (unit, index) => {
        const browser = browsers.get(unit.browser);
        if (browser === undefined) throw new Error(`${unit.browser} açık değil`);
        const run = (): ReturnType<typeof runUnit> =>
          runUnit(browser, unit, {
            reportDir: options.reportDir,
            screenshotFile: `${SCREENSHOT_DIR}/${screenshotName(index, unit)}`,
            preSteps: findPreSteps(unit.target, options.settings),
            checks,
            settings: options.settings,
            readyTimeoutMs: options.readyTimeoutMs,
            checkTimeoutMs: options.checkTimeoutMs,
            storageState: sessions?.storageFor(unit.target),
            loginSelector: sessions?.loginSelector(unit.target),
          });
        const attempt = await run();
        // Giriş akışı 5: oturum çalışmada bir kez yenilenir, birim bir kez yeniden çalışır.
        if (!attempt.loginRedirect || sessions === undefined) return finish(attempt.result);
        if (await sessions.refresh(unit.target)) return finish((await run()).result);
        attempt.result.error = 'Oturum süresi doldu ve yenilenemedi; giriş hatası aşağıda yazıyor.';
        return finish(attempt.result);
      },
      (error, unit) =>
        finish({
          unit,
          findings: [],
          screenshot: '',
          durationMs: 0,
          error: `Beklenmeyen hata: ${error instanceof Error ? error.message : String(error)}`,
        }),
    );
    return {
      // Adımlı ekranlarda önceki ekranda olan bulgu tekrar raporlanmaz (İP-22).
      results: dropRepeatedStageFindings(results),
      skipped: units.length - runnable.length,
      warnings,
      loginFailures: sessions?.failures ?? [],
    };
  } finally {
    await Promise.all([...browsers.values()].map((browser) => browser.close().catch(() => undefined)));
  }
}
