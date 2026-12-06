import type { Page } from 'playwright';
import type { Check, Finding } from '../types.js';
import { installDomHelpers, type Box, type HelperGlobal } from './dom.js';
import { groupFindings, shorten, type TextCandidate } from './text-findings.js';

/** Yazı tiplerinin yüklenmesi (`document.fonts.ready`) için en fazla bekleme. */
export const FONT_WAIT_MS = 5_000;

export interface BrokenImage {
  /** Görselin yüklendiği adres (`currentSrc`). */
  src: string;
  /** `alt` özniteliği; yoksa undefined. */
  alt?: string;
  selector: string;
  box: Box;
}

export interface BrokenFont {
  /** Yüklenemeyen yazı tipi ailesi (tırnaksız). */
  family: string;
  /** Bu yazı tipini kullanan ilk görünür öğe. */
  selector: string;
  box: Box;
  /** Bu yazı tipini kullanan görünür öğe sayısı. */
  count: number;
}

export interface BrokenAssetScan {
  images: BrokenImage[];
  fonts: BrokenFont[];
}

/**
 * Kırık görselleri ve kullanılan ama yüklenemeyen yazı tiplerini bulur. Görsel: görünür (gizli
 * değil; boyutu sıfır olabilir), yüklenmesi bitmiş (`complete`), `naturalWidth === 0` ve
 * `decode()` reddediyor. Yüklenmemiş lazy görseller (`complete === false`) ve `src`'siz
 * görseller alınmaz. Yazı tipi: durumu `error` olan ve görünür bir öğede ya da `::before`/`::after`
 * içeriğinde kullanılan aile.
 */
export async function collectBrokenAssets(page: Page): Promise<BrokenAssetScan> {
  await installDomHelpers(page);
  return page.evaluate(async (fontWaitMs) => {
    const helpers = (globalThis as HelperGlobal).__uiDenetci;
    const scan: BrokenAssetScan = { images: [], fonts: [] };
    const body = document.body;
    if (!body) return scan;

    // Görseller
    for (const img of Array.from(body.querySelectorAll('img'))) {
      if (img.currentSrc === '' || !img.complete || img.naturalWidth !== 0) continue;
      if (!img.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      // Boyutu olmayan geçerli SVG de naturalWidth 0 verebilir: çözülebiliyorsa kırık değil
      const decodes = await img.decode().then(
        () => true,
        () => false,
      );
      if (decodes) continue;
      const alt = img.getAttribute('alt');
      scan.images.push({
        src: img.currentSrc,
        ...(alt === null ? {} : { alt }),
        selector: helpers.selectorFor(img),
        box: helpers.boxFor(img),
      });
    }

    // Yazı tipleri
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, fontWaitMs);
      }),
    ]);
    clearTimeout(timer);
    const unquote = (name: string): string => name.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
    const failed = new Map<string, string>();
    document.fonts.forEach((face) => {
      if (face.status === 'error') failed.set(unquote(face.family).toLowerCase(), unquote(face.family));
    });
    if (failed.size === 0) return scan;

    const firstFamily = (style: CSSStyleDeclaration): string => unquote(style.fontFamily.split(',')[0] ?? '').toLowerCase();
    const byFamily = new Map<string, BrokenFont>();
    for (const el of Array.from(body.querySelectorAll('*'))) {
      let family: string | undefined;
      const own = firstFamily(getComputedStyle(el));
      const hasText = Array.from(el.childNodes).some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.nodeValue ?? '').trim() !== '',
      );
      if (hasText && failed.has(own)) family = own;
      for (const pseudo of ['::before', '::after']) {
        if (family !== undefined) break;
        const style = getComputedStyle(el, pseudo);
        if (style.content === 'none' || style.content === 'normal') continue;
        const name = firstFamily(style);
        if (failed.has(name)) family = name;
      }
      if (family === undefined || !helpers.isVisible(el)) continue;
      const existing = byFamily.get(family);
      if (existing) existing.count++;
      else
        byFamily.set(family, {
          family: failed.get(family) ?? family,
          selector: helpers.selectorFor(el),
          box: helpers.boxFor(el),
          count: 1,
        });
    }
    scan.fonts = [...byFamily.values()];
    return scan;
  }, FONT_WAIT_MS);
}

/** Adresin mesajda gösterilecek kısmı: sorgusuz son yol parçası (yoksa adresin kendisi). */
export function imageName(src: string): string {
  try {
    const url = new URL(src);
    if (url.protocol === 'data:') return shorten(src);
    const last = url.pathname.split('/').filter((part) => part !== '').pop();
    return shorten(last ? decodeURIComponent(last) : src);
  } catch {
    return shorten(src);
  }
}

/** Taramayı bulguya çevirir: önce görseller (aynı adres tek bulgu), sonra yazı tipleri. */
export function brokenAssetFindings(scan: BrokenAssetScan): Finding[] {
  const images: TextCandidate[] = scan.images.map((image) => ({
    sample: image,
    key: image.src,
    message: `Görsel yüklenemedi: "${imageName(image.src)}".`,
    details: { tur: 'gorsel', adres: shorten(image.src), alt: image.alt === undefined ? 'yok' : shorten(image.alt) },
  }));
  const fonts: Finding[] = scan.fonts.map((font) => ({
    checkId: 'kirik-gorsel',
    severity: 'orta',
    message: `Yazı tipi yüklenemedi: "${shorten(font.family)}"; ikonlar ve metin yedek yazı tipiyle görünüyor.`,
    selector: font.selector,
    box: font.box,
    details: { tur: 'yazi-tipi', yaziTipi: shorten(font.family), tekrar: font.count },
  }));
  return [...groupFindings('kirik-gorsel', 'orta', images), ...fonts];
}

/** Yüklenemeyen görsel (`naturalWidth === 0`) ve yazı tipi (ikon fontu dahil). */
export const kirikGorsel: Check = {
  id: 'kirik-gorsel',
  title: 'Kırık görsel ve ikon',
  async run({ page }) {
    return brokenAssetFindings(await collectBrokenAssets(page));
  },
};
