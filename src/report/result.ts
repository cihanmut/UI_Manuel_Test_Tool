import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { RunResult } from '../types.js';

/** Rapor klasöründeki çalışma sonucu dosyası. */
export const RESULT_FILE = 'sonuc.json';

/** `sonuc.json`'u rapor klasörüne yazar ve dosyanın yolunu döner. */
export function writeRunResult(reportDir: string, result: RunResult): string {
  mkdirSync(reportDir, { recursive: true });
  const file = path.join(reportDir, RESULT_FILE);
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  return file;
}
