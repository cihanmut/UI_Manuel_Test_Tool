import { ConfigError } from '../config/configError.js';
import { findProduct, translateUrl } from '../config/environment.js';
import { parseViewport, SETTINGS_FILE, type PreStep, type Settings } from '../config/settings.js';
import type { BrowserName, RunUnit, Stage, Target, Viewport } from '../types.js';
import { stagesOf } from './steps.js';

export interface PlanOptions {
  /** --hizli: sadece 1920x1080 ve Chrome. */
  fast: boolean;
  /** --grep: adresinde bu metin geçen satırlar (büyük-küçük harf duyarsız). */
  grep?: string;
}

export const FAST_VIEWPORT_LABEL = '1920x1080';
export const FAST_BROWSER: BrowserName = 'chrome';

/** edge_ekranlari'ndaki her ekran ekranlar listesinde de olmalı. */
export function validateEdgeViewports(settings: Settings): void {
  const labels = new Set(settings.viewports.map((viewport) => viewport.label));
  const missing = settings.edgeViewports.filter((viewport) => !labels.has(viewport.label));
  if (missing.length === 0) return;
  throw new ConfigError(
    missing.map((viewport) => ({
      file: SETTINGS_FILE,
      message: `'edge_ekranlari' içindeki ${viewport.label} ekranı 'ekranlar' listesinde yok. Edge sadece 'ekranlar' içindeki ekranlarda çalışır; ${viewport.label} ekranını 'ekranlar'a ekleyin ya da 'edge_ekranlari'ndan çıkarın.`,
    })),
  );
}

/** --grep: urller.txt'deki adreste ya da ortama çevrilmiş adreste geçiyorsa true. */
export function matchesGrep(target: Target, grep: string): boolean {
  const needle = grep.toLowerCase();
  return target.entry.raw.toLowerCase().includes(needle) || target.url.toLowerCase().includes(needle);
}

function fastViewport(settings: Settings): Viewport {
  const fromList = settings.viewports.find((viewport) => viewport.label === FAST_VIEWPORT_LABEL);
  return fromList ?? (parseViewport(FAST_VIEWPORT_LABEL) as Viewport);
}

function unitOf(target: Target, stage: Stage | undefined, viewport: Viewport, browser: BrowserName): RunUnit {
  return stage === undefined ? { target, viewport, browser } : { target, viewport, browser, stage };
}

/**
 * Hedefleri URL × adım ekranı × ekran × tarayıcı birimlerine çevirir.
 * Chrome bütün ekranlarda, Edge sadece edge_ekranlari'nda çalışır; tablet ve mobil
 * ekranları sadece 'ekran: tumu' satırlarında ve sadece Chrome'da denenir.
 * Adımlı satırda sayfanın kendisi ve her adımdan sonraki ekran ayrı birimdir (İP-22).
 * Sıra: hedef, adım ekranı, tarayıcı, ekran.
 */
export function buildPlan(targets: Target[], settings: Settings, options: PlanOptions): RunUnit[] {
  const selected =
    options.grep === undefined ? targets : targets.filter((target) => matchesGrep(target, options.grep ?? ''));

  if (options.fast) {
    const viewport = fastViewport(settings);
    return selected.flatMap((target) => stagesOf(target).map((stage) => unitOf(target, stage, viewport, FAST_BROWSER)));
  }

  const edgeLabels = new Set(settings.edgeViewports.map((viewport) => viewport.label));
  const units: RunUnit[] = [];
  for (const target of selected) {
    const viewports =
      target.entry.screens === 'tumu' ? [...settings.viewports, ...settings.extraViewports] : settings.viewports;
    for (const stage of stagesOf(target)) {
      for (const browser of settings.browsers) {
        for (const viewport of viewports) {
          if (browser === 'msedge' && !settings.viewports.some((v) => v.label === viewport.label)) continue;
          if (browser === 'msedge' && !edgeLabels.has(viewport.label)) continue;
          units.push(unitOf(target, stage, viewport, browser));
        }
      }
    }
  }
  return units;
}

function normalize(url: string): string {
  const parsed = new URL(url);
  parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  return parsed.href;
}

/**
 * Hedefin ön adımlarını bulur. 'sayfalar' anahtarı urller.txt satırları gibi seçilen ortama
 * çevrilir ve taranan adresle karşılaştırılır; sondaki '/' farkı yok sayılır.
 */
export function findPreSteps(target: Target, settings: Settings): PreStep[] {
  const wanted = normalize(target.url);
  for (const [address, page] of Object.entries(settings.pages)) {
    let translated = address;
    const match = findProduct(address, settings.products);
    const product = match === undefined ? undefined : settings.products[match.product];
    const base = target.env === 'canli' ? product?.live : product?.test;
    if (match !== undefined && base !== undefined) translated = translateUrl(address, match.base, base);
    if (normalize(translated) === wanted) return page.preSteps;
  }
  return [];
}
