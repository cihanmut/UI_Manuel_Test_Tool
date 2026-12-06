import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { EnvName } from '../types.js';

export const ENV_FILE = '.env';

export interface Credentials {
  username?: string;
  password?: string;
}

export interface CredentialKeys {
  username: string;
  password: string;
}

/** `.env` anahtarları: `<URUN>_<ORTAM>_KULLANICI` ve `<URUN>_<ORTAM>_SIFRE` (ör. SEFFAFLIK_TEST_SIFRE). */
export function credentialKeys(product: string, env: EnvName): CredentialKeys {
  const prefix = `${product.toUpperCase()}_${env.toUpperCase()}`;
  return { username: `${prefix}_KULLANICI`, password: `${prefix}_SIFRE` };
}

/**
 * Basit `.env` ayrıştırıcı: `ANAHTAR=değer` satırları; boş ve `#` ile başlayan satırlar yok sayılır.
 * Değer tek ya da çift tırnak içinde olabilir; tırnaksız değerde ` #` sonrası yorumdur.
 */
export function parseEnvFile(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1] ?? '';
    let value = match[2] ?? '';
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.length >= 2 && value.endsWith(quote)) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    result[key] = value;
  }
  return result;
}

/** Kimliği önce `.env`'den, sonra ortam değişkenlerinden okur. Boş değer yok sayılır. */
export function readCredentials(
  cwd: string,
  product: string,
  env: EnvName,
  processEnv: NodeJS.ProcessEnv = process.env,
): Credentials {
  const file = path.join(cwd, ENV_FILE);
  const fromFile = existsSync(file) ? parseEnvFile(readFileSync(file, 'utf8')) : {};
  const keys = credentialKeys(product, env);
  const pick = (key: string): string | undefined => {
    const value = fromFile[key] || processEnv[key];
    return value === undefined || value === '' ? undefined : value;
  };
  const result: Credentials = {};
  const username = pick(keys.username);
  const password = pick(keys.password);
  if (username !== undefined) result.username = username;
  if (password !== undefined) result.password = password;
  return result;
}
