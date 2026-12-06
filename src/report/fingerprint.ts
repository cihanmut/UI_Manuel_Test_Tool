// Bulgu parmak izi (SPEC > Temel tipler): gizleme satırı (İP-12) ve karşılaştırma (İP-13) bunu kullanır.
import { createHash } from 'node:crypto';
import type { Finding, RunUnit } from '../types.js';

/** Parmak izi için gereken bulgu alanları (önceki `sonuc.json` gevşek okunduğunda da yeter). */
export type FingerprintFinding = Pick<Finding, 'checkId' | 'selector' | 'details'>;

/** Parmak izi için gereken birim alanları. */
export interface FingerprintUnit {
  target: Pick<RunUnit['target'], 'product' | 'url'>;
  viewport: Pick<RunUnit['viewport'], 'label'>;
  browser: string;
  /** Adımlı ekran (İP-22); yoksa sayfanın kendisi. */
  stage?: { label: string } | undefined;
}

/**
 * Birimin ortamdan bağımsız kimliği: ürün, yol (`pathname + search`), ekran etiketi ve tarayıcı, `\n` ile.
 * Adımlı ekranda sona adım etiketleri eklenir; adımsız birimlerin kimliği (ve parmak izleri) değişmez.
 */
export function unitKey(unit: FingerprintUnit): string {
  const url = new URL(unit.target.url);
  const parts = [unit.target.product, `${url.pathname}${url.search}`, unit.viewport.label, unit.browser];
  if (unit.stage !== undefined) parts.push(unit.stage.label);
  return parts.join('\n');
}

/** Parmak izinin uzunluğu (onaltılık karakter). */
export const FINGERPRINT_LENGTH = 16;

/**
 * `checkId + ürün + yol + ekran etiketi + tarayıcı + seçici` parçalarının SHA-1 özetinin ilk 16 hanesi.
 * Yol `pathname + search`'tür (`#` atılır, alan adı yoktur; test ve canlıda aynı kalır). Seçicisi olmayan
 * bulguda (ör. `sessiz-hata`) `details.anahtar` kullanılır. Ortam girdiye alınmaz: test ve canlı
 * raporları ayrı klasörlerde tutulur.
 */
export function fingerprint(finding: FingerprintFinding, unit: FingerprintUnit): string {
  const key = finding.selector ?? String(finding.details?.anahtar ?? '');
  const parts = [finding.checkId, unitKey(unit), key];
  return createHash('sha1').update(parts.join('\n'), 'utf8').digest('hex').slice(0, FINGERPRINT_LENGTH);
}
