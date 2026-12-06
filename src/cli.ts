import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ConfigError, formatIssue, type ConfigIssue } from './config/configError.js';
import { loadSettings, SETTINGS_FILE, type Settings } from './config/settings.js';
import { effectiveParallel, findBlocked, resolveTargets } from './config/environment.js';
import { loadUrlList } from './config/urlList.js';
import { ExitCode } from './exitCodes.js';
import type { EnvName, RunUnit, UrlEntry } from './types.js';
import { askSecret, askText, askYesNo, type ConfirmResult } from './util/prompt.js';
import { LoginError, type Ask } from './auth/login.js';
import { validateDisabledChecks } from './checks/index.js';
import { compareRuns, countNewCritical, findPreviousResult } from './report/compare.js';
import { summarize, writeReport } from './report/html.js';
import { writeRunResult } from './report/result.js';
import { loadSuppressions } from './report/suppressions.js';
import { launchInstalled, NoBrowserError } from './runner/browsers.js';
import { buildPlan, validateEdgeViewports } from './runner/plan.js';
import { runAll, type RunOptions, type RunOutcome } from './runner/run.js';
import { pageLabel } from './runner/steps.js';
import { openFile } from './util/openFile.js';
import { currentOs, reportDirName } from './util/platform.js';

export const URL_LIST_FILE = 'urller.txt';
export const REPORTS_DIR = 'raporlar';

export interface CliOptions {
  env: EnvName;
  fast: boolean;
  grep?: string;
  headed: boolean;
  resetSession: boolean;
}

export class CliError extends Error {}

const VALID_OPTIONS = '--ortam, --hizli, --grep, --gorunur, --oturumu-sifirla';

function quotedPart(message: string): string {
  const match = /'([^']+)'/.exec(message);
  return match?.[1] ?? '';
}

export function parseCliArgs(argv: string[]): CliOptions {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        ortam: { type: 'string' },
        hizli: { type: 'boolean', default: false },
        grep: { type: 'string' },
        gorunur: { type: 'boolean', default: false },
        'oturumu-sifirla': { type: 'boolean', default: false },
      },
    }));
  } catch (error) {
    const code = (error as { code?: string }).code;
    const message = error instanceof Error ? error.message : String(error);
    if (code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
      throw new CliError(
        `Bilinmeyen seçenek: ${quotedPart(message)}. Geçerli seçenekler: ${VALID_OPTIONS}.`,
      );
    }
    if (code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL') {
      throw new CliError(
        `Beklenmeyen argüman: ${quotedPart(message)}. Seçenekler "--" ile başlamalı; geçerli seçenekler: ${VALID_OPTIONS}.`,
      );
    }
    if (code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
      throw new CliError(
        'Bir seçeneğin değeri eksik ya da hatalı. Örnek kullanım: --ortam canli, --grep fiyat.',
      );
    }
    throw new CliError(`Argümanlar okunamadı. Geçerli seçenekler: ${VALID_OPTIONS}.`);
  }

  const env = values.ortam ?? 'test';
  if (env !== 'test' && env !== 'canli') {
    throw new CliError(`--ortam değeri '${env}' geçersiz. 'test' ya da 'canli' yazın.`);
  }

  return {
    env,
    fast: values.hizli,
    grep: values.grep,
    headed: values.gorunur,
    resetSession: values['oturumu-sifirla'],
  };
}

/** Dış dünyayla etkileşim; testlerde sahtesi verilir. */
export interface CliIo {
  confirm(question: string): Promise<ConfirmResult>;
  /** Kullanıcı adı gibi görünür bir değer sorar; terminal yoksa `undefined`. */
  ask: Ask;
  /** Şifreyi gizli sorar; terminal yoksa `undefined`. */
  askSecret: Ask;
  /** Birimleri tarayıcıda çalıştırır; testlerde tarayıcı açmayan sahtesi verilir. */
  scan(units: RunUnit[], options: RunOptions): Promise<RunOutcome>;
  /** rapor.html'i varsayılan tarayıcıda açar; testlerde sahtesi verilir. */
  openReport(file: string): Promise<void>;
}

const defaultIo: CliIo = { confirm: askYesNo, ask: askText, askSecret, scan: runAll, openReport: openFile };

/** Aynı dakikada ikinci çalıştırma önceki klasörün üzerine yazmasın: `-2`, `-3` eklenir. */
function uniqueDir(base: string): string {
  let candidate = base;
  for (let i = 2; existsSync(candidate); i++) candidate = `${base}-${i}`;
  return candidate;
}

export async function main(argv: string[], cwd: string, io: CliIo = defaultIo): Promise<number> {
  let options: CliOptions;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    if (error instanceof CliError) {
      console.error(`Hata: ${error.message}`);
      return ExitCode.ConfigError;
    }
    throw error;
  }

  const urlListPath = path.join(cwd, URL_LIST_FILE);
  if (!existsSync(urlListPath)) {
    console.error(
      `Hata: ${URL_LIST_FILE} bulunamadı (${urlListPath}). Proje klasöründe ${URL_LIST_FILE} dosyası oluşturup taranacak adresleri her satıra bir tane olacak şekilde yazın.`,
    );
    return ExitCode.ConfigError;
  }

  const settingsPath = path.join(cwd, SETTINGS_FILE);
  if (!existsSync(settingsPath)) {
    console.error(
      `Hata: ${SETTINGS_FILE} bulunamadı (${settingsPath}). Proje klasöründe ${SETTINGS_FILE} oluşturup en az 'urunler' bölümünü yazın (biçim: docs/SPEC.md > Arayüz sözleşmeleri > ayarlar.yaml).`,
    );
    return ExitCode.ConfigError;
  }

  // İki dosyanın hataları birlikte gösterilir; kullanıcı hepsini tek seferde düzeltebilir.
  const issues: ConfigIssue[] = [];
  let settings: Settings | undefined;
  let entries: UrlEntry[] = [];
  try {
    settings = loadSettings(settingsPath);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    issues.push(...error.issues);
  }
  try {
    entries = loadUrlList(urlListPath);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    issues.push(...error.issues);
  }
  if (issues.length > 0 || settings === undefined) {
    for (const issue of issues) console.error(`Hata: ${formatIssue(issue)}`);
    return ExitCode.ConfigError;
  }

  const env = options.env;
  let resolved;
  try {
    resolved = resolveTargets(entries, settings, env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    for (const issue of error.issues) console.error(`Hata: ${formatIssue(issue)}`);
    return ExitCode.ConfigError;
  }
  const { targets, warnings } = resolved;
  for (const warning of warnings) console.warn(`Uyarı: ${warning}`);

  if (targets.length === 0) {
    console.error(
      `Hata: taranacak adres kalmadı; ${URL_LIST_FILE}'deki bütün adresler atlandı. Yukarıdaki uyarılarda adı geçen ürünlerin test adresini ${SETTINGS_FILE} dosyasına yazın.`,
    );
    return ExitCode.ConfigError;
  }

  // Değişmez kural 3: engelli adres varsa onay bile sorulmadan durulur.
  const blocked = findBlocked(entries, targets, settings.blockedUrls);
  if (blocked.length > 0) {
    console.error(`Hata: ${URL_LIST_FILE}'de engelli adresler var; tarama başlatılmadı.`);
    for (const hit of blocked) {
      console.error(`  ${URL_LIST_FILE}, satır ${hit.line}: ${hit.url} ('${hit.pattern}' ile eşleşti)`);
    }
    console.error(
      `Bu satırları ${URL_LIST_FILE}'den çıkarın ya da gerçekten taranmaları gerekiyorsa ${SETTINGS_FILE} dosyasındaki 'engelli_adresler' listesini düzeltin.`,
    );
    return ExitCode.Aborted;
  }

  try {
    validateEdgeViewports(settings);
    validateDisabledChecks(settings);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    for (const issue of error.issues) console.error(`Hata: ${formatIssue(issue)}`);
    return ExitCode.ConfigError;
  }

  const units = buildPlan(targets, settings, { fast: options.fast, grep: options.grep });
  if (units.length === 0) {
    console.error(
      `Hata: --grep '${options.grep ?? ''}' ile eşleşen adres yok. Aranan metin ${URL_LIST_FILE}'deki ya da ortama çevrilmiş adreste geçmeli (büyük-küçük harf fark etmez); metni düzeltin ya da --grep'i kaldırın.`,
    );
    return ExitCode.ConfigError;
  }

  const limited = effectiveParallel(settings, env);
  const parallel = options.headed ? 1 : limited.parallel;
  if (limited.note !== undefined) console.log(limited.note);

  const pageCount = new Set(units.map((unit) => unit.target)).size;
  if (env === 'canli') {
    const products = [...new Set(units.map((unit) => unit.target.product))].join(', ');
    const answer = await io.confirm(
      `CANLI ortamda ${pageCount} adres taranacak (ürünler: ${products}), paralellik ${parallel}. Devam edilsin mi?`,
    );
    if (answer === 'unavailable') {
      console.error(
        "Hata: canlı ortam onayı alınamadı çünkü etkileşimli bir terminal yok. Canlı taramayı 'npm run denetle -- --ortam canli' ile bir terminalden ya da denetle-canli başlatıcısıyla çalıştırın.",
      );
      return ExitCode.Aborted;
    }
    if (answer === 'no') {
      console.error('İptal edildi: canlı ortam taranmadı.');
      return ExitCode.Aborted;
    }
  }

  // gizlenenler.txt tarama başlamadan okunur; hatalı satır uyarıyla atlanır, tarama sürer.
  const suppressions = loadSuppressions(cwd, new Date());
  for (const warning of suppressions.warnings) console.warn(`Uyarı: ${warning}`);

  const reportDir = uniqueDir(path.join(cwd, REPORTS_DIR, reportDirName(new Date(), env, currentOs())));
  const summary = `Ortam: ${env}, ${pageCount} adres, paralellik ${parallel}, ${units.length} birim (adres × ekran × tarayıcı).`;

  const startedAt = new Date().toISOString();
  let outcome: RunOutcome;
  try {
    outcome = await io.scan(units, {
      settings,
      parallel,
      headed: options.headed,
      reportDir,
      auth: {
        cwd,
        resetSession: options.resetSession,
        ask: io.ask,
        askSecret: io.askSecret,
        launcher: launchInstalled,
        onInfo: (message) => console.log(message),
      },
      onScanStart: () => console.log(summary),
      onUnitDone: (result, done, total) => {
        const { viewport, browser } = result.unit;
        const status = result.error === undefined ? 'tamam' : 'HATA';
        console.log(`[${done}/${total}] ${status} ${pageLabel(result.unit)} ${viewport.label} ${browser}`);
      },
    });
  } catch (error) {
    if (error instanceof LoginError) {
      console.error(`Hata: ${error.message}`);
      return ExitCode.LoginFailed;
    }
    if (!(error instanceof NoBrowserError)) throw error;
    console.error(`Hata: ${error.message}`);
    return ExitCode.ConfigError;
  }

  const os = currentOs();
  const result = { startedAt, finishedAt: new Date().toISOString(), env, os, units: outcome.results };
  // Önceki çalıştırma bu sonuc.json yazılmadan bulunur; aynı ortam ve işletim sistemi şartı findPreviousResult'ta.
  const lookup = findPreviousResult(path.join(cwd, REPORTS_DIR), env, os, reportDir);
  for (const warning of lookup.warnings) console.warn(`Uyarı: ${warning}`);
  const comparison = compareRuns(result, lookup.previous, suppressions);
  writeRunResult(reportDir, result);
  const reportFile = writeReport(reportDir, result, comparison);
  for (const warning of outcome.warnings) console.warn(`Uyarı: ${warning}`);
  const failed = outcome.results.filter((result) => result.error !== undefined);
  for (const result of failed) {
    const { viewport, browser } = result.unit;
    console.error(`Hata: ${pageLabel(result.unit)} (${viewport.label}, ${browser}): ${result.error ?? ''}`);
  }
  const findingCount = outcome.results.reduce((sum, result) => sum + result.findings.length, 0);
  console.log(
    `Bitti: ${outcome.results.length} birim çalıştı, ${failed.length} hatalı${outcome.skipped > 0 ? `, ${outcome.skipped} atlandı` : ''}, ${findingCount} bulgu. Rapor: ${reportFile}`,
  );
  const counts = summarize(result, comparison);
  const newCritical = countNewCritical(result, comparison);
  const tally = `${counts.newFindings} yeni (${newCritical} kritik), ${counts.ongoing} devam eden, ${counts.resolved} çözülen, ${counts.suppressed} gizlenen.`;
  console.log(
    lookup.previous === undefined
      ? `Önceki çalıştırma bulunamadı (${env}, ${os}); bütün bulgular yeni sayıldı: ${tally}`
      : `Karşılaştırma (${lookup.previous.dirName}): ${tally}`,
  );
  try {
    await io.openReport(reportFile);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`Uyarı: rapor tarayıcıda açılamadı (${reason}). Raporu elle açın: ${reportFile}`);
  }
  if (outcome.loginFailures.length > 0) {
    for (const message of outcome.loginFailures) console.error(`Hata: ${message}`);
    return ExitCode.LoginFailed;
  }
  return newCritical > 0 ? ExitCode.NewCritical : ExitCode.Ok;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(path.resolve(entry)).href) {
  process.exitCode = await main(process.argv.slice(2), process.cwd());
}
