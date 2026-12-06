// Kontrollerin ortak DOM yardımcıları: görünürlük, stabil seçici, belge koordinatlı kutu ve metin
// toplama. Sayfanın DOM'unu değiştirmez: sadece okur, sayfaya iki JS globali tanımlar.
import type { Page } from 'playwright';
import type { Finding } from '../types.js';

export type Box = NonNullable<Finding['box']>;

/** Metnin nereden geldiği: öğenin görünür metni ya da özniteliklerinden biri. */
export type TextSource = 'metin' | 'placeholder' | 'title' | 'aria-label' | 'alt';

export const TEXT_ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt'] as const;

export interface TextSample {
  text: string;
  source: TextSource;
  /** Öğeyi sayfada tek başına bulan stabil seçici. */
  selector: string;
  /** Öğenin belge koordinatlarındaki kutusu (tam sayfa görüntüyle uyumlu). */
  box: Box;
  /** `code`, `pre`, `kbd` ya da `samp` içinde mi. */
  inCode: boolean;
}

/** Tarayıcıya gönderilebilen düzenli ifade (RegExp nesnesi `evaluate`'ten geçmez). */
export interface RegexSource {
  source: string;
  flags: string;
}

export function toRegexSource(regex: RegExp): RegexSource {
  return { source: regex.source, flags: regex.flags.replace(/[gy]/g, '') };
}


/**
 * tsx (`keepNames`) `page.evaluate`'e verilen fonksiyonların içindeki adlı fonksiyonları `__name(...)`
 * ile sarar; bu yardımcı tarayıcıda yoktur. Kimlik fonksiyonu tanımlanır, DOM değişmez.
 */
export async function installNameShim(page: Page): Promise<void> {
  await page.evaluate('globalThis.__name ??= (fn) => fn; undefined');
}

/** Tarayıcıda `globalThis.__uiDenetci` altında duran ortak yardımcılar. */
export interface DomHelpers {
  /** Kutusu sıfır değil; `display:none`, `visibility:hidden`, `opacity:0` değil. */
  isVisible(el: Element): boolean;
  /** Öğeyi sayfada tek başına bulan stabil seçici. */
  selectorFor(el: Element): string;
  /** Belge koordinatlarındaki kutu (tam sayfa görüntüyle uyumlu). */
  boxFor(el: Element): Box;
}

/** Tarayıcı tarafında yardımcılara erişim (`evaluate` gövdelerinde kullanılır). */
export type HelperGlobal = typeof globalThis & { __uiDenetci: DomHelpers };

/**
 * `__name` dolgusunu ve ortak yardımcıları (`DomHelpers`) sayfaya JS globali olarak tanımlar.
 * DOM'a dokunmaz. Her kontrol çalışmadan önce çağırır (sayfa değişince globaller gider).
 */
export async function installDomHelpers(page: Page): Promise<void> {
  await installNameShim(page);
  await page.evaluate(() => {
    const target = globalThis as typeof globalThis & { __uiDenetci?: DomHelpers };
    if (target.__uiDenetci) return;
    const autoId = /\d{3,}|^\d|:|^[a-z]+-(?=[a-z0-9]*\d)[a-z0-9]{5,}$/i;

    const unique = (selector: string): boolean => {
      try {
        return document.querySelectorAll(selector).length === 1;
      } catch {
        return false;
      }
    };

    const stableSelector = (el: Element): string | undefined => {
      const id = el.getAttribute('id');
      if (id && !autoId.test(id)) {
        const selector = `#${CSS.escape(id)}`;
        if (unique(selector)) return selector;
      }
      const testId = el.getAttribute('data-testid');
      if (testId) {
        const selector = `[data-testid="${CSS.escape(testId)}"]`;
        if (unique(selector)) return selector;
      }
      return undefined;
    };

    target.__uiDenetci = {
      isVisible(el) {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      },
      selectorFor(el) {
        const parts: string[] = [];
        let current: Element | null = el;
        while (current && current !== document.documentElement) {
          const stable = stableSelector(current);
          if (stable) {
            parts.unshift(stable);
            break;
          }
          const parent: Element | null = current.parentElement;
          const tag = current.localName;
          if (tag === 'body' || !parent) {
            parts.unshift(tag);
            break;
          }
          const sameTag = Array.from(parent.children).filter((child) => child.localName === tag);
          const escaped = CSS.escape(tag);
          parts.unshift(sameTag.length === 1 ? escaped : `${escaped}:nth-of-type(${sameTag.indexOf(current) + 1})`);
          current = parent;
        }
        return parts.join(' > ');
      },
      boxFor(el) {
        const rect = el.getBoundingClientRect();
        return {
          x: Math.round(rect.left + window.scrollX),
          y: Math.round(rect.top + window.scrollY),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      },
    };
  });
}

/**
 * Görünür öğelerin metinlerini ve `placeholder`, `title`, `aria-label`, `alt` özniteliklerini toplar.
 * `script`, `style`, `noscript`, `template` içi ve `input`, `textarea`, `select` değerleri okunmaz.
 * Sadece `prefilter`'a uyan metinler için seçici ve kutu üretilir (büyük sayfada hız için).
 */
export async function collectTextSamples(page: Page, prefilter: RegexSource): Promise<TextSample[]> {
  await installDomHelpers(page);
  return page.evaluate(
    ({ filter, attributes }) => {
      const helpers = (globalThis as HelperGlobal).__uiDenetci;
      const matches = new RegExp(filter.source, filter.flags);
      const skipped = 'script, style, noscript, template, textarea, select, option, datalist';

      const visible = new Map<Element, boolean>();
      const isVisible = (el: Element): boolean => {
        const cached = visible.get(el);
        if (cached !== undefined) return cached;
        const result = helpers.isVisible(el);
        visible.set(el, result);
        return result;
      };

      const samples: TextSample[] = [];
      const add = (el: Element, text: string, source: TextSource): void => {
        const trimmed = text.replace(/\s+/g, ' ').trim();
        if (trimmed === '' || !matches.test(trimmed)) return;
        samples.push({
          text: trimmed,
          source,
          selector: helpers.selectorFor(el),
          box: helpers.boxFor(el),
          inCode: el.closest('code, pre, kbd, samp') !== null,
        });
      };

      if (!document.body) return samples;

      // Görünür metin: öğenin doğrudan metin düğümleri birleştirilir
      const texts = new Map<Element, string[]>();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || (node.nodeValue ?? '').trim() === '') continue;
        if (parent.closest(skipped) || !isVisible(parent)) continue;
        const list = texts.get(parent);
        if (list) list.push(node.nodeValue ?? '');
        else texts.set(parent, [node.nodeValue ?? '']);
      }
      for (const [el, parts] of texts) add(el, parts.join(' '), 'metin');

      // Öznitelikler
      const withAttribute = document.body.querySelectorAll(attributes.map((name) => `[${name}]`).join(', '));
      for (const el of Array.from(withAttribute)) {
        if (el.closest('script, style, noscript, template') || !isVisible(el)) continue;
        for (const name of attributes) {
          const value = el.getAttribute(name);
          if (value !== null) add(el, value, name);
        }
      }
      return samples;
    },
    { filter: prefilter, attributes: [...TEXT_ATTRIBUTES] },
  );
}
