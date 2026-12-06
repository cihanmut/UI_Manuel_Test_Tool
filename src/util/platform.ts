import type { EnvName, RunResult, RunUnit } from '../types.js';

export type OsName = RunResult['os'];

/** Windows ana hedef, macOS destekli; diğer sistemler macOS gibi ele alınır (yollar node:path ile kurulur). */
export function currentOs(platform: NodeJS.Platform = process.platform): OsName {
  return platform === 'win32' ? 'windows' : 'macos';
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

/** Rapor klasörü adı: `2026-12-03_1430-test-macos` (yerel saat). */
export function reportDirName(date: Date, env: EnvName, os: OsName): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `${day}_${time}-${env}-${os}`;
}

const TURKISH_ASCII: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

/** Dosya adına uygun parça: küçük harf, rakam ve '-'; Türkçe karakter ve boşluk yok. */
export function slug(text: string, maxLength = 60): string {
  const ascii = text
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşü]/g, (char) => TURKISH_ASCII[char] ?? char)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');
  const cleaned = ascii.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned.slice(0, maxLength).replace(/-+$/, '') || 'sayfa';
}

/**
 * Birim görüntüsünün dosya adı: `001-seffaflik-home-1536x864_1.25-chrome.png`; adımlı ekranda
 * sayfa parçasından sonra adım numarası ve etiketi gelir: `002-seffaflik-fiyat-a1-detay-1920x1080-chrome.png`.
 */
export function screenshotName(index: number, unit: RunUnit): string {
  const url = new URL(unit.target.url);
  const stage = unit.stage === undefined ? '' : `-a${unit.stage.index}-${slug(unit.stage.label, 30)}`;
  const page = `${slug(`${url.pathname}${url.search}`)}${stage}`;
  const viewport = unit.viewport.label.replace('@', '_');
  return `${pad(index + 1, 3)}-${unit.target.product}-${page}-${viewport}-${unit.browser}.png`;
}
