// Kanıt görüntüsü (İP-11): `box`'ı olan bulgular sayfaya geçici kırmızı kutu ve kontrol kimliği
// etiketiyle işaretlenir, tam sayfa görüntü ve bulgu başına yakın görüntü alınır, kutular kaldırılır.
// Kontroller bu adımdan önce çalışır; kutular kontrollerin gördüğü sayfayı etkilemez.
import path from 'node:path';
import type { Page } from 'playwright';
import { installNameShim, type Box } from '../checks/dom.js';
import type { Finding } from '../types.js';

/** Yakın görüntüde kutunun çevresinde bırakılan pay (px). */
export const CROP_MARGIN_PX = 80;
/** Boyutu sıfır olan kutu (ör. `alt=""` kırık görsel) en az bu boyutta çizilir (px). */
export const MIN_BOX_PX = 8;
/** Birim başına en fazla yakın görüntü; fazlası alınmaz (süre hedefi için). */
export const MAX_CROPS_PER_UNIT = 30;
/** Kutuların kabını işaretleyen öznitelik; kanıt bitince kap kaldırılır. */
export const OVERLAY_ATTRIBUTE = 'data-ui-denetci-kanit';
/** Kutu ve etiket rengi. */
export const BOX_COLOR = '#e00000';
/** Kutu çerçevesinin kalınlığı (px); çerçeve öğenin dışına çizilir. */
export const BORDER_PX = 3;

/** Sayfada çizilecek kutu: aynı kutudaki bulguların kimlikleri tek etikette birleşir. */
export interface OverlayBox {
  box: Box;
  /** Etiket metni, ör. `yatay-tasma` ya da `yatay-tasma, kirpik-metin`. */
  label: string;
}

export interface EvidenceOptions {
  reportDir: string;
  /** Tam sayfa görüntünün rapor klasörüne göreli yolu, ör. `ekranlar/001-....png`. */
  file: string;
}

export interface EvidenceResult {
  /** Tam sayfa görüntünün göreli yolu; alınamadıysa ''. */
  screenshot: string;
  error?: string;
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split('\n')[0] ?? message;
}

/** Çizilecek kutu: boyutu sıfır olan kutu ortası korunarak en az `MIN_BOX_PX` olur. */
export function drawnBox(box: Box): Box {
  const width = Math.max(box.width, MIN_BOX_PX);
  const height = Math.max(box.height, MIN_BOX_PX);
  return {
    x: Math.round(box.x - (width - box.width) / 2),
    y: Math.round(box.y - (height - box.height) / 2),
    width,
    height,
  };
}

const boxKey = (box: Box): string => `${box.x},${box.y},${box.width},${box.height}`;

/** Kutulu bulguları çizilecek kutulara çevirir; aynı kutudakilerin kimlikleri sırayla, tekrarsız birleşir. */
export function overlayBoxes(findings: readonly Finding[]): OverlayBox[] {
  const byBox = new Map<string, { box: Box; ids: string[] }>();
  for (const finding of findings) {
    if (finding.box === undefined) continue;
    const key = boxKey(finding.box);
    const entry = byBox.get(key) ?? { box: finding.box, ids: [] };
    if (!entry.ids.includes(finding.checkId)) entry.ids.push(finding.checkId);
    byBox.set(key, entry);
  }
  return [...byBox.values()].map(({ box, ids }) => ({ box, label: ids.join(', ') }));
}

/** Yakın görüntünün alanı: kutu + pay, sayfa sınırlarında kesilir. Alan kalmazsa undefined. */
export function cropClip(box: Box, pageSize: { width: number; height: number }, margin = CROP_MARGIN_PX): Box | undefined {
  const drawn = drawnBox(box);
  const left = Math.max(0, drawn.x - margin);
  const top = Math.max(0, drawn.y - margin);
  const right = Math.min(pageSize.width, drawn.x + drawn.width + margin);
  const bottom = Math.min(pageSize.height, drawn.y + drawn.height + margin);
  if (right <= left || bottom <= top) return undefined;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Yakın görüntünün yolu: `ekranlar/001-....png` → `ekranlar/001-...-k01.png`. */
export function cropFileName(file: string, index: number): string {
  const ext = path.posix.extname(file);
  return `${file.slice(0, file.length - ext.length)}-k${String(index + 1).padStart(2, '0')}${ext}`;
}

/** Kutuları sayfaya ekler (belge koordinatında, en üstte, fareyi engellemez). DOM'a tek kap ekler. */
export async function addOverlay(page: Page, boxes: readonly OverlayBox[]): Promise<void> {
  await installNameShim(page);
  await page.evaluate(
    ({ boxes, attribute, color, border }) => {
      document.querySelector(`[${attribute}]`)?.remove();
      const root = document.createElement('div');
      root.setAttribute(attribute, '');
      root.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;';
      boxes.forEach(({ box, label }, index) => {
        const group = document.createElement('div');
        group.dataset.kanitKutu = String(index);
        const frame = document.createElement('div');
        frame.style.cssText = `position:absolute;box-sizing:border-box;left:${box.x - border}px;top:${box.y - border}px;width:${box.width + 2 * border}px;height:${box.height + 2 * border}px;border:${border}px solid ${color};margin:0;padding:0;background:none;`;
        const tag = document.createElement('div');
        tag.textContent = label;
        const labelHeight = 18;
        // Sayfanın en üstündeki kutuda etiket kutunun içine alınır
        const labelTop = box.y - border - labelHeight >= 0 ? box.y - border - labelHeight : box.y;
        tag.style.cssText = `position:absolute;left:${Math.max(0, box.x - border)}px;top:${labelTop}px;height:${labelHeight}px;margin:0;padding:0 4px;background:${color};color:#fff;font:bold 12px/${labelHeight}px Arial,Helvetica,sans-serif;white-space:nowrap;letter-spacing:0;text-transform:none;`;
        tag.className = 'ui-denetci-kanit-etiket';
        group.append(frame, tag);
        root.append(group);
      });
      document.documentElement.append(root);
    },
    { boxes: boxes.map((b) => ({ box: drawnBox(b.box), label: b.label })), attribute: OVERLAY_ATTRIBUTE, color: BOX_COLOR, border: BORDER_PX },
  );
}

/** Sadece verilen sıradaki kutuyu gösterir; `undefined` hepsini gösterir. */
async function showOnly(page: Page, index: number | undefined): Promise<void> {
  await page.evaluate(
    ({ attribute, index }) => {
      for (const group of Array.from(document.querySelectorAll<HTMLElement>(`[${attribute}] > [data-kanit-kutu]`))) {
        group.style.display = index === undefined || group.dataset.kanitKutu === String(index) ? '' : 'none';
      }
    },
    { attribute: OVERLAY_ATTRIBUTE, index },
  );
}

/** Kutuların kabını kaldırır; sayfa kanıttan önceki haline döner. */
export async function removeOverlay(page: Page): Promise<void> {
  await page.evaluate((attribute) => {
    for (const el of Array.from(document.querySelectorAll(`[${attribute}]`))) el.remove();
  }, OVERLAY_ATTRIBUTE);
}

/**
 * Kanıt görüntülerini alır. Kutulu bulgu yoksa düz tam sayfa görüntü alınır. Varsa kutular eklenir,
 * tam sayfa görüntü ve kutulu bulgu başına (en fazla `MAX_CROPS_PER_UNIT`) yakın görüntü alınır,
 * `Finding.screenshot` doldurulur ve kutular kaldırılır. Hata fırlatmaz: sorun `error`'a yazılır,
 * kutular eklenemezse düz görüntüye dönülür.
 */
export async function captureEvidence(page: Page, findings: Finding[], options: EvidenceOptions): Promise<EvidenceResult> {
  const boxes = overlayBoxes(findings);
  const errors: string[] = [];
  const shoot = async (file: string, clip?: Box): Promise<void> => {
    await page.screenshot({ path: path.join(options.reportDir, file), fullPage: true, ...(clip ? { clip } : {}) });
  };

  let overlaid = false;
  try {
    if (boxes.length > 0) {
      try {
        await page.evaluate(() => window.scrollTo(0, 0));
        await addOverlay(page, boxes);
        overlaid = true;
      } catch (cause) {
        errors.push(`Kanıt görüntüsü alınamadı: kutular eklenemedi, düz görüntü alındı (${errorText(cause)}).`);
        await removeOverlay(page).catch(() => undefined);
      }
    }

    try {
      await shoot(options.file);
    } catch (cause) {
      errors.push(`Ekran görüntüsü alınamadı: ${errorText(cause)}`);
      return { screenshot: '', error: errors.join('; ') };
    }

    if (overlaid) {
      const pageSize = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
      const keys = boxes.map((b) => boxKey(b.box));
      let crops = 0;
      for (const finding of findings) {
        if (finding.box === undefined || crops >= MAX_CROPS_PER_UNIT) continue;
        const clip = cropClip(finding.box, pageSize);
        if (clip === undefined) continue;
        const file = cropFileName(options.file, crops);
        crops++;
        try {
          await showOnly(page, keys.indexOf(boxKey(finding.box)));
          await shoot(file, clip);
          finding.screenshot = file;
        } catch (cause) {
          errors.push(`Kanıt görüntüsü alınamadı ('${finding.checkId}' yakın görüntüsü): ${errorText(cause)}`);
          break;
        }
      }
    }
  } finally {
    if (overlaid) {
      await removeOverlay(page).catch((cause: unknown) => {
        errors.push(`Kanıt kutuları kaldırılamadı: ${errorText(cause)}`);
      });
    }
  }
  const result: EvidenceResult = { screenshot: options.file };
  if (errors.length > 0) result.error = errors.join('; ');
  return result;
}
