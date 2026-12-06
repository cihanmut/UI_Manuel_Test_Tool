import type { Page } from 'playwright';
import { describe, expect, it } from 'vitest';
import { CHECKS, CHECK_TIMEOUT_MS, enabledChecks, runChecks, validateDisabledChecks } from '../src/checks/index.js';
import { ConfigError } from '../src/config/configError.js';
import { parseSettings } from '../src/config/settings.js';
import type { Check, CheckContext, Finding } from '../src/types.js';

const BASE = 'urunler:\n  fixture:\n    canli: https://canli.example.com\n';

function fakeCheck(id: string, run: Check['run']): Check {
  return { id, title: id, run };
}

const finding = (checkId: string): Finding => ({ checkId, severity: 'bilgi', message: `${checkId} bulgusu.` });

const ctx: CheckContext = {
  page: {} as unknown as Page,
  unit: {
    target: { product: 'fixture', env: 'test', url: 'https://x', entry: { raw: 'https://x', line: 1, screens: 'varsayilan' } },
    viewport: { label: '1280x720', width: 1280, height: 720, scale: 1 },
    browser: 'chrome',
  },
  settings: parseSettings(BASE),
  events: { consoleErrors: [], pageErrors: [], failedRequests: [], errorResponses: [] },
};

describe('kontrol kaydı', () => {
  it("id'ler benzersiz ve kebab-case, başlıklar dolu; 'sessiz-hata', 'bozuk-metin' ve 'turkce-karakter' kayıtlı", () => {
    const ids = CHECKS.map((check) => check.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const check of CHECKS) {
      expect(check.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(check.title.trim()).not.toBe('');
    }
    expect(ids).toEqual(['sessiz-hata', 'bozuk-metin', 'turkce-karakter', 'yatay-tasma', 'kirpik-metin', 'kirik-gorsel']);
  });

  it("kapali_kontroller'deki kontrolü çıkarır, sırayı korur", () => {
    const all = [fakeCheck('a', () => Promise.resolve([])), fakeCheck('b', () => Promise.resolve([])), fakeCheck('c', () => Promise.resolve([]))];
    const settings = parseSettings(`${BASE}kapali_kontroller: [b]\n`);
    expect(enabledChecks(settings, all).map((check) => check.id)).toEqual(['a', 'c']);
    expect(enabledChecks(parseSettings(`${BASE}kapali_kontroller: [sessiz-hata]\n`)).map((c) => c.id)).not.toContain('sessiz-hata');
  });

  it("tanınmayan kontrol adında geçerli adları sayan Türkçe hata verir", () => {
    expect(() => validateDisabledChecks(parseSettings(`${BASE}kapali_kontroller: [sessiz-hata]\n`))).not.toThrow();
    const settings = parseSettings(`${BASE}kapali_kontroller: [yatay-tasmaa, sessiz-hata, yatay-tasmaa]\n`);
    let error: unknown;
    try {
      validateDisabledChecks(settings);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConfigError);
    const issues = (error as ConfigError).issues;
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toBe("'kapali_kontroller' içindeki 'yatay-tasmaa' adında kontrol yok. Geçerli adlar: sessiz-hata, bozuk-metin, turkce-karakter, yatay-tasma, kirpik-metin, kirik-gorsel.");
  });
});

describe('runChecks', () => {
  it('hata fırlatan kontrol diğerlerini durdurmaz; hatası Türkçe mesajla döner', async () => {
    const order: string[] = [];
    const checks = [
      fakeCheck('once', () => {
        order.push('once');
        return Promise.resolve([finding('once')]);
      }),
      fakeCheck('patlayan', () => {
        order.push('patlayan');
        throw new Error('beklenmedik durum\nyığın satırı');
      }),
      fakeCheck('reddeden', () => Promise.reject(new Error('söz reddedildi'))),
      fakeCheck('sonra', () => {
        order.push('sonra');
        return Promise.resolve([finding('sonra')]);
      }),
    ];
    const outcome = await runChecks(checks, ctx);
    expect(order).toEqual(['once', 'patlayan', 'sonra']);
    expect(outcome.findings.map((f) => f.checkId)).toEqual(['once', 'sonra']);
    expect(outcome.errors).toEqual([
      "'patlayan' kontrolü çalışamadı: beklenmedik durum",
      "'reddeden' kontrolü çalışamadı: söz reddedildi",
    ]);
  });

  it('süresinde bitmeyen kontrol hata sayılır, sonraki çalışır', async () => {
    const checks = [
      fakeCheck('takilan', () => new Promise<Finding[]>(() => undefined)),
      fakeCheck('sonra', () => Promise.resolve([finding('sonra')])),
    ];
    const outcome = await runChecks(checks, ctx, 50);
    expect(outcome.errors).toEqual(["'takilan' kontrolü çalışamadı: 1 saniyede bitmedi"]);
    expect(outcome.findings).toHaveLength(1);
  });

  it('kontrol başına varsayılan süre 60 saniye', () => {
    expect(CHECK_TIMEOUT_MS).toBe(60_000);
  });
});
