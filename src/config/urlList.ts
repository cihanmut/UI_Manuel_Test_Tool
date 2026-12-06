import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseStep } from '../runner/steps.js';
import type { PageStep, UrlEntry } from '../types.js';
import { ConfigError, isHttpUrl, type ConfigIssue } from './configError.js';

const KNOWN_KEYS = ['ready', 'ekran', 'adim', 'bekle'] as const;
/** Birden fazla yazılabilen, sırası önemli anahtarlar (İP-22). */
const REPEATABLE_KEYS: readonly KnownKey[] = ['adim', 'bekle'];
type KnownKey = (typeof KNOWN_KEYS)[number];

function isKnownKey(key: string): key is KnownKey {
  return (KNOWN_KEYS as readonly string[]).includes(key);
}

/**
 * urller.txt içeriğini ayrıştırır. Satır biçimi: `<URL> [| anahtar: değer] ...`. `adim` ve `bekle`
 * tekrar yazılabilir ve sırası korunur; `bekle` hemen önceki `adim`e aittir (İP-22).
 * `UrlEntry.raw` satırda yazılan adrestir; ortama çevirme İP-03'te yapılır.
 * Bütün hatalar toplanıp tek bir ConfigError ile fırlatılır.
 */
export function parseUrlList(text: string, fileName = 'urller.txt'): UrlEntry[] {
  const issues: ConfigIssue[] = [];
  const entries: UrlEntry[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);

  lines.forEach((rawLine, index) => {
    const line = index + 1;
    const trimmed = rawLine.trim();
    if (trimmed === '' || trimmed.startsWith('#')) return;

    const fail = (message: string): void => {
      issues.push({ file: fileName, line, message });
    };

    const [urlPart = '', ...optionParts] = trimmed.split('|').map((part) => part.trim());
    let valid = true;

    if (!isHttpUrl(urlPart)) {
      fail(`'${urlPart}' geçerli bir adres değil. Adres http:// ya da https:// ile başlamalı.`);
      valid = false;
    }

    const entry: UrlEntry = { raw: urlPart, line, screens: 'varsayilan' };
    const seen = new Set<string>();
    const steps: PageStep[] = [];
    let previousKey: string | undefined;

    for (const part of optionParts) {
      if (part === '') continue;
      const colon = part.indexOf(':');
      if (colon === -1) {
        fail(`'${part}' "anahtar: değer" biçiminde değil. Örnek: | ready: table tbody tr`);
        valid = false;
        continue;
      }
      const key = part.slice(0, colon).trim();
      const value = part.slice(colon + 1).trim();
      const afterKey = previousKey;
      previousKey = key;

      if (!isKnownKey(key)) {
        fail(`bilinmeyen anahtar '${key}'. Geçerli anahtarlar: ${KNOWN_KEYS.join(', ')}.`);
        valid = false;
        continue;
      }
      if (seen.has(key) && !REPEATABLE_KEYS.includes(key)) {
        fail(`'${key}' anahtarı birden fazla yazılmış. Her anahtarı bir kez yazın.`);
        valid = false;
        continue;
      }
      seen.add(key);

      if (value === '') {
        fail(`'${key}' anahtarının değeri boş. Değeri yazın ya da anahtarı silin.`);
        valid = false;
        continue;
      }
      if (key === 'adim') {
        const step = parseStep(value);
        if (typeof step === 'string') {
          fail(step);
          valid = false;
        } else {
          steps.push(step);
        }
      } else if (key === 'bekle') {
        const last = steps[steps.length - 1];
        if (afterKey !== 'adim') {
          fail(`'bekle' bir 'adim'den hemen sonra yazılmalı ve o adıma aittir. Örnek: | adim: buton "Detay" | bekle: .modal`);
          valid = false;
        } else if (last !== undefined) {
          last.wait = value;
        }
      } else if (key === 'ready') {
        entry.ready = value;
      } else if (value === 'varsayilan' || value === 'tumu') {
        entry.screens = value;
      } else {
        fail(`'ekran' değeri '${value}' geçersiz. 'varsayilan' ya da 'tumu' yazın.`);
        valid = false;
      }
    }

    if (steps.length > 0) entry.steps = steps;
    if (valid) entries.push(entry);
  });

  if (issues.length > 0) throw new ConfigError(issues);
  if (entries.length === 0) {
    throw new ConfigError([
      {
        file: fileName,
        message:
          "taranacak adres yok. Her satıra bir adres yazın; boş satırlar ve '#' ile başlayan satırlar yok sayılır.",
      },
    ]);
  }
  return entries;
}

export function loadUrlList(filePath: string): UrlEntry[] {
  return parseUrlList(readFileSync(filePath, 'utf8'), path.basename(filePath));
}
