import { chromium, type Browser } from 'playwright';
import type { BrowserName } from '../types.js';

/** Kurulu tarayıcıyı açar. Değişmez kural 6: sadece `channel` kullanılır, tarayıcı indirilmez. */
export type BrowserLauncher = (name: BrowserName, headed: boolean) => Promise<Browser>;

export const launchInstalled: BrowserLauncher = (name, headed) =>
  chromium.launch({ channel: name, headless: !headed });

export const BROWSER_TITLES: Record<BrowserName, string> = {
  chrome: 'Google Chrome',
  msedge: 'Microsoft Edge',
};

/** Hiçbir tarayıcı açılamadı. */
export class NoBrowserError extends Error {}

export interface OpenedBrowsers {
  browsers: Map<BrowserName, Browser>;
  warnings: string[];
}

/**
 * Her tarayıcıyı bir kez açmayı dener. Açılamayan (kurulu olmayan) tarayıcı uyarıyla atlanır;
 * hiçbiri açılamazsa NoBrowserError fırlatılır.
 */
export async function openBrowsers(
  names: readonly BrowserName[],
  headed: boolean,
  launcher: BrowserLauncher = launchInstalled,
): Promise<OpenedBrowsers> {
  const browsers = new Map<BrowserName, Browser>();
  const warnings: string[] = [];

  for (const name of names) {
    try {
      browsers.set(name, await launcher(name, headed));
    } catch {
      warnings.push(
        `${BROWSER_TITLES[name]} bu bilgisayarda kurulu değil ya da açılamadı; ${BROWSER_TITLES[name]} birimleri atlandı. Bu tarayıcıda da taranması gerekiyorsa kurun; gerekmiyorsa ayarlar.yaml'daki 'tarayicilar' listesinden çıkarın.`,
      );
    }
  }

  if (browsers.size === 0 && names.length > 0) {
    throw new NoBrowserError(
      `Hiçbir tarayıcı açılamadı (${names.map((name) => BROWSER_TITLES[name]).join(', ')}). Bu bilgisayara Google Chrome ya da Microsoft Edge kurun; araç tarayıcı indirmez.`,
    );
  }
  return { browsers, warnings };
}
