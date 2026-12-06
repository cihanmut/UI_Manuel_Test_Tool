import { ConfigError } from '../config/configError.js';
import { SETTINGS_FILE, type Settings } from '../config/settings.js';
import type { Check, CheckContext, Finding } from '../types.js';
import { bozukMetin } from './bozuk-metin.js';
import { kirikGorsel } from './kirik-gorsel.js';
import { kirpikMetin } from './kirpik-metin.js';
import { sessizHata } from './sessiz-hata.js';
import { turkceKarakter } from './turkce-karakter.js';
import { yatayTasma } from './yatay-tasma.js';

/**
 * Kayıtlı kontroller, çalışma sırasıyla. Yeni kontrol: `src/checks/<id>.ts` dosyası ve
 * bu listeye bir satır (docs/SPEC.md > İP-06).
 */
export const CHECKS: readonly Check[] = [
  sessizHata,
  bozukMetin,
  turkceKarakter,
  yatayTasma,
  kirpikMetin,
  kirikGorsel,
];

/** Bir kontrolün bitmesi için en fazla süre; aşılırsa kontrol hata vermiş sayılır. */
export const CHECK_TIMEOUT_MS = 60_000;

/** `kapali_kontroller`'de olmayan kontroller. */
export function enabledChecks(settings: Settings, all: readonly Check[] = CHECKS): Check[] {
  const disabled = new Set(settings.disabledChecks);
  return all.filter((check) => !disabled.has(check.id));
}

/** `kapali_kontroller`'deki her ad kayıtlı bir kontrol olmalı; değilse `ConfigError` (kod 2). */
export function validateDisabledChecks(settings: Settings, all: readonly Check[] = CHECKS): void {
  const known = new Set(all.map((check) => check.id));
  const unknown = [...new Set(settings.disabledChecks)].filter((id) => !known.has(id));
  if (unknown.length === 0) return;
  const valid = all.map((check) => check.id).join(', ');
  throw new ConfigError(
    unknown.map((id) => ({
      file: SETTINGS_FILE,
      message: `'kapali_kontroller' içindeki '${id}' adında kontrol yok. Geçerli adlar: ${valid}.`,
    })),
  );
}

export interface ChecksOutcome {
  findings: Finding[];
  /** Çalışamayan kontrollerin Türkçe hata mesajları. */
  errors: string[];
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${Math.max(1, Math.round(timeoutMs / 1000))} saniyede bitmedi`)),
      timeoutMs,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Kontrolleri sırayla çalıştırır. Hata fırlatan ya da süresinde bitmeyen kontrol diğerlerini
 * durdurmaz; hatası `errors`'a yazılır.
 */
export async function runChecks(
  checks: readonly Check[],
  ctx: CheckContext,
  timeoutMs: number = CHECK_TIMEOUT_MS,
): Promise<ChecksOutcome> {
  const findings: Finding[] = [];
  const errors: string[] = [];
  for (const check of checks) {
    try {
      findings.push(...(await withTimeout(Promise.resolve().then(() => check.run(ctx)), timeoutMs)));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`'${check.id}' kontrolü çalışamadı: ${message.split('\n')[0] ?? message}`);
    }
  }
  return { findings, errors };
}
