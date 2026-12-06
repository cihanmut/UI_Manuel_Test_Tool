import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, Locator, Page } from 'playwright';
import type { LoginSettings, Settings } from '../config/settings.js';
import type { BrowserLauncher } from '../runner/browsers.js';
import type { BrowserName, EnvName, RunUnit, Target } from '../types.js';
import { credentialKeys, readCredentials, type Credentials } from './credentials.js';

/** Oturum dosyalarının klasörü (git'e girmez). */
export const SESSION_DIR = '.oturum';
/** Şifre alanı ayarda yoksa giriş sayfası bununla tanınır. */
export const DEFAULT_PASSWORD_SELECTOR = 'input[type=password]';
/** Giriş sonucunun (başarı işareti ya da giriş sayfasından çıkış) beklendiği süre. */
export const LOGIN_TIMEOUT_MS = 30_000;
/** Elle girişte (CAPTCHA, SMS) kullanıcının beklendiği süre. */
export const MANUAL_LOGIN_TIMEOUT_MS = 5 * 60_000;
const PAGE_TIMEOUT_MS = 30_000;
const NETWORK_IDLE_TIMEOUT_MS = 10_000;
/** Başarı işareti yokken sayfanın giriş formuna yönlenmesi için tanınan süre. */
const LOGIN_FORM_GRACE_MS = 3_000;
const POLL_MS = 250;

/**
 * Bunlardan biri görünürse giriş otomatik yapılamaz (CAPTCHA ya da SMS/tek kullanımlık kod);
 * görünür tarayıcıda elle giriş istenir. Liste bilerek sabittir (docs/SPEC.md > İP-05 > Plan kararları).
 */
export const CHALLENGE_SELECTORS = [
  '.g-recaptcha:not([data-size="invisible"])',
  '.h-captcha',
  '.cf-turnstile',
  'iframe[src*="hcaptcha.com"]',
  'img[src*="captcha" i]',
  'img[alt*="captcha" i]',
  'input[name*="captcha" i]',
  'input[id*="captcha" i]',
  'input[autocomplete="one-time-code"]',
  'input[name*="otp" i]',
  'input[id*="otp" i]',
  'input[name*="sms" i]',
  'input[id*="sms" i]',
] as const;

/** Giriş yapılamadı; çalışma 3 koduyla biter. Mesaj ne yapılacağını söyler, şifre içermez. */
export class LoginError extends Error {}

/** Kullanıcıya soru sorar; etkileşimli terminal yoksa ya da iptal edilirse `undefined`. */
export type Ask = (question: string) => Promise<string | undefined>;

export interface AuthOptions {
  /** `.env` ve `.oturum/` bu klasörde aranır. */
  cwd: string;
  /** --oturumu-sifirla: bu çalışmanın oturum dosyaları silinip giriş yeniden yapılır. */
  resetSession: boolean;
  ask: Ask;
  askSecret: Ask;
  /** Elle giriş için görünür tarayıcıyı açar. */
  launcher: BrowserLauncher;
  /** Bilgi satırları (konsol). */
  onInfo?: (message: string) => void;
  processEnv?: NodeJS.ProcessEnv;
  loginTimeoutMs?: number;
  manualTimeoutMs?: number;
}

/** Bir ürün ve ortamın oturumu için gereken bilgiler. */
export interface SessionNeed {
  key: string;
  product: string;
  env: EnvName;
  label: string;
  login: LoginSettings;
  /** Ürünün listedeki ilk sayfası: oturum bununla denetlenir. */
  firstUrl: string;
  file: string;
}

export function sessionFile(cwd: string, product: string, env: EnvName): string {
  return path.join(cwd, SESSION_DIR, `${product}-${env}.json`);
}

export function passwordSelector(login: LoginSettings | undefined): string {
  return login?.passwordField ?? DEFAULT_PASSWORD_SELECTOR;
}

/** Birimlerden ürün ve ortam başına bir oturum ihtiyacı çıkarır (listedeki sırayla). */
export function sessionNeeds(units: readonly RunUnit[], settings: Settings, cwd: string): SessionNeed[] {
  const needs = new Map<string, SessionNeed>();
  for (const { target } of units) {
    const key = `${target.product}-${target.env}`;
    if (needs.has(key)) continue;
    needs.set(key, {
      key,
      product: target.product,
      env: target.env,
      label: `${target.product} (${target.env})`,
      login: settings.products[target.product]?.login ?? {},
      firstUrl: target.url,
      file: sessionFile(cwd, target.product, target.env),
    });
  }
  return [...needs.values()];
}

/** Okunabilen bir oturum dosyası varsa yolunu verir; bozuk dosya yok sayılır. */
function readableSession(file: string): string | undefined {
  if (!existsSync(file)) return undefined;
  try {
    JSON.parse(readFileSync(file, 'utf8'));
    return file;
  } catch {
    return undefined;
  }
}

async function isVisible(locator: Locator): Promise<boolean> {
  return locator.first().isVisible().catch(() => false);
}

/** Sayfada görünür bir CAPTCHA ya da tek kullanımlık kod alanı var mı? */
export async function detectChallenge(page: Page): Promise<boolean> {
  const count = await page
    .locator(CHALLENGE_SELECTORS.join(', '))
    .filter({ visible: true })
    .count()
    .catch(() => 0);
  return count > 0;
}

/** Sayfa giriş sayfası mı: şifre alanı görünür. */
export async function isLoginPage(page: Page, login: LoginSettings | undefined): Promise<boolean> {
  return isVisible(page.locator(passwordSelector(login)));
}

/** Kullanıcı adı alanı: ayardaki seçici ya da şifre alanından önceki en yakın görünür metin alanı. */
export async function findUsernameField(page: Page, login: LoginSettings): Promise<Locator | undefined> {
  if (login.usernameField !== undefined) {
    const field = page.locator(login.usernameField).first();
    return (await isVisible(field)) ? field : undefined;
  }
  const password = page.locator(passwordSelector(login)).first();
  const index = await password
    .evaluate((pwd) => {
      const inputs = Array.from(document.querySelectorAll('input'));
      const candidates = inputs.filter(
        (input) =>
          input !== pwd &&
          ['text', 'email', 'tel'].includes(input.type) &&
          input.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
      );
      const before = candidates.filter(
        (input) => (input.compareDocumentPosition(pwd) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      );
      let chosen = before[before.length - 1];
      if (chosen === undefined) {
        const box = pwd.getBoundingClientRect();
        let best = Number.POSITIVE_INFINITY;
        for (const input of candidates) {
          const rect = input.getBoundingClientRect();
          const distance = Math.hypot(rect.x - box.x, rect.y - box.y);
          if (distance < best) {
            best = distance;
            chosen = input;
          }
        }
      }
      return chosen === undefined ? -1 : inputs.indexOf(chosen);
    })
    .catch(() => -1);
  return index < 0 ? undefined : page.locator('input').nth(index);
}

/** Süreyi okunur yazar: 5 dakika, 20 saniye. */
function duration(ms: number): string {
  return ms >= 60_000 ? `${Math.round(ms / 60_000)} dakika` : `${Math.round(ms / 1000)} saniye`;
}

function samePage(a: string, b: string): boolean {
  try {
    const left = new URL(a);
    const right = new URL(b);
    return left.origin === right.origin && left.pathname.replace(/\/+$/, '') === right.pathname.replace(/\/+$/, '');
  } catch {
    return a === b;
  }
}

type LoginOutcome = 'success' | 'challenge' | 'failed';

/**
 * Giriş sonucunu bekler. Başarı: `basari_isareti` görünür; o yoksa adres giriş sayfasından çıktı
 * ve şifre alanı kayboldu. `allowChallenge` false ise CAPTCHA görülmesi ayrı sonuç olarak döner.
 */
async function waitForLoginResult(
  page: Page,
  login: LoginSettings,
  loginUrl: string,
  timeoutMs: number,
  allowChallenge: boolean,
): Promise<LoginOutcome> {
  const deadline = Date.now() + timeoutMs;
  // Otomatik girişte form zaten dolduruldu; elle girişte açılan sayfa giriş adresindeyse form görülmüş sayılır.
  let sawLoginForm = !allowChallenge || samePage(page.url(), loginUrl);
  while (Date.now() < deadline) {
    await page.waitForTimeout(POLL_MS);
    if (login.successSelector !== undefined) {
      if (await isVisible(page.locator(login.successSelector))) return 'success';
      continue;
    }
    const onForm = await isLoginPage(page, login);
    const challenge = await detectChallenge(page);
    if (challenge && !allowChallenge) return 'challenge';
    if (onForm || challenge) {
      sawLoginForm = true;
      continue;
    }
    // Elle girişte sayfa henüz açılmadan "giriş bitti" sanılmasın: önce form görülmüş olmalı.
    if (sawLoginForm && !samePage(page.url(), loginUrl)) return 'success';
  }
  return 'failed';
}

async function saveSession(context: BrowserContext, file: string): Promise<void> {
  mkdirSync(path.dirname(file), { recursive: true });
  await context.storageState({ path: file });
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows'ta izin değiştirilemeyebilir; dosya zaten kullanıcının klasöründe.
  }
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: NETWORK_IDLE_TIMEOUT_MS }).catch(() => undefined);
}

/** Oturumları hazırlar (giriş akışı 1–4 ve 6) ve tarama sırasında bir kez yeniler (5). */
export class SessionManager {
  private readonly needs = new Map<string, SessionNeed>();
  private readonly credentials = new Map<string, Credentials>();
  private readonly refreshes = new Map<string, Promise<boolean>>();
  /** Tarama sırasında yenilenemeyen oturumların mesajları; çalışma 3 koduyla biter. */
  readonly failures: string[] = [];

  constructor(
    private readonly settings: Settings,
    private readonly options: AuthOptions,
    private readonly browser: Browser,
    private readonly browserName: BrowserName,
  ) {}

  private info(message: string): void {
    this.options.onInfo?.(message);
  }

  private needFor(target: Target): SessionNeed | undefined {
    return this.needs.get(`${target.product}-${target.env}`);
  }

  /** Taramadan önce: her ürün ve ortam için oturumu denetler, gerekirse giriş yapar. */
  async prepare(units: readonly RunUnit[]): Promise<void> {
    for (const need of sessionNeeds(units, this.settings, this.options.cwd)) {
      this.needs.set(need.key, need);
      if (this.options.resetSession && existsSync(need.file)) {
        rmSync(need.file, { force: true });
        this.info(`${need.label}: kayıtlı oturum silindi (--oturumu-sifirla).`);
      }
      await this.ensure(need, readableSession(need.file));
    }
  }

  /** Birimin context'ine verilecek oturum dosyası. */
  storageFor(target: Target): string | undefined {
    const need = this.needFor(target);
    return need === undefined ? undefined : readableSession(need.file);
  }

  /** Birimin giriş sayfasını tanıyacağı seçici. */
  loginSelector(target: Target): string {
    return passwordSelector(this.settings.products[target.product]?.login);
  }

  /**
   * Tarama sırasında giriş sayfasına dönülürse oturumu yeniler. Ürün ve ortam başına çalışmada bir
   * kez yapılır; aynı anda gelen birimler aynı yenilemeyi bekler.
   */
  refresh(target: Target): Promise<boolean> {
    const need = this.needFor(target);
    if (need === undefined) return Promise.resolve(false);
    let pending = this.refreshes.get(need.key);
    if (pending === undefined) {
      this.info(`${need.label}: sayfa giriş sayfasına döndü; oturum yenileniyor.`);
      pending = this.ensure(need, undefined).then(
        () => true,
        (error: unknown) => {
          if (!(error instanceof LoginError)) throw error;
          this.failures.push(error.message);
          return false;
        },
      );
      this.refreshes.set(need.key, pending);
    }
    return pending;
  }

  /** Oturumla ilk sayfayı açar; giriş sayfası çıkarsa giriş yapar ve oturumu kaydeder. */
  private async ensure(need: SessionNeed, storageState: string | undefined): Promise<void> {
    const context = await this.browser.newContext(storageState === undefined ? {} : { storageState });
    try {
      const page = await context.newPage();
      try {
        await page.goto(need.firstUrl, { waitUntil: 'load', timeout: PAGE_TIMEOUT_MS });
      } catch {
        this.info(
          `${need.label}: oturum denetimi için ${need.firstUrl} açılamadı; giriş yapılmadan devam ediliyor.`,
        );
        return;
      }
      await settle(page);
      if (!(await this.needsLogin(page, need))) {
        if (storageState === undefined) await saveSession(context, need.file);
        return;
      }

      this.info(
        storageState === undefined
          ? `${need.label}: giriş gerekiyor.`
          : `${need.label}: kayıtlı oturumun süresi dolmuş; yeniden giriş yapılıyor.`,
      );
      await this.login(context, page, need);
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  private async needsLogin(page: Page, need: SessionNeed): Promise<boolean> {
    const password = page.locator(passwordSelector(need.login));
    if (need.login.successSelector !== undefined) {
      const success = page.locator(need.login.successSelector);
      await success.or(password).first().waitFor({ state: 'visible', timeout: PAGE_TIMEOUT_MS }).catch(() => undefined);
      return !(await isVisible(success));
    }
    return password
      .first()
      .waitFor({ state: 'visible', timeout: LOGIN_FORM_GRACE_MS })
      .then(
        () => true,
        () => false,
      );
  }

  private async login(context: BrowserContext, page: Page, need: SessionNeed): Promise<void> {
    if (need.login.url !== undefined && !samePage(page.url(), need.login.url)) {
      await page.goto(need.login.url, { waitUntil: 'load', timeout: PAGE_TIMEOUT_MS }).catch(() => undefined);
      await settle(page);
    }
    const password = page.locator(passwordSelector(need.login)).first();
    const formVisible = await password
      .waitFor({ state: 'visible', timeout: PAGE_TIMEOUT_MS })
      .then(
        () => true,
        () => false,
      );

    if (await detectChallenge(page)) {
      await this.manualLogin(need, page.url());
      return;
    }
    if (!formVisible) {
      throw new LoginError(
        `${need.label}: giriş formu bulunamadı (${page.url()}). ayarlar.yaml'da bu ürünün 'giris.adres' alanına giriş sayfasının adresini, gerekirse 'giris.sifre_alani' seçicisini yazın.`,
      );
    }

    const username = await findUsernameField(page, need.login);
    if (username === undefined) {
      throw new LoginError(
        `${need.label}: giriş sayfasında kullanıcı adı alanı bulunamadı. ayarlar.yaml'da bu ürünün 'giris.kullanici_alani' seçicisini yazın.`,
      );
    }

    const credentials = await this.credentialsFor(need);
    const loginUrl = page.url();
    try {
      await username.fill(credentials.username ?? '', { timeout: PAGE_TIMEOUT_MS });
      await password.fill(credentials.password ?? '', { timeout: PAGE_TIMEOUT_MS });
      await password.press('Enter', { timeout: PAGE_TIMEOUT_MS });
    } catch {
      // Playwright hata metni eklenmez: yazılan değeri içerebilir.
      throw new LoginError(
        `${need.label}: giriş formu doldurulamadı. ayarlar.yaml'daki 'giris.kullanici_alani' ve 'giris.sifre_alani' seçicilerini kontrol edin.`,
      );
    }

    const outcome = await waitForLoginResult(
      page,
      need.login,
      loginUrl,
      this.options.loginTimeoutMs ?? LOGIN_TIMEOUT_MS,
      false,
    );
    if (outcome === 'challenge') {
      await this.manualLogin(need, loginUrl);
      return;
    }
    if (outcome === 'failed') {
      this.credentials.delete(need.key);
      const keys = credentialKeys(need.product, need.env);
      throw new LoginError(
        `${need.label} girişi başarısız: kullanıcı adı ya da şifre yanlış olabilir. .env'deki ${keys.username} ve ${keys.password} değerlerini kontrol edin (ya da silip aracı yeniden çalıştırın, sorulacaklar). Bilgiler doğruysa ayarlar.yaml'daki 'giris.basari_isareti' seçicisini kontrol edin.`,
      );
    }

    await settle(page);
    await saveSession(context, need.file);
    this.info(`${need.label}: giriş başarılı, oturum kaydedildi (${path.join(SESSION_DIR, path.basename(need.file))}).`);
  }

  /** Kimlik: bellekte → .env → ortam değişkeni → soru. Şifre sadece bellekte tutulur. */
  private async credentialsFor(need: SessionNeed): Promise<Credentials> {
    const cached = this.credentials.get(need.key);
    if (cached?.username !== undefined && cached.password !== undefined) return cached;

    const credentials = readCredentials(this.options.cwd, need.product, need.env, this.options.processEnv);
    credentials.username ??= await this.options.ask(`${need.label} kullanıcı adı:`);
    credentials.password ??= await this.options.askSecret(`${need.label} şifresi:`);
    if (credentials.username === undefined || credentials.password === undefined) {
      const keys = credentialKeys(need.product, need.env);
      throw new LoginError(
        `${need.label}: kullanıcı adı ve şifre alınamadı (etkileşimli terminal yok ya da soru iptal edildi). Aracı bir terminalden çalıştırın ya da değerleri .env dosyasına ${keys.username} ve ${keys.password} olarak yazın.`,
      );
    }
    this.credentials.set(need.key, credentials);
    return credentials;
  }

  /** CAPTCHA ya da SMS kodu: görünür tarayıcıda kullanıcı girişi elle yapar, oturum kaydedilir. */
  private async manualLogin(need: SessionNeed, loginUrl: string): Promise<void> {
    const timeout = this.options.manualTimeoutMs ?? MANUAL_LOGIN_TIMEOUT_MS;
    this.info(
      `${need.label}: giriş sayfasında CAPTCHA ya da doğrulama kodu var. Açılan tarayıcı penceresinde girişi elle tamamlayın (en fazla ${duration(timeout)} beklenecek).`,
    );
    let browser: Browser;
    try {
      browser = await this.options.launcher(this.browserName, true);
    } catch {
      throw new LoginError(`${need.label}: elle giriş için tarayıcı görünür açılamadı. Aracı masaüstünde bir terminalden çalıştırın.`);
    }
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(loginUrl, { waitUntil: 'load', timeout: PAGE_TIMEOUT_MS }).catch(() => undefined);
      const outcome = await waitForLoginResult(page, need.login, loginUrl, timeout, true);
      if (outcome !== 'success') {
        throw new LoginError(
          `${need.label}: elle giriş ${duration(timeout)} içinde tamamlanmadı. Aracı yeniden çalıştırıp açılan pencerede girişi bitirin.`,
        );
      }
      await settle(page);
      await saveSession(context, need.file);
      this.info(`${need.label}: elle giriş tamamlandı, oturum kaydedildi.`);
    } finally {
      await browser.close().catch(() => undefined);
    }
  }
}
