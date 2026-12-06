import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main, parseCliArgs, type CliIo } from '../src/cli.js';
import { ExitCode } from '../src/exitCodes.js';
import { LoginError } from '../src/auth/login.js';
import { NoBrowserError } from '../src/runner/browsers.js';
import { fingerprint } from '../src/report/fingerprint.js';
import type { Finding } from '../src/types.js';
import type { ConfirmResult } from '../src/util/prompt.js';
import { currentOs } from '../src/util/platform.js';
import { runResultSchema } from './helpers/runResultSchema.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const VALID_SETTINGS = `urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
    test: https://seffaflik-test.example.com
`;

let dir: string;

/** Tarayıcı açmayan sahte tarama: her birimi hatasız bitmiş sayar. */
const fakeScan: CliIo['scan'] = (units, options) => {
  options.onScanStart?.();
  return Promise.resolve({
    results: units.map((unit) => ({ unit, findings: [], screenshot: '', durationMs: 0 })),
    skipped: 0,
    warnings: [],
    loginFailures: [],
  });
};

/** Soru sorulamayan (terminalsiz) sahte cevaplar. */
const noAnswer: CliIo['ask'] = () => Promise.resolve(undefined);

/** Raporu açmayan sahte açıcı. */
const noOpen: CliIo['openReport'] = () => Promise.resolve();

function ioWith(answer: ConfirmResult = 'yes', scan: CliIo['scan'] = fakeScan): CliIo {
  return { confirm: () => Promise.resolve(answer), ask: noAnswer, askSecret: noAnswer, scan, openReport: noOpen };
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'ui-denetci-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('parseCliArgs', () => {
  it('varsayılanlar test ortamı ve kapalı bayraklar', () => {
    expect(parseCliArgs([])).toEqual({
      env: 'test',
      fast: false,
      grep: undefined,
      headed: false,
      resetSession: false,
    });
  });

  it('bütün seçenekleri okur', () => {
    expect(
      parseCliArgs(['--ortam', 'canli', '--hizli', '--grep', 'fiyat', '--gorunur', '--oturumu-sifirla']),
    ).toEqual({ env: 'canli', fast: true, grep: 'fiyat', headed: true, resetSession: true });
  });

  it('geçersiz ortamı reddeder', () => {
    expect(() => parseCliArgs(['--ortam', 'prod'])).toThrow(/--ortam değeri 'prod' geçersiz/);
  });

  it('bilinmeyen seçeneği Türkçe mesajla reddeder', () => {
    expect(() => parseCliArgs(['--foo'])).toThrow(/Bilinmeyen seçenek: --foo/);
  });
});

describe('main', () => {
  it('urller.txt yokken Türkçe hata verip 2 döner', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await main([], dir)).toBe(ExitCode.ConfigError);
    expect(errors.mock.calls.join(' ')).toContain('urller.txt bulunamadı');
  });

  it('geçerli urller.txt ve ayarlar.yaml ile 0 döner', async () => {
    const logs = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    writeFileSync(path.join(dir, 'urller.txt'), 'https://seffaflik.epias.com.tr/home | ekran: tumu\n');
    writeFileSync(path.join(dir, 'ayarlar.yaml'), VALID_SETTINGS);
    expect(await main([], dir, ioWith())).toBe(ExitCode.Ok);
    expect(logs.mock.calls.join(' ')).toContain('1 adres');
  });

  it('ayarlar.yaml yokken Türkçe hata verip 2 döner', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    writeFileSync(path.join(dir, 'urller.txt'), 'https://seffaflik.epias.com.tr/home\n');
    expect(await main([], dir)).toBe(ExitCode.ConfigError);
    expect(errors.mock.calls.join(' ')).toContain('ayarlar.yaml bulunamadı');
  });

  it('iki dosyadaki hataları satır numarasıyla birlikte gösterip 2 döner', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    writeFileSync(path.join(dir, 'urller.txt'), '# liste\nhttps://seffaflik.epias.com.tr | sure: 5\n');
    writeFileSync(path.join(dir, 'ayarlar.yaml'), `${VALID_SETTINGS}paralel: iki\n`);
    expect(await main([], dir)).toBe(ExitCode.ConfigError);
    const output = errors.mock.calls.join('\n');
    expect(output).toContain("ayarlar.yaml, satır 5: 'paralel' pozitif bir tam sayı olmalı");
    expect(output).toContain("urller.txt, satır 2: bilinmeyen anahtar 'sure'");
  });

  it('bilinmeyen seçenekte 2 döner', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    writeFileSync(path.join(dir, 'urller.txt'), '');
    expect(await main(['--foo'], dir)).toBe(ExitCode.ConfigError);
  });
});

describe('main — ortam, canlı onayı ve engelli adresler (İP-03)', () => {
  const URLS = '# liste\nhttps://seffaflik.epias.com.tr/home\nhttps://seffaflik-test.example.com/fiyat?tarih=2024-01-01\n';

  function setup(settings = VALID_SETTINGS, urls = URLS): void {
    writeFileSync(path.join(dir, 'urller.txt'), urls);
    writeFileSync(path.join(dir, 'ayarlar.yaml'), settings);
  }

  function fakeIo(answer: ConfirmResult) {
    const confirm = vi.fn<CliIo['confirm']>(() => Promise.resolve(answer));
    return { io: { confirm, ask: noAnswer, askSecret: noAnswer, scan: fakeScan, openReport: noOpen }, confirm };
  }

  function silence() {
    return {
      log: vi.spyOn(console, 'log').mockImplementation(() => undefined),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      error: vi.spyOn(console, 'error').mockImplementation(() => undefined),
    };
  }

  it('test ortamında onay sormaz ve 0 döner', async () => {
    const out = silence();
    setup();
    const { io, confirm } = fakeIo('no');
    expect(await main([], dir, io)).toBe(ExitCode.Ok);
    expect(confirm).not.toHaveBeenCalled();
    expect(out.log.mock.calls.join(' ')).toContain('Ortam: test, 2 adres, paralellik 4');
  });

  it("canlıda onay sorar; 'h' cevabında 4 döner", async () => {
    const out = silence();
    setup();
    const { io, confirm } = fakeIo('no');
    expect(await main(['--ortam', 'canli'], dir, io)).toBe(ExitCode.Aborted);
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0]?.[0]).toContain('CANLI ortamda 2 adres taranacak (ürünler: seffaflik), paralellik 2');
    expect(out.error.mock.calls.join(' ')).toContain('İptal edildi');
  });

  it("canlıda 'e' cevabında 0 döner ve paralellik 2'yi geçmez", async () => {
    const out = silence();
    setup(`${VALID_SETTINGS}paralel: 8\n`);
    const { io } = fakeIo('yes');
    expect(await main(['--ortam', 'canli'], dir, io)).toBe(ExitCode.Ok);
    const logs = out.log.mock.calls.join(' ');
    expect(logs).toContain('paralellik 8 yerine 2');
    expect(logs).toContain('Ortam: canli, 2 adres, paralellik 2');
  });

  it('canlıda etkileşimli terminal yoksa 4 döner', async () => {
    const out = silence();
    setup();
    const { io } = fakeIo('unavailable');
    expect(await main(['--ortam', 'canli'], dir, io)).toBe(ExitCode.Aborted);
    expect(out.error.mock.calls.join(' ')).toContain('etkileşimli bir terminal yok');
  });

  it('engelli adres varsa onay sormadan 4 döner', async () => {
    const out = silence();
    setup(`${VALID_SETTINGS}engelli_adresler: ["/FIYAT"]\n`);
    const { io, confirm } = fakeIo('yes');
    expect(await main(['--ortam', 'canli'], dir, io)).toBe(ExitCode.Aborted);
    expect(confirm).not.toHaveBeenCalled();
    const errors = out.error.mock.calls.join('\n');
    expect(errors).toContain("urller.txt, satır 3: https://seffaflik-test.example.com/fiyat?tarih=2024-01-01 ('/FIYAT' ile eşleşti)");
  });

  it('test adresi olmayan ürün atlanır ve uyarı verilir', async () => {
    const out = silence();
    setup(`${VALID_SETTINGS}  gop:\n    canli: https://gop.example.com\n`, `${URLS}https://gop.example.com/teklif\n`);
    const { io } = fakeIo('no');
    expect(await main([], dir, io)).toBe(ExitCode.Ok);
    expect(out.warn.mock.calls.join(' ')).toContain("'gop' ürününün test adresi yok; 1 adres atlandı (satır 4)");
    expect(out.log.mock.calls.join(' ')).toContain('2 adres');
  });

  it('bütün adresler atlanırsa uyarı verip 2 döner', async () => {
    const out = silence();
    setup('urunler:\n  seffaflik:\n    canli: https://seffaflik.epias.com.tr\n', 'https://seffaflik.epias.com.tr/home\n');
    const { io } = fakeIo('yes');
    expect(await main([], dir, io)).toBe(ExitCode.ConfigError);
    expect(out.warn.mock.calls.join(' ')).toContain("'seffaflik' ürününün test adresi yok");
    expect(out.error.mock.calls.join(' ')).toContain('taranacak adres kalmadı');
  });

  it('hiçbir ürüne uymayan adreste satır numarasıyla 2 döner', async () => {
    const out = silence();
    setup(VALID_SETTINGS, 'https://seffaflik.epias.com.tr/home\nhttps://baska.example.com/x\n');
    const { io } = fakeIo('yes');
    expect(await main([], dir, io)).toBe(ExitCode.ConfigError);
    expect(out.error.mock.calls.join(' ')).toContain("urller.txt, satır 2: 'https://baska.example.com/x' hiçbir ürüne uymuyor");
  });
});

describe('main — çalıştırma planı (İP-04)', () => {
  const URLS = 'https://seffaflik.epias.com.tr/home\nhttps://seffaflik.epias.com.tr/fiyat | ekran: tumu\n';

  function setup(settings = VALID_SETTINGS): void {
    writeFileSync(path.join(dir, 'urller.txt'), URLS);
    writeFileSync(path.join(dir, 'ayarlar.yaml'), settings);
  }

  function silence() {
    return {
      log: vi.spyOn(console, 'log').mockImplementation(() => undefined),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      error: vi.spyOn(console, 'error').mockImplementation(() => undefined),
    };
  }

  it('birimleri planlar, test adresine çevirir ve rapor klasörünü verir', async () => {
    const out = silence();
    setup();
    const scan = vi.fn<CliIo['scan']>(fakeScan);
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.Ok);
    const [units, options] = scan.mock.calls[0] ?? [];
    // 2 adres × 4 ekran Chrome + 2 ek ekran (tumu) + 2 adres × 2 ekran Edge = 14
    expect(units).toHaveLength(14);
    expect(units?.every((unit) => unit.target.url.startsWith('https://seffaflik-test.example.com/'))).toBe(true);
    expect(options?.parallel).toBe(4);
    expect(options?.reportDir).toMatch(/raporlar[\\/]\d{4}-\d{2}-\d{2}_\d{4}-test-(macos|windows)$/);
    expect(out.log.mock.calls.join(' ')).toContain('14 birim');
  });

  it('--hizli, --grep ve --gorunur seçeneklerini uygular', async () => {
    silence();
    setup();
    const scan = vi.fn<CliIo['scan']>(fakeScan);
    expect(await main(['--hizli', '--grep', 'FIYAT', '--gorunur'], dir, ioWith('yes', scan))).toBe(ExitCode.Ok);
    const [units, options] = scan.mock.calls[0] ?? [];
    expect(units?.map((unit) => `${unit.target.url} ${unit.viewport.label} ${unit.browser}`)).toEqual([
      'https://seffaflik-test.example.com/fiyat 1920x1080 chrome',
    ]);
    expect(options?.headed).toBe(true);
    expect(options?.parallel).toBe(1);
  });

  it('--grep hiçbir adresle eşleşmezse 2 döner', async () => {
    const out = silence();
    setup();
    expect(await main(['--grep', 'yok-boyle-sayfa'], dir, ioWith())).toBe(ExitCode.ConfigError);
    expect(out.error.mock.calls.join(' ')).toContain("--grep 'yok-boyle-sayfa' ile eşleşen adres yok");
  });

  it("edge_ekranlari 'ekranlar' dışında bir ekran içeriyorsa 2 döner", async () => {
    const out = silence();
    setup(`${VALID_SETTINGS}ekranlar: [1920x1080]\nedge_ekranlari: [1366x768]\n`);
    expect(await main([], dir, ioWith())).toBe(ExitCode.ConfigError);
    expect(out.error.mock.calls.join(' ')).toContain("'edge_ekranlari' içindeki 1366x768 ekranı 'ekranlar' listesinde yok");
  });

  it('hiç tarayıcı açılamazsa 2 döner', async () => {
    const out = silence();
    setup();
    const scan: CliIo['scan'] = () => Promise.reject(new NoBrowserError('Hiçbir tarayıcı açılamadı'));
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.ConfigError);
    expect(out.error.mock.calls.join(' ')).toContain('Hiçbir tarayıcı açılamadı');
  });

  it('atlanan tarayıcı uyarısını ve hatalı birimleri yazar', async () => {
    const out = silence();
    setup();
    const scan: CliIo['scan'] = (units) =>
      Promise.resolve({
        results: units
          .filter((unit) => unit.browser === 'chrome')
          .map((unit, index) => ({
            unit,
            findings: [],
            screenshot: '',
            durationMs: 0,
            ...(index === 0 ? { error: 'zaman aşımı' } : {}),
          })),
        skipped: 4,
        warnings: ['Microsoft Edge bu bilgisayarda kurulu değil'],
        loginFailures: [],
      });
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.Ok);
    expect(out.warn.mock.calls.join(' ')).toContain('Microsoft Edge bu bilgisayarda kurulu değil');
    expect(out.error.mock.calls.join(' ')).toContain('zaman aşımı');
    expect(out.log.mock.calls.join(' ')).toContain('10 birim çalıştı, 1 hatalı, 4 atlandı');
  });
});

describe('main — kontroller ve sonuc.json (İP-06)', () => {
  function setup(settings = VALID_SETTINGS): void {
    writeFileSync(path.join(dir, 'urller.txt'), 'https://seffaflik.epias.com.tr/home\n');
    writeFileSync(path.join(dir, 'ayarlar.yaml'), settings);
  }

  it("kapali_kontroller'de tanınmayan ad varsa tarama başlamadan 2 döner", async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    setup(`${VALID_SETTINGS}kapali_kontroller: [sessiz-hataa]\n`);
    const scan = vi.fn<CliIo['scan']>(fakeScan);
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.ConfigError);
    expect(scan).not.toHaveBeenCalled();
    expect(errors.mock.calls.join(' ')).toContain(
      "ayarlar.yaml: 'kapali_kontroller' içindeki 'sessiz-hataa' adında kontrol yok. Geçerli adlar: sessiz-hata, bozuk-metin, turkce-karakter, yatay-tasma, kirpik-metin, kirik-gorsel.",
    );
  });

  it("tarama bitince rapor klasörüne RunResult'a uyan sonuc.json yazar; bulgu sayısını gösterir", async () => {
    const logs = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    setup(`${VALID_SETTINGS}ekranlar: [1280x720]\ntarayicilar: [chrome]\nedge_ekranlari: []\n`);
    const scan = vi.fn<CliIo['scan']>((units, options) =>
      fakeScan(units, options).then((outcome) => {
        const [first] = outcome.results;
        first?.findings.push({ checkId: 'sessiz-hata', severity: 'kritik', message: 'Konsolda hata var: x.', details: { tur: 'konsol', anahtar: 'konsol x', tekrar: 1 } });
        return outcome;
      }),
    );
    const before = Date.now();
    // İlk çalıştırmada önceki sonuç yok: kritik bulgu yeni sayılır (İP-13).
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.NewCritical);
    const reportDir = scan.mock.calls[0]?.[1].reportDir ?? '';
    const file = path.join(reportDir, 'sonuc.json');
    expect(existsSync(file)).toBe(true);
    const result = runResultSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    expect(result.env).toBe('test');
    expect(result.os).toBe(currentOs());
    expect(result.units).toHaveLength(1);
    expect(result.units[0]?.findings).toHaveLength(1);
    expect(Date.parse(result.startedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(logs.mock.calls.join(' ')).toContain('1 birim çalıştı, 0 hatalı, 1 bulgu');
  });

  it('giriş baştan başarısızsa sonuc.json yazılmaz', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    setup();
    const scan = vi.fn<CliIo['scan']>(() => Promise.reject(new LoginError('giriş başarısız')));
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.LoginFailed);
    expect(existsSync(path.join(scan.mock.calls[0]?.[1].reportDir ?? '', 'sonuc.json'))).toBe(false);
  });
});

describe('main — HTML rapor (İP-12)', () => {
  function setup(): void {
    writeFileSync(path.join(dir, 'urller.txt'), 'https://seffaflik.epias.com.tr/home\n');
    writeFileSync(path.join(dir, 'ayarlar.yaml'), `${VALID_SETTINGS}ekranlar: [1280x720]\ntarayicilar: [chrome]\nedge_ekranlari: []\n`);
  }

  it('sonuc.json yanına rapor.html yazar ve bir kez açar; süre için finishedAt yazılır', async () => {
    const logs = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    setup();
    const scan = vi.fn<CliIo['scan']>(fakeScan);
    const openReport = vi.fn<CliIo['openReport']>(() => Promise.resolve());
    expect(await main([], dir, { ...ioWith('yes', scan), openReport })).toBe(ExitCode.Ok);
    const reportDir = scan.mock.calls[0]?.[1].reportDir ?? '';
    const reportFile = path.join(reportDir, 'rapor.html');
    expect(existsSync(reportFile)).toBe(true);
    expect(readFileSync(reportFile, 'utf8')).toContain('https://seffaflik-test.example.com/home');
    expect(openReport).toHaveBeenCalledTimes(1);
    expect(openReport).toHaveBeenCalledWith(reportFile);
    const result = runResultSchema.parse(JSON.parse(readFileSync(path.join(reportDir, 'sonuc.json'), 'utf8')));
    expect(Date.parse(result.finishedAt)).toBeGreaterThanOrEqual(Date.parse(result.startedAt));
    expect(logs.mock.calls.join(' ')).toContain(`Rapor: ${reportFile}`);
  });

  it('rapor açılamazsa uyarı yazar, çıkış kodu değişmez', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warns = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    setup();
    const openReport: CliIo['openReport'] = () => Promise.reject(new Error('varsayılan tarayıcı yok'));
    expect(await main([], dir, { ...ioWith(), openReport })).toBe(ExitCode.Ok);
    const output = warns.mock.calls.join(' ');
    expect(output).toContain('rapor tarayıcıda açılamadı (varsayılan tarayıcı yok)');
    expect(output).toMatch(/Raporu elle açın: .*rapor\.html/);
  });
});

describe('main — giriş (İP-05)', () => {
  function setup(): void {
    writeFileSync(path.join(dir, 'urller.txt'), 'https://seffaflik.epias.com.tr/home\n');
    writeFileSync(path.join(dir, 'ayarlar.yaml'), VALID_SETTINGS);
  }

  function silence() {
    return {
      log: vi.spyOn(console, 'log').mockImplementation(() => undefined),
      error: vi.spyOn(console, 'error').mockImplementation(() => undefined),
    };
  }

  it('giriş bilgisini taramaya verir: klasör, --oturumu-sifirla ve soru fonksiyonları', async () => {
    silence();
    setup();
    const scan = vi.fn<CliIo['scan']>(fakeScan);
    const io = ioWith('yes', scan);
    expect(await main(['--oturumu-sifirla'], dir, io)).toBe(ExitCode.Ok);
    const auth = scan.mock.calls[0]?.[1].auth;
    expect(auth?.cwd).toBe(dir);
    expect(auth?.resetSession).toBe(true);
    expect(auth?.ask).toBe(io.ask);
    expect(auth?.askSecret).toBe(io.askSecret);
  });

  it('giriş başarısızsa mesajı yazıp 3 döner', async () => {
    const out = silence();
    setup();
    const scan: CliIo['scan'] = () =>
      Promise.reject(new LoginError('seffaflik (test) girişi başarısız: kullanıcı adı ya da şifre yanlış olabilir.'));
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.LoginFailed);
    expect(out.error.mock.calls.join(' ')).toContain('seffaflik (test) girişi başarısız');
    // Tarama başlamadı: özet satırı yazılmadı
    expect(out.log.mock.calls.join(' ')).not.toContain('Bitti:');
  });

  it('tarama sırasında oturum yenilenemezse sonda 3 döner', async () => {
    const out = silence();
    setup();
    const scan: CliIo['scan'] = async (units, options) => ({
      ...(await fakeScan(units, options)),
      loginFailures: ['seffaflik (test) girişi başarısız'],
    });
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.LoginFailed);
    expect(out.log.mock.calls.join(' ')).toContain('Bitti:');
    expect(out.error.mock.calls.join(' ')).toContain('seffaflik (test) girişi başarısız');
  });
});

describe('main — karşılaştırma, gizlenenler ve çıkış kodları (İP-13)', () => {
  const critical: Finding = {
    checkId: 'sessiz-hata',
    severity: 'kritik',
    message: 'Konsolda hata var: x.',
    details: { tur: 'konsol', anahtar: 'konsol x', tekrar: 1 },
  };
  const medium: Finding = { checkId: 'yatay-tasma', severity: 'orta', message: 'Taşma.', selector: '#genis' };
  // setup()'taki tek birim: test adresine çevrilmiş /home, 1280x720, chrome
  const homeUnit = {
    target: { product: 'seffaflik', url: 'https://seffaflik-test.example.com/home' },
    viewport: { label: '1280x720' },
    browser: 'chrome',
  };

  function setup(): void {
    writeFileSync(path.join(dir, 'urller.txt'), 'https://seffaflik.epias.com.tr/home\n');
    writeFileSync(path.join(dir, 'ayarlar.yaml'), `${VALID_SETTINGS}ekranlar: [1280x720]\ntarayicilar: [chrome]\nedge_ekranlari: []\n`);
  }

  function scanWith(findings: Finding[], loginFailures: string[] = []): CliIo['scan'] {
    return async (units, options) => {
      const outcome = await fakeScan(units, options);
      for (const result of outcome.results) result.findings.push(...structuredClone(findings));
      return { ...outcome, loginFailures };
    };
  }

  function silence() {
    return {
      log: vi.spyOn(console, 'log').mockImplementation(() => undefined),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      error: vi.spyOn(console, 'error').mockImplementation(() => undefined),
    };
  }

  function localDay(daysAgo: number): string {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  it('ilk çalıştırmada yeni kritik → 1; değişiklik olmadan ikinci çalıştırmada 0 yeni → 0', async () => {
    const out = silence();
    setup();
    const scan = vi.fn<CliIo['scan']>(scanWith([critical, medium]));
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.NewCritical);
    expect(out.log.mock.calls.join(' ')).toContain(
      `Önceki çalıştırma bulunamadı (test, ${currentOs()}); bütün bulgular yeni sayıldı: 2 yeni (1 kritik), 0 devam eden, 0 çözülen, 0 gizlenen.`,
    );
    out.log.mockClear();

    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.Ok);
    const firstDir = path.basename(scan.mock.calls[0]?.[1].reportDir ?? '');
    expect(out.log.mock.calls.join(' ')).toContain(
      `Karşılaştırma (${firstDir}): 0 yeni (0 kritik), 2 devam eden, 0 çözülen, 0 gizlenen.`,
    );
    const html = readFileSync(path.join(scan.mock.calls[1]?.[1].reportDir ?? '', 'rapor.html'), 'utf8');
    expect(html).toContain(`Karşılaştırılan çalıştırma: ${firstDir}`);
    expect(html).not.toContain('data-durum="yeni"');
  });

  it('kaybolan bulgu çözülen sayılır; sadece yeni orta bulgu çıkış kodunu değiştirmez', async () => {
    const out = silence();
    setup();
    expect(await main([], dir, ioWith('yes', scanWith([critical])))).toBe(ExitCode.NewCritical);
    expect(await main([], dir, ioWith('yes', scanWith([medium])))).toBe(ExitCode.Ok);
    expect(out.log.mock.calls.join(' ')).toMatch(/Karşılaştırma \(.*\): 1 yeni \(0 kritik\), 0 devam eden, 1 çözülen, 0 gizlenen\./);
  });

  it('gizlenenler.txt\'deki kritik bulgu yeni sayılmaz → 0; rapor gerekçeyi gösterir', async () => {
    const out = silence();
    setup();
    writeFileSync(path.join(dir, 'gizlenenler.txt'), `${fingerprint(critical, homeUnit)} | ${localDay(3)} | Bilinen konsol hatası\n`);
    const scan = vi.fn<CliIo['scan']>(scanWith([critical]));
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.Ok);
    expect(out.log.mock.calls.join(' ')).toContain('0 yeni (0 kritik), 0 devam eden, 0 çözülen, 1 gizlenen.');
    const html = readFileSync(path.join(scan.mock.calls[0]?.[1].reportDir ?? '', 'rapor.html'), 'utf8');
    expect(html).toContain('data-durum="gizlenen"');
    expect(html).toContain('Bilinen konsol hatası');
  });

  it('30 günü geçen gizleme yeniden görünür (kod 1, uyarı); hatalı satır uyarıyla atlanır, tarama sürer', async () => {
    const out = silence();
    setup();
    writeFileSync(
      path.join(dir, 'gizlenenler.txt'),
      `# bilinen sorunlar\n${fingerprint(critical, homeUnit)} | ${localDay(31)} | Eski gizleme\nbozuk satır\n`,
    );
    const scan = vi.fn<CliIo['scan']>(scanWith([critical]));
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.NewCritical);
    expect(scan).toHaveBeenCalledTimes(1);
    const warnings = out.warn.mock.calls.join(' ');
    expect(warnings).toContain(`gizlenenler.txt, satır 2: gizleme 30 günü geçti (${localDay(31)}); bulgu yeniden gösteriliyor.`);
    expect(warnings).toContain('gizlenenler.txt, satır 3: satır');
    const html = readFileSync(path.join(scan.mock.calls[0]?.[1].reportDir ?? '', 'rapor.html'), 'utf8');
    expect(html).toContain('Gizleme süresi doldu');
  });

  it('canlı çalıştırma test için önceki sayılmaz', async () => {
    const out = silence();
    setup();
    const scan = vi.fn<CliIo['scan']>(scanWith([critical]));
    expect(await main(['--ortam', 'canli'], dir, ioWith('yes', scan))).toBe(ExitCode.NewCritical);
    expect(path.basename(scan.mock.calls[0]?.[1].reportDir ?? '')).toContain('-canli-');
    out.log.mockClear();
    expect(await main([], dir, ioWith('yes', scan))).toBe(ExitCode.NewCritical);
    expect(out.log.mock.calls.join(' ')).toContain(`Önceki çalıştırma bulunamadı (test, ${currentOs()})`);
  });

  it('giriş hatası yeni kritikten önce gelir → 3', async () => {
    silence();
    setup();
    expect(await main([], dir, ioWith('yes', scanWith([critical], ['seffaflik (test) girişi başarısız'])))).toBe(
      ExitCode.LoginFailed,
    );
  });
});

describe('komut satırı (uçtan uca)', () => {
  it('urller.txt olmayan klasörde 2 koduyla çıkar', () => {
    const tsxCli = path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const result = spawnSync(process.execPath, [tsxCli, path.join(projectRoot, 'src', 'cli.ts')], {
      cwd: dir,
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('urller.txt bulunamadı');
  }, 30_000);

  it('--ortam canli terminal olmadan onay alamaz ve 4 koduyla çıkar', () => {
    writeFileSync(path.join(dir, 'urller.txt'), 'https://seffaflik.epias.com.tr/home\n');
    writeFileSync(path.join(dir, 'ayarlar.yaml'), VALID_SETTINGS);
    const tsxCli = path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const result = spawnSync(
      process.execPath,
      [tsxCli, path.join(projectRoot, 'src', 'cli.ts'), '--ortam', 'canli'],
      { cwd: dir, encoding: 'utf8', input: 'e\n' },
    );
    expect(result.status).toBe(4);
    expect(result.stderr).toContain('etkileşimli bir terminal yok');
  }, 30_000);
});
