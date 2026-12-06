import type { Browser, Locator, Page } from 'playwright';
import { collectPageEvents } from '../checks/events.js';
import { runChecks } from '../checks/index.js';
import type { PreStep, Settings } from '../config/settings.js';
import { captureEvidence } from '../evidence/screenshot.js';
import type { Check, Finding, PageStep, RunUnit, UnitResult } from '../types.js';
import { forbiddenWordOnElement, stepLocator } from './steps.js';

/** Sayfanın açılması ve `ready` seçicisinin gelmesi için süre (İP-04 kabul kriteri). */
export const READY_TIMEOUT_MS = 30_000;
/** `ready` yokken ağ trafiğinin durmasını en fazla bu kadar bekle; aşılırsa hata sayılmaz. */
export const NETWORK_IDLE_TIMEOUT_MS = 10_000;
/** Ön adımdaki öğenin bulunup tıklanması için süre. */
export const STEP_TIMEOUT_MS = 10_000;
/** Kaydırmada en fazla adım; sonsuz yüklenen sayfalarda takılmamak için. */
export const MAX_SCROLL_STEPS = 50;
/** Her kaydırma adımından sonra bekleme. */
const SCROLL_PAUSE_MS = 150;
/** Sona gelindiğinde yeni içerik için ağın durulmasını en fazla bu kadar bekle. */
const BOTTOM_SETTLE_MS = 2_000;
/** Sona gelindiğinde ek bekleme. */
const BOTTOM_SETTLE_PAUSE_MS = 300;
/** `bekle` yazılmamış adımdan sonra popup açılış animasyonu için ek bekleme (İP-22). */
export const STEP_SETTLE_MS = 400;

/**
 * `ready` seçicisi olmayan satırlarda bu göstergelerin kaybolması beklenir.
 * Liste bilerek sabittir ve testle korunur (docs/SPEC.md > İP-04 > Plan kararları).
 */
export const LOADING_SELECTORS = [
  '[aria-busy="true"]',
  '.loading',
  '.spinner',
  '.loader',
  '[class*="loading-overlay"]',
  '[class*="spinner"]',
  '[class*="loader"]',
  '.ant-spin-spinning',
  '.MuiCircularProgress-root',
  '.p-progress-spinner',
] as const;

export interface UnitOptions {
  /** Görüntünün yazılacağı rapor klasörü; `screenshotFile` buna göreli yazılır. */
  reportDir: string;
  /** Rapor klasörüne göreli görüntü yolu, ör. `ekranlar/001-....png`. */
  screenshotFile: string;
  preSteps: PreStep[];
  /** Sayfa hazır olup kaydırıldıktan sonra çalışacak kontroller (İP-06). */
  checks: readonly Check[];
  settings: Settings;
  readyTimeoutMs?: number;
  /** Kontrol başına süre sınırı; testlerde kısaltılır. */
  checkTimeoutMs?: number;
  /** Kayıtlı oturum dosyası (İP-05). */
  storageState?: string;
  /** Giriş sayfasını tanıyan seçici (şifre alanı); görünürse birim giriş sayfasına dönmüş sayılır. */
  loginSelector?: string;
}

/** Birimin sonucu ve giriş sayfasına dönüp dönmediği (oturum yenilemesi için). */
export interface UnitRun {
  result: UnitResult;
  loginRedirect: boolean;
}

class UnitError extends Error {}

/** Sayfa giriş sayfasına döndü. */
class LoginRedirect extends UnitError {}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split('\n')[0] ?? message;
}

/** `ready` yoksa ağın durulmasını ve yükleniyor göstergelerinin kaybolmasını bekler. */
async function waitUntilReady(page: Page, unit: RunUnit, timeout: number, loginSelector?: string): Promise<void> {
  const ready = unit.target.entry.ready;
  if (ready !== undefined) {
    try {
      // Giriş sayfasına yönlenen sayfada 'ready' hiç gelmez; ikisi birlikte beklenir.
      const readyLocator = page.locator(ready);
      const awaited = loginSelector === undefined ? readyLocator : readyLocator.or(page.locator(loginSelector));
      await awaited.first().waitFor({ state: 'visible', timeout });
    } catch {
      throw new UnitError(
        `'${ready}' seçicisi ${Math.round(timeout / 1000)} saniyede görünmedi (urller.txt, satır ${unit.target.entry.line}). Seçicinin doğru olduğunu ve sayfanın açıldığını kontrol edin.`,
      );
    }
    return;
  }

  if (!(await waitForQuiet(page, timeout))) {
    throw new UnitError(
      `Sayfadaki yükleniyor göstergesi ${Math.round(timeout / 1000)} saniyede kaybolmadı (urller.txt, satır ${unit.target.entry.line}). Sayfanın açıldığını kontrol edin ya da satıra '| ready: <seçici>' ekleyin.`,
    );
  }
}

/** Ağın durulmasını (en fazla `NETWORK_IDLE_TIMEOUT_MS`) ve yükleniyor göstergelerinin kaybolmasını bekler. */
async function waitForQuiet(page: Page, timeout: number): Promise<boolean> {
  await page.waitForLoadState('networkidle', { timeout: NETWORK_IDLE_TIMEOUT_MS }).catch(() => undefined);
  try {
    await page.waitForFunction(
      (selectors: readonly string[]) =>
        !selectors.some((selector) =>
          Array.from(document.querySelectorAll(selector)).some((element) =>
            element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
          ),
        ),
      LOADING_SELECTORS,
      { timeout, polling: 250 },
    );
    return true;
  } catch {
    return false;
  }
}

async function checkLoginRedirect(page: Page, unit: RunUnit, loginSelector: string | undefined): Promise<void> {
  if (loginSelector === undefined) return;
  if (await page.locator(loginSelector).first().isVisible().catch(() => false)) {
    throw new LoginRedirect(
      `Sayfa giriş sayfasına yönlendirdi (urller.txt, satır ${unit.target.entry.line}); oturum yenilendi ama sayfa yine giriş istiyor. Kullanıcının bu sayfayı görme yetkisini kontrol edin ya da --oturumu-sifirla ile yeniden deneyin.`,
    );
  }
}

/** Yasak kelime nedeniyle tıklanmayan adım. */
class ForbiddenClick extends UnitError {}

/** Tıklamadan önce öğenin yazısını denetler (Değişmez kural 1), sonra tıklar. */
async function safeClick(locator: Locator, refusal: (word: string) => string): Promise<void> {
  await locator.waitFor({ state: 'visible', timeout: STEP_TIMEOUT_MS });
  const word = await forbiddenWordOnElement(locator);
  if (word !== undefined) throw new ForbiddenClick(refusal(word));
  await locator.click({ timeout: STEP_TIMEOUT_MS });
}

function refusalText(what: string, word: string, fix: string): string {
  return `${what} tıklanmadı: öğenin yazısında yasak bir kelime var ('${word}'). Araç salt okunur çalışır; kaydetme, onaylama, silme, gönderme ya da iptal öğesine tıklamaz. ${fix}`;
}

async function applyPreStep(page: Page, step: PreStep): Promise<void> {
  const locator = page.locator(step.target).first();
  const what = step.action === 'click' ? `'tikla: ${step.target}'` : `'sec: ${step.target} = ${step.value}'`;
  try {
    if (step.action === 'click') {
      await safeClick(locator, (word) =>
        refusalText(`ön adım ${what}`, word, "ayarlar.yaml'daki 'sayfalar' bölümünde seçiciyi başka bir öğeye yönlendirin."),
      );
    } else {
      await locator.selectOption(step.value, { timeout: STEP_TIMEOUT_MS });
    }
  } catch (error) {
    if (error instanceof ForbiddenClick) throw error;
    throw new UnitError(
      `ön adım ${what} uygulanamadı. ayarlar.yaml'daki 'sayfalar' bölümünde seçiciyi kontrol edin. (${errorText(error)})`,
    );
  }
}

/** urller.txt'deki `adim`ı uygular (İP-22): denetler, tıklar, `bekle`yi ya da sayfanın durulmasını bekler. */
async function applyPageStep(page: Page, unit: RunUnit, step: PageStep, number: number, timeout: number): Promise<void> {
  const where = `urller.txt, satır ${unit.target.entry.line}: ${number}. adım '${step.text}'`;
  try {
    await safeClick(stepLocator(page, step), (word) => refusalText(where, word, 'Adımı başka bir öğeye yönlendirin.'));
  } catch (error) {
    if (error instanceof ForbiddenClick) throw error;
    throw new UnitError(
      `${where} ${Math.round(STEP_TIMEOUT_MS / 1000)} saniyede bulunamadı ya da tıklanamadı. Adımın yazısını ya da seçicisini kontrol edin. (${errorText(error)})`,
    );
  }
  if (step.wait !== undefined) {
    try {
      await page.locator(step.wait).first().waitFor({ state: 'visible', timeout });
    } catch {
      throw new UnitError(
        `${where} sonrasında '${step.wait}' seçicisi ${Math.round(timeout / 1000)} saniyede görünmedi. 'bekle' seçicisini kontrol edin.`,
      );
    }
    return;
  }
  if (!(await waitForQuiet(page, timeout))) {
    throw new UnitError(
      `${where} sonrasında yükleniyor göstergesi ${Math.round(timeout / 1000)} saniyede kaybolmadı. Adımdan sonra '| bekle: <seçici>' ekleyin.`,
    );
  }
  await page.waitForTimeout(STEP_SETTLE_MS);
}

/** Sayfayı ekran yüksekliği adımlarıyla sona kadar kaydırır (lazy içerik yüklensin), sonra başa döner. */
export async function scrollToEnd(page: Page, step: number): Promise<void> {
  const height = (): Promise<number> => page.evaluate(() => document.documentElement.scrollHeight);
  for (let i = 0; i < MAX_SCROLL_STEPS; i++) {
    const atBottom = await page.evaluate((dy: number) => {
      window.scrollBy(0, dy);
      return Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight;
    }, step);
    await page.waitForTimeout(SCROLL_PAUSE_MS);
    if (!atBottom) continue;

    // Sondayız: kaydırmayla tetiklenen içerik (lazy yükleme, sonsuz liste) gelsin diye
    // bir çizim karesi, kısa bir ağ durulması ve ek süre beklenir; yükseklik değişmediyse biter.
    const before = await height();
    await page
      .evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
      .catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: BOTTOM_SETTLE_MS }).catch(() => undefined);
    await page.waitForTimeout(BOTTOM_SETTLE_PAUSE_MS);
    if ((await height()) === before) break;
  }
  await page.evaluate(() => window.scrollTo(0, 0));
}

/**
 * Tek birimi çalıştırır: kendi context'inde açar, hazır bekler, ön adımları ve (adımlı ekranda) ilk
 * `stage.index` sayfa adımını uygular, kaydırır,
 * kontrolleri çalıştırır ve kanıt görüntülerini alır (`captureEvidence`). Hata fırlatmaz; sorun `UnitResult.error`'a
 * yazılır. Sayfa açılamadıysa kontroller çalışmaz (yarım sayfada yanlış alarm olmasın); hata olsa
 * da sayfa açıksa görüntü alınmaya çalışılır. Sayfa giriş sayfasına dönerse `loginRedirect` true olur.
 */
export async function runUnit(browser: Browser, unit: RunUnit, options: UnitOptions): Promise<UnitRun> {
  const started = Date.now();
  const timeout = options.readyTimeoutMs ?? READY_TIMEOUT_MS;
  const { loginSelector } = options;
  const context = await browser.newContext({
    viewport: { width: unit.viewport.width, height: unit.viewport.height },
    deviceScaleFactor: unit.viewport.scale,
    ...(options.storageState === undefined ? {} : { storageState: options.storageState }),
  });
  let error: string | undefined;
  const findings: Finding[] = [];
  let loginRedirect = false;
  let screenshot = '';

  try {
    const page = await context.newPage();
    const events = collectPageEvents(page);
    try {
      try {
        await page.goto(unit.target.url, { waitUntil: 'load', timeout });
      } catch (cause) {
        throw new UnitError(
          `Sayfa ${Math.round(timeout / 1000)} saniyede açılamadı (urller.txt, satır ${unit.target.entry.line}). Adresin ve ağ bağlantısının çalıştığını kontrol edin. (${errorText(cause)})`,
        );
      }
      await waitUntilReady(page, unit, timeout, loginSelector);
      await checkLoginRedirect(page, unit, loginSelector);
      for (const step of options.preSteps) {
        await applyPreStep(page, step);
        await waitUntilReady(page, unit, timeout);
      }
      const steps = unit.target.entry.steps ?? [];
      for (let index = 0; index < (unit.stage?.index ?? 0); index++) {
        const step = steps[index];
        if (step !== undefined) await applyPageStep(page, unit, step, index + 1, timeout);
      }
      await scrollToEnd(page, unit.viewport.height);
    } catch (cause) {
      loginRedirect = cause instanceof LoginRedirect;
      error = cause instanceof UnitError ? cause.message : `Beklenmeyen hata: ${errorText(cause)}`;
    }

    if (error === undefined && options.checks.length > 0) {
      const outcome = await runChecks(
        options.checks,
        { page, unit, settings: options.settings, events },
        options.checkTimeoutMs,
      );
      findings.push(...outcome.findings);
      if (outcome.errors.length > 0) error = outcome.errors.join('; ');
    }

    // Kanıt: kontrollerden sonra; kutulu bulgular işaretlenir, sayfa açılamadıysa düz görüntü (İP-11)
    const evidence = await captureEvidence(page, findings, { reportDir: options.reportDir, file: options.screenshotFile });
    screenshot = evidence.screenshot;
    if (evidence.error !== undefined) error = error === undefined ? evidence.error : `${error}; ${evidence.error}`;
  } finally {
    await context.close().catch(() => undefined);
  }

  const result: UnitResult = { unit, findings, screenshot, durationMs: Date.now() - started };
  if (error !== undefined) result.error = error;
  return { result, loginRedirect };
}
