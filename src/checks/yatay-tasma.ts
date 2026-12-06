import type { Page } from 'playwright';
import type { Check, Finding } from '../types.js';
import { installDomHelpers, type Box, type HelperGlobal } from './dom.js';

/** Yuvarlama payı (px): sağ kenar ekranı bundan fazla aşarsa taşma sayılır. */
export const OVERFLOW_TOLERANCE_PX = 1;

export interface OverflowItem {
  selector: string;
  box: Box;
  /** Sağ kenarın ekranı aştığı miktar (px). */
  overflow: number;
}

export interface OverflowScan {
  /** Ekranın genişliği (`documentElement.clientWidth`, kaydırma çubuğu hariç). */
  viewportWidth: number;
  /** Belgenin genişliği (`documentElement.scrollWidth`). */
  pageWidth: number;
  /** Sayfa yatay kaydırılabiliyor mu (`html`/`body` `overflow-x: hidden` değilse). */
  scrolls: boolean;
  /** En dıştaki taşan öğeler, belge sırasıyla. */
  items: OverflowItem[];
}

/**
 * Sağ kenarı ekranı aşan en dıştaki görünür öğeleri bulur. Kendi içinde kaydırılan ya da kırpan
 * (`overflow-x` auto, scroll, hidden, clip) kabın içindekiler ve görünmeyenler alınmaz.
 */
export async function collectOverflow(page: Page): Promise<OverflowScan> {
  await installDomHelpers(page);
  return page.evaluate((tolerance) => {
    const helpers = (globalThis as HelperGlobal).__uiDenetci;
    const root = document.documentElement;
    const body = document.body;
    const viewportWidth = root.clientWidth;
    const containing = (value: string): boolean => value !== 'visible';
    // html'in overflow'u visible ise body'ninki ekrana geçer (CSS kuralı)
    const rootOverflow = getComputedStyle(root).overflowX;
    const viewportOverflow = rootOverflow === 'visible' && body ? getComputedStyle(body).overflowX : rootOverflow;
    const scan = {
      viewportWidth,
      pageWidth: root.scrollWidth,
      scrolls: root.scrollWidth > viewportWidth && viewportOverflow !== 'hidden' && viewportOverflow !== 'clip',
      items: [] as { selector: string; box: { x: number; y: number; width: number; height: number }; overflow: number }[],
    };
    if (!body) return scan;

    const right = (el: Element): number => el.getBoundingClientRect().right + window.scrollX;
    const exceeds = (el: Element): boolean => right(el) > viewportWidth + tolerance;

    // Kendi içinde kaydırılan ya da kırpan bir atanın (html ve body hariç) içinde mi
    const clipped = new Map<Element, boolean>();
    const insideContainer = (el: Element): boolean => {
      const parent = el.parentElement;
      if (!parent || parent === body || parent === root) return false;
      const cached = clipped.get(parent);
      if (cached !== undefined) return cached;
      const result = containing(getComputedStyle(parent).overflowX) || insideContainer(parent);
      clipped.set(parent, result);
      return result;
    };

    for (const el of Array.from(body.querySelectorAll('*'))) {
      if (!exceeds(el) || !helpers.isVisible(el) || insideContainer(el)) continue;
      const parent = el.parentElement;
      // En dıştaki suçlu: ebeveyni taşmıyor (ya da ebeveyn body)
      if (parent && parent !== body && exceeds(parent)) continue;
      scan.items.push({
        selector: helpers.selectorFor(el),
        box: helpers.boxFor(el),
        overflow: Math.round(right(el) - viewportWidth),
      });
    }
    return scan;
  }, OVERFLOW_TOLERANCE_PX);
}

/** Taşma taramasını bulguya çevirir: her en dıştaki öğe bir bulgu. */
export function horizontalOverflowFindings(scan: OverflowScan): Finding[] {
  const effect = scan.scrolls ? 'sayfa yatay kayıyor' : 'taşan kısım kesilip görünmüyor';
  return scan.items.map((item) => ({
    checkId: 'yatay-tasma',
    severity: 'orta',
    message: `Öğe sayfanın sağ kenarını ${item.overflow} px aşıyor, ${effect}.`,
    selector: item.selector,
    box: item.box,
    details: {
      tasma: item.overflow,
      ekranGenisligi: scan.viewportWidth,
      sayfaGenisligi: scan.pageWidth,
      kayiyor: scan.scrolls ? 'evet' : 'hayir',
    },
  }));
}

/** Sağ kenarı ekranı aşan en dıştaki öğe (yatay kaydırma ya da kesilen içerik). */
export const yatayTasma: Check = {
  id: 'yatay-tasma',
  title: 'Yatay taşma',
  async run({ page }) {
    return horizontalOverflowFindings(await collectOverflow(page));
  },
};
