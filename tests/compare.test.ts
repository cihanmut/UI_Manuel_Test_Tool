// İP-13: önceki çalıştırmayı bulma (aynı ortam ve işletim sistemi) ve bulgu durumları.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compareRuns, countNewCritical, findPreviousResult, hasNewCritical, type PreviousRun } from '../src/report/compare.js';
import { fingerprint } from '../src/report/fingerprint.js';
import { NO_SUPPRESSIONS, type Suppressions } from '../src/report/suppressions.js';
import type { Finding, RunResult, RunUnit, UnitResult } from '../src/types.js';

function unitOf(url: string, label = '1920x1080', browser: RunUnit['browser'] = 'chrome'): RunUnit {
  return {
    target: { product: 'seffaflik', env: 'test', url, entry: { raw: url, line: 1, screens: 'varsayilan' } },
    viewport: { label, width: 1920, height: 1080, scale: 1 },
    browser,
  };
}

const HOME = 'https://test.example.com/home';
const PRICE = 'https://test.example.com/fiyat';

const critical: Finding = {
  checkId: 'sessiz-hata',
  severity: 'kritik',
  message: 'Konsolda hata var: x.',
  details: { tur: 'konsol', anahtar: 'konsol x', tekrar: 1 },
};
const medium: Finding = { checkId: 'yatay-tasma', severity: 'orta', message: 'Taşma.', selector: '#genis' };
const minor: Finding = { checkId: 'kirpik-metin', severity: 'bilgi', message: 'Kırpık.', selector: 'th' };

function run(units: UnitResult[], env: RunResult['env'] = 'test', os: RunResult['os'] = 'macos', startedAt = '2026-12-05T08:30:00.000Z'): RunResult {
  return { startedAt, finishedAt: startedAt, env, os, units: structuredClone(units) };
}

function unitResult(unit: RunUnit, findings: Finding[], error?: string): UnitResult {
  return { unit, findings, screenshot: '', durationMs: 1, ...(error === undefined ? {} : { error }) };
}

function asPrevious(result: RunResult, dirName = '2026-12-04_0830-test-macos'): PreviousRun {
  return { dirName, result };
}

function suppress(print: string): Suppressions {
  return { active: new Map([[print, { date: '2026-12-01', reason: 'bilinen', line: 1 }]]), expired: new Map(), warnings: [] };
}

describe('compareRuns', () => {
  it('önceki çalıştırma yoksa hepsi yeni, çözülen 0', () => {
    const current = run([unitResult(unitOf(HOME), [critical, medium])]);
    const comparison = compareRuns(current, undefined, NO_SUPPRESSIONS);
    expect([...comparison.statuses.values()]).toEqual(['yeni', 'yeni']);
    expect(comparison.resolved).toBe(0);
    expect(comparison.previous).toBeUndefined();
    expect(hasNewCritical(current, comparison)).toBe(true);
  });

  it('değişiklik olmadan ikinci çalıştırma: 0 yeni, hepsi devam eden, çözülen 0', () => {
    const units = [unitResult(unitOf(HOME), [critical, medium]), unitResult(unitOf(PRICE), [minor])];
    const comparison = compareRuns(run(units), asPrevious(run(units)), NO_SUPPRESSIONS);
    expect([...comparison.statuses.values()]).toEqual(['devam-eden', 'devam-eden', 'devam-eden']);
    expect(comparison.resolved).toBe(0);
    expect(comparison.previous).toBe('2026-12-04_0830-test-macos');
    expect(countNewCritical(run(units), comparison)).toBe(0);
  });

  it('yeni bulgu yeni, kaybolan bulgu çözülen; çözülen sadece hatasız taranan ortak birimlerde sayılır', () => {
    const previous = run([
      unitResult(unitOf(HOME), [critical, medium]),
      unitResult(unitOf(PRICE), [minor]),
      unitResult(unitOf(HOME, '1366x768'), [medium]),
    ]);
    const current = run([
      // HOME 1920: medium kayboldu (çözülen), minor eklendi (yeni)
      unitResult(unitOf(HOME), [critical, minor]),
      // PRICE bu sefer hatalı: önceki bulgusu çözülmüş sayılmaz
      unitResult(unitOf(PRICE), [], 'Sayfa açılamadı.'),
      // HOME 1366 bu çalıştırmada hiç taranmadı (--grep / --hizli): çözülen sayılmaz
    ]);
    const comparison = compareRuns(current, asPrevious(previous), NO_SUPPRESSIONS);
    const [home] = current.units;
    if (home === undefined) throw new Error('birim yok');
    expect(comparison.statuses.get(fingerprint(critical, home.unit))).toBe('devam-eden');
    expect(comparison.statuses.get(fingerprint(minor, home.unit))).toBe('yeni');
    expect(comparison.resolved).toBe(1);
  });

  it('başka tarayıcı ya da ekrandaki aynı bulgu yeni sayılır', () => {
    const previous = run([unitResult(unitOf(HOME), [critical])]);
    const current = run([unitResult(unitOf(HOME, '1920x1080', 'msedge'), [critical])]);
    expect([...compareRuns(current, asPrevious(previous), NO_SUPPRESSIONS).statuses.values()]).toEqual(['yeni']);
  });

  it('gizlenen iz önceki çalıştırma olmasa da gizlenen olur; yeni kritik sayılmaz', () => {
    const current = run([unitResult(unitOf(HOME), [critical, medium])]);
    const [home] = current.units;
    if (home === undefined) throw new Error('birim yok');
    const comparison = compareRuns(current, undefined, suppress(fingerprint(critical, home.unit)));
    expect(comparison.statuses.get(fingerprint(critical, home.unit))).toBe('gizlenen');
    expect(comparison.statuses.get(fingerprint(medium, home.unit))).toBe('yeni');
    expect(comparison.suppressed?.size).toBe(1);
    expect(hasNewCritical(current, comparison)).toBe(false);
  });

  it('süresi dolmuş gizleme gizlemez: durum önceki çalıştırmaya göre belirlenir', () => {
    const units = [unitResult(unitOf(HOME), [critical])];
    const [home] = units;
    if (home === undefined) throw new Error('birim yok');
    const print = fingerprint(critical, home.unit);
    const expired: Suppressions = { active: new Map(), expired: new Map([[print, { date: '2026-10-01', reason: 'eski', line: 1 }]]), warnings: [] };
    expect(compareRuns(run(units), undefined, expired).statuses.get(print)).toBe('yeni');
    const ongoing = compareRuns(run(units), asPrevious(run(units)), expired);
    expect(ongoing.statuses.get(print)).toBe('devam-eden');
    expect(ongoing.expired?.get(print)?.date).toBe('2026-10-01');
  });

  it('yeni kritik yoksa (sadece yeni orta ya da devam eden kritik) çıkış koşulu yok', () => {
    const previous = run([unitResult(unitOf(HOME), [critical])]);
    const current = run([unitResult(unitOf(HOME), [critical, medium])]);
    const comparison = compareRuns(current, asPrevious(previous), NO_SUPPRESSIONS);
    expect(countNewCritical(current, comparison)).toBe(0);
    expect(hasNewCritical(current, comparison)).toBe(false);
  });
});

describe('findPreviousResult', () => {
  let reportsDir: string;

  beforeEach(() => {
    reportsDir = path.join(mkdtempSync(path.join(tmpdir(), 'ui-denetci-onceki-')), 'raporlar');
    mkdirSync(reportsDir);
  });

  afterEach(() => {
    rmSync(path.dirname(reportsDir), { recursive: true, force: true });
  });

  function save(dirName: string, content: RunResult | string): string {
    const dir = path.join(reportsDir, dirName);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'sonuc.json'), typeof content === 'string' ? content : JSON.stringify(content));
    return dir;
  }

  const units = [unitResult(unitOf(HOME), [critical])];

  it('raporlar klasörü yoksa ya da boşsa önceki yok', () => {
    expect(findPreviousResult(path.join(reportsDir, 'yok'), 'test', 'macos')).toEqual({ warnings: [] });
    expect(findPreviousResult(reportsDir, 'test', 'macos').previous).toBeUndefined();
  });

  it('aynı ortam ve işletim sisteminin en yeni sonucunu seçer; canlı, başka sistem ve bu çalıştırmanın klasörü alınmaz', () => {
    save('2026-12-03_0830-test-macos', run(units, 'test', 'macos', '2026-12-03T08:30:00.000Z'));
    save('2026-12-04_0830-test-macos', run(units, 'test', 'macos', '2026-12-04T08:30:00.000Z'));
    save('2026-12-04_0830-test-macos-2', run(units, 'test', 'macos', '2026-12-04T08:30:40.000Z'));
    save('2026-12-05_0900-canli-macos', run(units, 'canli', 'macos', '2026-12-05T09:00:00.000Z'));
    save('2026-12-05_0910-test-windows', run(units, 'test', 'windows', '2026-12-05T09:10:00.000Z'));
    // Klasör adı test ama içerik canlı: içerik de denetlenir
    save('2026-12-05_0920-test-macos', run(units, 'canli', 'macos', '2026-12-05T09:20:00.000Z'));
    const current = save('2026-12-05_0930-test-macos', run(units, 'test', 'macos', '2026-12-05T09:30:00.000Z'));

    const lookup = findPreviousResult(reportsDir, 'test', 'macos', current);
    expect(lookup.warnings).toEqual([]);
    expect(lookup.previous?.dirName).toBe('2026-12-04_0830-test-macos-2');
    expect(findPreviousResult(reportsDir, 'canli', 'macos', current).previous?.dirName).toBe('2026-12-05_0900-canli-macos');
    expect(findPreviousResult(reportsDir, 'test', 'windows', current).previous?.dirName).toBe('2026-12-05_0910-test-windows');
  });

  it('adımlı ekranın bulgusu kaydedilip okunan önceki sonuçla eşleşir: ikinci çalıştırmada 0 yeni (İP-22)', () => {
    const staged: RunUnit = { ...unitOf(HOME), stage: { index: 1, label: 'Detay' } };
    const stagedUnits = [unitResult(unitOf(HOME), [medium]), unitResult(staged, [critical])];
    save('2026-12-04_0830-test-macos', run(stagedUnits));
    const lookup = findPreviousResult(reportsDir, 'test', 'macos');
    expect(lookup.previous).toBeDefined();
    const comparison = compareRuns(run(stagedUnits), lookup.previous, NO_SUPPRESSIONS);
    expect([...comparison.statuses.values()]).toEqual(['devam-eden', 'devam-eden']);
    // Aynı bulgu adımsız ekranda yeni sayılır: kimlikler ayrı
    const moved = compareRuns(run([unitResult(unitOf(HOME), [critical])]), lookup.previous, NO_SUPPRESSIONS);
    expect([...moved.statuses.values()]).toEqual(['yeni']);
  });

  it('bozuk sonuc.json uyarıyla atlanır, bir öncekine bakılır; finishedAt olmayan eski dosya okunur', () => {
    const old = run(units, 'test', 'macos', '2026-12-03T08:30:00.000Z');
    const withoutFinish: Record<string, unknown> = { ...old };
    delete withoutFinish.finishedAt;
    save('2026-12-03_0830-test-macos', JSON.stringify(withoutFinish));
    save('2026-12-04_0830-test-macos', '{ bozuk');
    const lookup = findPreviousResult(reportsDir, 'test', 'macos');
    expect(lookup.previous?.dirName).toBe('2026-12-03_0830-test-macos');
    expect(lookup.warnings).toEqual([
      `${path.join('raporlar', '2026-12-04_0830-test-macos', 'sonuc.json')} okunamadı (bozuk ya da eksik); karşılaştırmada atlandı. Bu klasöre ihtiyaç yoksa silin.`,
    ]);
  });
});
