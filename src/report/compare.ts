// Önceki çalıştırmayla karşılaştırma (İP-13): aynı ortam ve işletim sisteminin son `sonuc.json`'u bulunur,
// bulgular parmak iziyle eşlenir (yeni / devam eden / gizlenen) ve ortak birimlerde çözülenler sayılır.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { EnvName, RunResult } from '../types.js';
import type { OsName } from '../util/platform.js';
import { fingerprint, unitKey } from './fingerprint.js';
import type { FindingStatus, ReportComparison } from './html.js';
import { RESULT_FILE } from './result.js';
import type { Suppressions } from './suppressions.js';

/** Önceki `sonuc.json`'dan karşılaştırma için gereken alanlar; fazlası ve eksik eski alanlar sorun olmaz. */
const previousSchema = z.object({
  startedAt: z.string(),
  env: z.enum(['test', 'canli']),
  os: z.enum(['windows', 'macos']),
  units: z.array(
    z.object({
      unit: z.object({
        target: z.object({ product: z.string(), url: z.url() }),
        viewport: z.object({ label: z.string() }),
        browser: z.string(),
        stage: z.object({ label: z.string() }).optional(),
      }),
      findings: z.array(
        z.object({
          checkId: z.string(),
          selector: z.string().optional(),
          details: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
        }),
      ),
      error: z.string().optional(),
    }),
  ),
});

export type PreviousResult = z.infer<typeof previousSchema>;

export interface PreviousRun {
  /** Rapor klasörünün adı, ör. `2026-12-04_0830-test-macos`. */
  dirName: string;
  result: PreviousResult;
}

export interface PreviousLookup {
  previous?: PreviousRun;
  warnings: string[];
}

/**
 * `reportsDir` altında ortamı ve işletim sistemi aynı olan, `startedAt`'ı en yeni `sonuc.json`'u bulur.
 * Klasör adı (`…-<ortam>-<sistem>[-N]`) ön eleme içindir; dosyadaki `env` ve `os` de aynı olmalıdır.
 * `excludeDir` (bu çalıştırmanın klasörü) alınmaz. Okunamayan dosya uyarıyla atlanır.
 */
export function findPreviousResult(reportsDir: string, env: EnvName, os: OsName, excludeDir?: string): PreviousLookup {
  const warnings: string[] = [];
  if (!existsSync(reportsDir)) return { warnings };
  const namePattern = new RegExp(`-${env}-${os}(-\\d+)?$`);
  const exclude = excludeDir === undefined ? undefined : path.resolve(excludeDir);
  let best: PreviousRun | undefined;
  for (const entry of readdirSync(reportsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !namePattern.test(entry.name)) continue;
    const dir = path.join(reportsDir, entry.name);
    if (path.resolve(dir) === exclude) continue;
    const file = path.join(dir, RESULT_FILE);
    if (!existsSync(file)) continue;
    let result: PreviousResult;
    try {
      result = previousSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      warnings.push(
        `${path.join(path.basename(reportsDir), entry.name, RESULT_FILE)} okunamadı (bozuk ya da eksik); karşılaştırmada atlandı. Bu klasöre ihtiyaç yoksa silin.`,
      );
      continue;
    }
    if (result.env !== env || result.os !== os) continue;
    if (best === undefined || Date.parse(result.startedAt) > Date.parse(best.result.startedAt)) {
      best = { dirName: entry.name, result };
    }
  }
  return { previous: best, warnings };
}

/**
 * Saf karşılaştırma. Durum: geçerli gizleme → `gizlenen`; önceki çalıştırmada aynı iz varsa → `devam-eden`;
 * yoksa `yeni`. Çözülen: önceki bulgunun birimi bu çalıştırmada hatasız tarandıysa ve izi artık yoksa.
 */
export function compareRuns(current: RunResult, previous: PreviousRun | undefined, suppressions: Suppressions): ReportComparison {
  const previousPrints = new Set<string>();
  for (const unit of previous?.result.units ?? []) {
    for (const finding of unit.findings) previousPrints.add(fingerprint(finding, unit.unit));
  }

  const statuses = new Map<string, FindingStatus>();
  const currentPrints = new Set<string>();
  const cleanUnits = new Set<string>();
  for (const unit of current.units) {
    if (unit.error === undefined) cleanUnits.add(unitKey(unit.unit));
    for (const finding of unit.findings) {
      const print = fingerprint(finding, unit.unit);
      currentPrints.add(print);
      const status: FindingStatus = suppressions.active.has(print)
        ? 'gizlenen'
        : previousPrints.has(print)
          ? 'devam-eden'
          : 'yeni';
      statuses.set(print, status);
    }
  }

  const resolvedPrints = new Set<string>();
  for (const unit of previous?.result.units ?? []) {
    if (!cleanUnits.has(unitKey(unit.unit))) continue;
    for (const finding of unit.findings) {
      const print = fingerprint(finding, unit.unit);
      if (!currentPrints.has(print)) resolvedPrints.add(print);
    }
  }

  return {
    statuses,
    resolved: resolvedPrints.size,
    suppressed: suppressions.active,
    expired: suppressions.expired,
    previous: previous?.dirName,
  };
}

/** Gizlenmemiş, yeni ve kritik bulgu sayısı. */
export function countNewCritical(result: RunResult, comparison: ReportComparison): number {
  let count = 0;
  for (const unit of result.units) {
    for (const finding of unit.findings) {
      const status = comparison.statuses.get(fingerprint(finding, unit.unit)) ?? 'yeni';
      if (finding.severity === 'kritik' && status === 'yeni') count++;
    }
  }
  return count;
}

/** Çıkış kodu 1'in koşulu: gizlenmemiş, yeni ve kritik en az bir bulgu. */
export function hasNewCritical(result: RunResult, comparison: ReportComparison): boolean {
  return countNewCritical(result, comparison) > 0;
}
