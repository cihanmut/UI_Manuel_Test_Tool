import type { Page } from 'playwright';
import type { Check, Finding } from '../types.js';
import { installDomHelpers, type Box, type HelperGlobal } from './dom.js';
import { groupFindings, shorten, type TextCandidate } from './text-findings.js';

/** Yuvarlama payı (px): `scrollWidth` `clientWidth`'i bundan fazla aşarsa metin kırpılmış sayılır. */
export const CLIP_TOLERANCE_PX = 1;

/** Tam metni veren ipucu öznitelikleri (öğede ya da en yakın atada). */
export const TOOLTIP_ATTRIBUTES = ['title', 'data-tooltip', 'data-original-title', 'data-bs-original-title', 'aria-label'] as const;

export interface ClippedText {
  /** Görünen (kırpılmamış hali) metin, boşlukları normalleştirilmiş. */
  text: string;
  selector: string;
  box: Box;
  /** `html`: overflow ya da ellipsis ile kırpılan öğe; `svg`: grafik yazısı (`<text>`). */
  kind: 'html' | 'svg';
  /** SVG'de: `kisaltilmis` (sonu … ile biter) ya da `tasiyor` (`<svg>` alanının dışında). */
  reason?: 'kisaltilmis' | 'tasiyor';
  /** Metnin sığması için gereken genişlik (px). */
  neededWidth?: number;
  /** Metne ayrılan, görünen genişlik (px). */
  shownWidth?: number;
  /** Tam metni veren ipucu özniteliği (`title`…); yoksa undefined. */
  tooltip?: string;
}

/**
 * Kırpılmış metinleri toplar. HTML: görünür, `overflow-x` hidden ya da clip (ellipsis de bunu ister),
 * içeriği metin ve `scrollWidth > clientWidth + 1`; iç içe adaylardan içteki. SVG `<text>`: sonu
 * `…`/`...` ile biten ya da kendi `<svg>`'sinin dışına taşan. Canvas grafikler okunamaz.
 */
export async function collectClippedText(page: Page): Promise<ClippedText[]> {
  await installDomHelpers(page);
  return page.evaluate(
    ({ tolerance, tooltipAttributes }) => {
      const helpers = (globalThis as HelperGlobal).__uiDenetci;
      const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim();
      const results: ClippedText[] = [];
      const body = document.body;
      if (!body) return results;

      // En yakın ipucu taşıyan öğe; değeri görünen metnin tamamını içeriyorsa öznitelik adı
      const tooltipFor = (el: Element, text: string): string | undefined => {
        const holder = el.closest(tooltipAttributes.map((name) => `[${name}]`).join(', '));
        if (!holder) return undefined;
        return tooltipAttributes.find((name) => normalize(holder.getAttribute(name) ?? '').includes(text));
      };

      // HTML adayları
      const skipped = new Set(['input', 'textarea', 'select', 'option', 'script', 'style', 'noscript', 'template']);
      const candidates: HTMLElement[] = [];
      for (const el of Array.from(body.querySelectorAll('*'))) {
        if (!(el instanceof HTMLElement) || skipped.has(el.localName)) continue;
        if (el.scrollWidth <= el.clientWidth + tolerance) continue;
        const style = getComputedStyle(el);
        if (style.overflowX !== 'hidden' && style.overflowX !== 'clip') continue;
        const ownText = Array.from(el.childNodes).some(
          (node) => node.nodeType === Node.TEXT_NODE && (node.nodeValue ?? '').trim() !== '',
        );
        const inlineOnly = Array.from(el.children).every((child) => getComputedStyle(child).display === 'inline');
        if (!ownText && !(inlineOnly && normalize(el.textContent ?? '') !== '')) continue;
        if (!helpers.isVisible(el)) continue;
        candidates.push(el);
      }
      for (const el of candidates) {
        // İç içe adaylardan sadece içteki
        if (candidates.some((other) => other !== el && el.contains(other))) continue;
        const text = normalize(el.textContent ?? '');
        const tooltip = tooltipFor(el, text);
        results.push({
          text,
          selector: helpers.selectorFor(el),
          box: helpers.boxFor(el),
          kind: 'html',
          neededWidth: el.scrollWidth,
          shownWidth: el.clientWidth,
          ...(tooltip === undefined ? {} : { tooltip }),
        });
      }

      // SVG grafik yazıları
      for (const el of Array.from(body.querySelectorAll('svg text'))) {
        if (!(el instanceof SVGTextElement) || !helpers.isVisible(el)) continue;
        const svg = el.ownerSVGElement;
        if (!svg) continue;
        // <title> içeriği görünmez: metinden çıkarılır
        const parts: string[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.parentElement?.closest('title')) parts.push(node.nodeValue ?? '');
        }
        const text = normalize(parts.join(''));
        if (text === '') continue;
        const rect = el.getBoundingClientRect();
        const area = svg.getBoundingClientRect();
        const outside =
          getComputedStyle(svg).overflow !== 'visible' &&
          (rect.left < area.left - tolerance ||
            rect.right > area.right + tolerance ||
            rect.top < area.top - tolerance ||
            rect.bottom > area.bottom + tolerance);
        const shortened = /(?:…|\.\.\.)$/.test(text);
        if (!outside && !shortened) continue;
        const ownTitle = Array.from(el.children).some((child) => child.localName === 'title');
        const groupTitle = Array.from(el.closest('g')?.children ?? []).some((child) => child.localName === 'title');
        const shown = Math.max(0, Math.min(rect.right, area.right) - Math.max(rect.left, area.left));
        results.push({
          text,
          selector: helpers.selectorFor(el),
          box: helpers.boxFor(el),
          kind: 'svg',
          reason: shortened ? 'kisaltilmis' : 'tasiyor',
          ...(shortened ? {} : { neededWidth: Math.round(rect.width), shownWidth: Math.round(shown) }),
          ...(ownTitle || groupTitle ? { tooltip: 'title' } : {}),
        });
      }
      return results;
    },
    { tolerance: CLIP_TOLERANCE_PX, tooltipAttributes: [...TOOLTIP_ATTRIBUTES] },
  );
}

/**
 * Gruplama için yapı deseni: satır (`tr`) ve liste öğesi (`li`) sırası atılır, böylece aynı
 * kolondaki hücreler birleşir; kolon (`td`/`th`) sırası korunur.
 */
export function structuralKey(selector: string): string {
  return selector
    .split(' > ')
    .map((part) => part.replace(/^(tr|li):nth-of-type\(\d+\)$/, '$1'))
    .join(' > ');
}

/** Kırpılmış metinleri bulguya çevirir; aynı önem ve yapı desenindekiler tek bulgu olur. */
export function clippedTextFindings(items: readonly ClippedText[]): Finding[] {
  const candidates: TextCandidate[] = items.map((item) => {
    const shown = shorten(item.text);
    const severity = item.tooltip === undefined ? 'orta' : 'bilgi';
    const details: Record<string, string | number> = { metin: shown, tur: item.kind, ipucu: item.tooltip ?? 'yok' };
    if (item.reason !== undefined) details.neden = item.reason;
    if (item.neededWidth !== undefined) details.gerekenGenislik = item.neededWidth;
    if (item.shownWidth !== undefined) details.gorunenGenislik = item.shownWidth;
    return {
      sample: item,
      severity,
      key: `${severity} ${structuralKey(item.selector)}`,
      message:
        item.tooltip === undefined
          ? `Metin kırpılmış: "${shown}".`
          : `Metin kırpılmış, tam hali ipucunda var: "${shown}".`,
      details,
    };
  });
  return groupFindings('kirpik-metin', 'orta', candidates);
}

/** overflow ya da ellipsis ile kırpılmış metin; grafik (SVG) eksen ve açıklama yazıları dahil. */
export const kirpikMetin: Check = {
  id: 'kirpik-metin',
  title: 'Kırpılmış metin',
  async run({ page }) {
    return clippedTextFindings(await collectClippedText(page));
  },
};
