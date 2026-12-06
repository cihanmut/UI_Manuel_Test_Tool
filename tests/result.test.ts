import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RESULT_FILE, writeRunResult } from '../src/report/result.js';
import type { RunResult } from '../src/types.js';
import { currentOs } from '../src/util/platform.js';
import { runResultSchema } from './helpers/runResultSchema.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'ui-denetci-sonuc-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('writeRunResult', () => {
  it("sonuc.json RunResult'a uyuyor ve işletim sistemini içeriyor", () => {
    const result: RunResult = {
      startedAt: new Date('2026-12-04T08:30:00Z').toISOString(),
      finishedAt: new Date('2026-12-04T08:33:12Z').toISOString(),
      env: 'test',
      os: currentOs(),
      units: [
        {
          unit: {
            target: {
              product: 'seffaflik',
              env: 'test',
              url: 'https://test.example.com/home',
              entry: { raw: 'https://seffaflik.epias.com.tr/home', line: 2, screens: 'tumu', ready: '#app' },
            },
            viewport: { label: '1536x864@1.25', width: 1536, height: 864, scale: 1.25 },
            browser: 'chrome',
          },
          findings: [
            {
              checkId: 'ornek-kontrol',
              severity: 'bilgi',
              message: "Örnek bulgu: 'üst'.",
              selector: '[data-ornek="üst"]',
              box: { x: 1, y: 2, width: 3, height: 4 },
              details: { adet: 1, not: 'çğıöşü' },
            },
          ],
          screenshot: 'ekranlar/001-seffaflik-home-1536x864_1.25-chrome.png',
          durationMs: 1234,
        },
        {
          unit: {
            target: { product: 'seffaflik', env: 'test', url: 'https://test.example.com/x', entry: { raw: 'https://test.example.com/x', line: 3, screens: 'varsayilan' } },
            viewport: { label: '1280x720', width: 1280, height: 720, scale: 1 },
            browser: 'msedge',
          },
          findings: [],
          screenshot: '',
          durationMs: 10,
          error: "'sessiz-hata' kontrolü çalışamadı: x",
        },
      ],
    };
    const file = writeRunResult(path.join(dir, 'yeni', 'klasor'), result);
    expect(path.basename(file)).toBe(RESULT_FILE);

    const parsed = runResultSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    expect(parsed).toEqual(result);
    expect(parsed.os).toBe(process.platform === 'win32' ? 'windows' : 'macos');
  });

  it('şemaya uymayan sonucu şema reddeder (şemanın kendisinin testi)', () => {
    expect(runResultSchema.safeParse({ startedAt: 'dün', env: 'prod', os: 'linux', units: [] }).success).toBe(false);
  });
});
