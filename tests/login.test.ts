// Giriş testleri: bilgisayarda kurulu Google Chrome ve fixture sunucusundaki basit giriş sayfasıyla.
// Chrome yoksa bu dosya atlanır.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectChallenge,
  findUsernameField,
  LoginError,
  sessionFile,
  type Ask,
  type AuthOptions,
} from '../src/auth/login.js';
import { main, type CliIo } from '../src/cli.js';
import { resolveTargets } from '../src/config/environment.js';
import { parseSettings, type Settings } from '../src/config/settings.js';
import { parseUrlList } from '../src/config/urlList.js';
import { ExitCode } from '../src/exitCodes.js';
import { launchInstalled, type BrowserLauncher } from '../src/runner/browsers.js';
import { buildPlan } from '../src/runner/plan.js';
import { runAll, type RunOptions, type RunOutcome } from '../src/runner/run.js';
import type { RunUnit } from '../src/types.js';
import { startStaticServer, type StaticServer } from './helpers/staticServer.js';

const chromeInstalled = await launchInstalled('chrome', false).then(
  async (browser) => {
    await browser.close();
    return true;
  },
  () => false,
);

if (!chromeInstalled) console.warn('Google Chrome bulunamadı; giriş testleri atlandı.');

const USERNAME = 'deneme.kullanici';
/** Dosyalarda ve loglarda aranacak, başka hiçbir yerde geçmeyen şifre. */
const SECRET = 'Gz-9q!Sifre-Test';

const answer = (value: string | undefined) => vi.fn<Ask>(() => Promise.resolve(value));

/** Klasördeki bütün dosyaları (alt klasörler dahil) listeler. */
function allFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((name) => path.join(root, name))
    .filter((file) => statSync(file).isFile());
}

/** Şifre düz, URL kodlu ya da form kodlu hâliyle hiçbir dosyada ve metinde geçmemeli. */
function expectNoSecret(root: string, texts: string[]): void {
  const forms = [SECRET, encodeURIComponent(SECRET), new URLSearchParams({ s: SECRET }).toString().slice(2)];
  for (const file of allFiles(root)) {
    const content = readFileSync(file).toString('latin1');
    for (const form of forms) expect(content.includes(Buffer.from(form).toString('latin1')), file).toBe(false);
  }
  for (const text of texts) for (const form of forms) expect(text).not.toContain(form);
}

describe.skipIf(!chromeInstalled)('giriş ve oturum (gerçek Chrome)', () => {
  let server: StaticServer;
  let cwd: string;
  let info: string[];
  /** Bu testteki başarılı giriş sayısı (sunucu testler arasında paylaşılır). */
  let logins: () => number;

  beforeAll(async () => {
    server = await startStaticServer({ auth: { username: USERNAME, password: SECRET } });
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(() => {
    cwd = mkdtempSync(path.join(tmpdir(), 'ui-denetci-giris-'));
    info = [];
    server.expireSessions();
    const base = server.logins();
    logins = () => server.logins() - base;
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  function setup(urls: string): { settings: Settings; units: RunUnit[] } {
    const settings = parseSettings(`urunler:
  fixture:
    canli: https://canli.example.com/giris
    test: ${server.url}/giris
ekranlar: [1280x720]
tarayicilar: [chrome]
edge_ekranlari: []
`);
    const { targets } = resolveTargets(parseUrlList(urls), settings, 'test');
    return { settings, units: buildPlan(targets, settings, { fast: false }) };
  }

  function auth(overrides: Partial<AuthOptions> = {}): AuthOptions {
    return {
      cwd,
      resetSession: false,
      ask: answer(USERNAME),
      askSecret: answer(SECRET),
      launcher: launchInstalled,
      onInfo: (message) => info.push(message),
      processEnv: {},
      loginTimeoutMs: 3000,
      ...overrides,
    };
  }

  function scan(
    units: RunUnit[],
    settings: Settings,
    authOptions: AuthOptions,
    extra: Partial<RunOptions> = {},
  ): Promise<RunOutcome> {
    return runAll(units, {
      settings,
      parallel: 1,
      headed: false,
      reportDir: path.join(cwd, 'raporlar', 'deneme'),
      auth: authOptions,
      ...extra,
    });
  }

  const PROTECTED = 'https://canli.example.com/giris/korumali.html\n';

  it('ilk çalıştırmada kullanıcı adı ve şifre sorulur, oturum dosyaya yazılır; ikincisinde sorulmaz', async () => {
    const { settings, units } = setup(PROTECTED);
    const first = auth();
    const outcome = await scan(units, settings, first);

    expect(first.ask).toHaveBeenCalledWith('fixture (test) kullanıcı adı:');
    expect(first.askSecret).toHaveBeenCalledWith('fixture (test) şifresi:');
    expect(outcome.results.map((result) => result.error)).toEqual([undefined]);
    expect(logins()).toBe(1);
    const file = sessionFile(cwd, 'fixture', 'test');
    expect(file).toBe(path.join(cwd, '.oturum', 'fixture-test.json'));
    expect(existsSync(file)).toBe(true);
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);

    const second = auth();
    const again = await scan(units, settings, second);
    expect(second.ask).not.toHaveBeenCalled();
    expect(second.askSecret).not.toHaveBeenCalled();
    expect(again.results.map((result) => result.error)).toEqual([undefined]);
    expect(logins()).toBe(1);
  }, 60_000);

  it(".env'deki değerler varsa hiçbir şey sorulmaz", async () => {
    writeFileSync(path.join(cwd, '.env'), `FIXTURE_TEST_KULLANICI=${USERNAME}\nFIXTURE_TEST_SIFRE="${SECRET}"\n`);
    const { settings, units } = setup(PROTECTED);
    const options = auth();
    const outcome = await scan(units, settings, options);
    expect(options.ask).not.toHaveBeenCalled();
    expect(options.askSecret).not.toHaveBeenCalled();
    expect(outcome.results[0]?.error).toBeUndefined();
  }, 60_000);

  it('giriş istemeyen sayfada hiçbir şey sorulmaz', async () => {
    const { settings, units } = setup('https://canli.example.com/giris/acik.html\n');
    const options = auth();
    const outcome = await scan(units, settings, options);
    expect(options.ask).not.toHaveBeenCalled();
    expect(outcome.results[0]?.error).toBeUndefined();
    expect(logins()).toBe(0);
  }, 60_000);

  it('yanlış şifrede ne yapılacağını söyleyen LoginError verir, oturum yazılmaz, şifre hiçbir yerde geçmez', async () => {
    const { settings, units } = setup(PROTECTED);
    const error = await scan(units, settings, auth({ askSecret: answer(`${SECRET}-yanlis`) })).then(
      () => undefined,
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(LoginError);
    const message = (error as Error).message;
    expect(message).toContain('fixture (test) girişi başarısız');
    expect(message).toContain('FIXTURE_TEST_SIFRE');
    expect(existsSync(sessionFile(cwd, 'fixture', 'test'))).toBe(false);
    expectNoSecret(cwd, [message, ...info]);
  }, 60_000);

  it('terminal yoksa (soru sorulamazsa) .env öneren LoginError verir', async () => {
    const { settings, units } = setup(PROTECTED);
    await expect(scan(units, settings, auth({ ask: answer(undefined) }))).rejects.toThrow(
      /etkileşimli terminal yok.*FIXTURE_TEST_KULLANICI ve FIXTURE_TEST_SIFRE/,
    );
  }, 60_000);

  it('süresi dolmuş kayıtlı oturum fark edilir ve bir kez yeniden giriş yapılır', async () => {
    const { settings, units } = setup(PROTECTED);
    await scan(units, settings, auth());
    expect(logins()).toBe(1);

    server.expireSessions();
    const outcome = await scan(units, settings, auth());
    expect(logins()).toBe(2);
    expect(info.join('\n')).toContain('kayıtlı oturumun süresi dolmuş');
    expect(outcome.results[0]?.error).toBeUndefined();
  }, 60_000);

  it('tarama sırasında oturum düşerse bir kez yenilenir ve birimler yeniden çalışır', async () => {
    const { settings, units } = setup(
      `${PROTECTED}https://canli.example.com/giris/korumali.html?sayfa=2\nhttps://canli.example.com/giris/korumali.html?sayfa=3\n`,
    );
    let expired = false;
    const outcome = await scan(units, settings, auth(), {
      parallel: 1,
      onUnitDone: () => {
        if (!expired) server.expireSessions();
        expired = true;
      },
    });
    expect(logins()).toBe(2); // önce giriş + bir yenileme
    expect(info.filter((line) => line.includes('oturum yenileniyor'))).toHaveLength(1);
    expect(outcome.results.map((result) => result.error)).toEqual([undefined, undefined, undefined]);
    expect(outcome.loginFailures).toEqual([]);
  }, 60_000);

  it('yenileme başarısızsa birimler hata alır, döngüye girmez ve hata raporlanır', async () => {
    const { settings, units } = setup(`${PROTECTED}https://canli.example.com/giris/korumali.html?sayfa=2\n`);
    await scan(units.slice(0, 1), settings, auth());

    // Kayıtlı oturumla başlanır (bellekte şifre yok); oturum düşünce soru sorulamaz.
    const options = auth({ ask: answer(undefined), askSecret: answer(undefined) });
    const outcome = await scan(units, settings, options, { onUnitDone: () => server.expireSessions() });
    expect(outcome.results[0]?.error).toBeUndefined();
    expect(outcome.results[1]?.error).toContain('yenilenemedi');
    expect(outcome.loginFailures).toHaveLength(1);
    expect(outcome.loginFailures[0]).toContain('etkileşimli terminal yok');
  }, 60_000);

  it('--oturumu-sifirla kayıtlı oturumu silip girişi yeniden ister', async () => {
    const { settings, units } = setup(PROTECTED);
    await scan(units, settings, auth());
    const options = auth({ resetSession: true });
    await scan(units, settings, options);
    expect(options.askSecret).toHaveBeenCalledTimes(1);
    expect(info.join('\n')).toContain('kayıtlı oturum silindi');
    expect(logins()).toBe(2);
  }, 60_000);

  it('etiketsiz formda kullanıcı adı alanını şifreden önceki metin alanı olarak bulur; CAPTCHA yoksa tespit etmez', async () => {
    const browser = await launchInstalled('chrome', false);
    try {
      const page = await browser.newPage();
      await page.goto(`${server.url}/giris/giris.html`);
      const field = await findUsernameField(page, {});
      expect(await field?.getAttribute('name')).toBe('k');
      expect(await findUsernameField(page, { usernameField: '#yok' })).toBeUndefined();
      expect(await detectChallenge(page)).toBe(false);
      await page.goto(`${server.url}/giris/captcha.html`);
      expect(await detectChallenge(page)).toBe(true);
    } finally {
      await browser.close();
    }
  }, 60_000);

  it('şifre hiçbir dosyada, logda ve raporda yer almıyor (uçtan uca)', async () => {
    writeFileSync(path.join(cwd, 'urller.txt'), `${PROTECTED}https://canli.example.com/giris/acik.html\n`);
    writeFileSync(
      path.join(cwd, 'ayarlar.yaml'),
      `urunler:
  fixture:
    canli: https://canli.example.com/giris
    test: ${server.url}/giris
ekranlar: [1280x720]
tarayicilar: [chrome]
edge_ekranlari: []
`,
    );
    const output: string[] = [];
    const capture = (...args: unknown[]): void => {
      output.push(args.map(String).join(' '));
    };
    const spies = [
      vi.spyOn(console, 'log').mockImplementation(capture),
      vi.spyOn(console, 'warn').mockImplementation(capture),
      vi.spyOn(console, 'error').mockImplementation(capture),
    ];
    try {
      const io: CliIo = {
        confirm: () => Promise.resolve('yes'),
        ask: answer(USERNAME),
        askSecret: answer(SECRET),
        scan: runAll,
        openReport: () => Promise.resolve(),
      };
      expect(await main([], cwd, io)).toBe(ExitCode.Ok);
      expect(io.askSecret).toHaveBeenCalledTimes(1);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    expect(output.join('\n')).toContain('giriş başarılı, oturum kaydedildi');
    expect(existsSync(path.join(cwd, '.oturum', 'fixture-test.json'))).toBe(true);
    expect(allFiles(path.join(cwd, 'raporlar')).filter((file) => file.endsWith('.png'))).toHaveLength(2);
    expectNoSecret(cwd, output);
  }, 60_000);

  describe('CAPTCHA', () => {
    let captchaServer: StaticServer;

    beforeAll(async () => {
      captchaServer = await startStaticServer({
        auth: { username: USERNAME, password: SECRET, loginPage: '/giris/captcha.html' },
      });
    });

    afterAll(async () => {
      await captchaServer.close();
    });

    it('CAPTCHA görülürse görünür tarayıcıda elle giriş beklenir ve oturum kaydedilir', async () => {
      const settings = parseSettings(`urunler:
  fixture:
    canli: https://canli.example.com/giris
    test: ${captchaServer.url}/giris
ekranlar: [1280x720]
tarayicilar: [chrome]
edge_ekranlari: []
`);
      const { targets } = resolveTargets(parseUrlList(PROTECTED), settings, 'test');
      const units = buildPlan(targets, settings, { fast: false });

      // Görünür tarayıcı yerine başsız Chrome açılır ve kullanıcının yapacağı giriş taklit edilir.
      const headedCalls: boolean[] = [];
      const human: BrowserLauncher = async (name, headed) => {
        headedCalls.push(headed);
        const browser = await launchInstalled(name, false);
        void (async () => {
          for (let i = 0; i < 100; i++) {
            const page = browser.contexts()[0]?.pages()[0];
            if (page !== undefined && (await page.locator('input[type=password]').isVisible().catch(() => false))) {
              await page.fill('input[name=k]', USERNAME);
              await page.fill('input[type=password]', SECRET);
              await page.press('input[type=password]', 'Enter');
              return;
            }
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
        })();
        return browser;
      };

      const options = auth({ launcher: human, manualTimeoutMs: 20_000 });
      const outcome = await scan(units, settings, options);
      expect(headedCalls).toEqual([true]);
      expect(options.ask).not.toHaveBeenCalled();
      expect(info.join('\n')).toContain('CAPTCHA ya da doğrulama kodu var');
      expect(info.join('\n')).toContain('elle giriş tamamlandı');
      expect(captchaServer.logins()).toBe(1);
      expect(outcome.results[0]?.error).toBeUndefined();
    }, 60_000);
  });
});
