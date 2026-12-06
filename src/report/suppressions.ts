// gizlenenler.txt (SPEC > Rapor ve çıktılar): bilinen sorunların parmak izleri. Satır biçimi
// `<parmak izi> | <YYYY-AA-GG> | <gerekçe>`; 30 günü geçen satır geçersizdir. Hatalı satır uyarıyla atlanır.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { FINGERPRINT_LENGTH } from './fingerprint.js';

/** Proje kökündeki gizleme listesi. */
export const SUPPRESSIONS_FILE = 'gizlenenler.txt';

/** Gizlemenin geçerli kaldığı gün sayısı. */
export const SUPPRESSION_DAYS = 30;

/** Rapordaki Gizle butonunun bıraktığı, doldurulmamış gerekçe. */
export const REASON_PLACEHOLDER = '<gerekçe yazın>';

export interface Suppression {
  /** `YYYY-AA-GG` */
  date: string;
  reason: string;
  /** gizlenenler.txt'deki satır numarası (1'den). */
  line: number;
}

export interface Suppressions {
  /** Geçerli gizlemeler: parmak izi → satır. */
  active: ReadonlyMap<string, Suppression>;
  /** 30 günü geçmiş gizlemeler: parmak izi → satır. */
  expired: ReadonlyMap<string, Suppression>;
  /** Satır numaralı Türkçe uyarılar (hatalı ve süresi dolmuş satırlar). */
  warnings: string[];
}

export const NO_SUPPRESSIONS: Suppressions = { active: new Map(), expired: new Map(), warnings: [] };

const DAY_MS = 86_400_000;
const FINGERPRINT_PATTERN = new RegExp(`^[0-9a-f]{${FINGERPRINT_LENGTH}}$`);

/** `YYYY-AA-GG` → UTC gece yarısı (ms); geçersiz takvim günüyse `undefined`. */
function dayNumber(text: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = Date.UTC(year, month - 1, day);
  const check = new Date(time);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return undefined;
  return time / DAY_MS;
}

/** Yerel takvime göre bugünün gün numarası. */
function localDayNumber(today: Date): number {
  return Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / DAY_MS;
}

/** Saf ayrıştırıcı. `today` yerel takvim günü için kullanılır (testlerde sabit verilir). */
export function parseSuppressions(text: string, today: Date, fileName = SUPPRESSIONS_FILE): Suppressions {
  const active = new Map<string, Suppression>();
  const expired = new Map<string, Suppression>();
  const warnings: string[] = [];
  const todayNumber = localDayNumber(today);
  const keep = (map: Map<string, Suppression>, print: string, entry: Suppression): void => {
    const existing = map.get(print);
    if (existing === undefined || existing.date < entry.date) map.set(print, entry);
  };

  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.replace(/^\uFEFF/, '').trim();
    if (trimmed === '' || trimmed.startsWith('#')) return;
    const where = `${fileName}, satır ${line}`;
    const parts = trimmed.split('|');
    if (parts.length < 3) {
      warnings.push(
        `${where}: satır '<parmak izi> | <YYYY-AA-GG> | <gerekçe>' biçiminde değil; yok sayıldı. Satırı rapordaki Gizle butonuyla yeniden kopyalayın.`,
      );
      return;
    }
    const print = (parts[0] ?? '').trim().toLowerCase();
    const date = (parts[1] ?? '').trim();
    const reason = parts.slice(2).join('|').trim();
    if (!FINGERPRINT_PATTERN.test(print)) {
      warnings.push(
        `${where}: '${print}' geçerli bir parmak izi değil (${FINGERPRINT_LENGTH} haneli 0-9, a-f olmalı); yok sayıldı. Parmak izini rapordan kopyalayın.`,
      );
      return;
    }
    const day = dayNumber(date);
    if (day === undefined) {
      warnings.push(`${where}: '${date}' geçerli bir tarih değil (YYYY-AA-GG olmalı, ör. 2026-12-05); yok sayıldı.`);
      return;
    }
    if (day > todayNumber) {
      warnings.push(`${where}: tarih ${date} ileri bir gün; yok sayıldı. Gizlemenin yapıldığı günü yazın.`);
      return;
    }
    if (reason === '' || reason === REASON_PLACEHOLDER) {
      warnings.push(`${where}: gerekçe yazılmamış; yok sayıldı. '${REASON_PLACEHOLDER}' yerine bulgunun neden gizlendiğini yazın.`);
      return;
    }
    const entry: Suppression = { date, reason, line };
    if (todayNumber - day > SUPPRESSION_DAYS) keep(expired, print, entry);
    else keep(active, print, entry);
  });

  // Aynı iz için hem geçerli hem süresi dolmuş satır varsa geçerli olan kazanır.
  for (const print of active.keys()) expired.delete(print);
  for (const entry of expired.values()) {
    warnings.push(
      `${fileName}, satır ${entry.line}: gizleme ${SUPPRESSION_DAYS} günü geçti (${entry.date}); bulgu yeniden gösteriliyor. Satırı silin ya da tarihi yenileyin.`,
    );
  }
  return { active, expired, warnings };
}

/** `<cwd>/gizlenenler.txt`'yi okur; dosya yoksa boş liste. */
export function loadSuppressions(cwd: string, today: Date): Suppressions {
  const file = path.join(cwd, SUPPRESSIONS_FILE);
  if (!existsSync(file)) return NO_SUPPRESSIONS;
  return parseSuppressions(readFileSync(file, 'utf8'), today);
}
