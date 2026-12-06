// Metin kontrollerinin (bozuk-metin, turkce-karakter) ortak saf yardımcıları.
import type { Finding, Severity } from '../types.js';
import type { TextSample } from './dom.js';

/** Mesaja ve `details.metin`'e giren metnin en fazla uzunluğu. */
export const MAX_SHOWN_LENGTH = 120;

/** Tek satıra indirir ve `MAX_SHOWN_LENGTH`'te `…` ile keser. */
export function shorten(text: string): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > MAX_SHOWN_LENGTH ? `${single.slice(0, MAX_SHOWN_LENGTH - 1)}…` : single;
}

/** Öznitelikte bulunan için mesaj eki: " (placeholder özniteliği)"; görünür metinde boş. */
export function sourceSuffix(sample: Pick<TextSample, 'source'>): string {
  return sample.source === 'metin' ? '' : ` (${sample.source} özniteliği)`;
}

const URL_PATTERN = /\b(?:https?|ftp):\/\/[^\s"'<>]+|\bwww\.[^\s"'<>]+/gi;
const EMAIL_PATTERN = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
/** Protokolsüz alan adı: son parçası bilinen bir üst alan adı (ör. seffaflik.epias.com.tr). */
const HOST_PATTERN =
  /(?<![\p{L}\p{N}_.-])(?:[a-z0-9-]+\.)+(?:com|net|org|gov|edu|mil|int|info|biz|io|co|tr|eu|de|uk|us|app|dev)(?![\p{L}\p{N}_-])(?:\/[^\s"'<>]*)?/giu;

/** URL'leri, e-postaları ve alan adlarını boşlukla değiştirir: içlerindeki noktalar ve kelimeler bulgu sayılmaz. */
export function stripLinks(text: string): string {
  return text.replace(URL_PATTERN, ' ').replace(EMAIL_PATTERN, ' ').replace(HOST_PATTERN, ' ');
}

export interface TextCandidate {
  /** Bulgunun seçici ve kutusu bu öğeden alınır. */
  sample: Pick<TextSample, 'selector' | 'box'>;
  /** Tekilleştirme anahtarı: aynı anahtarlı adaylar tek bulgu olur. */
  key: string;
  message: string;
  details: Record<string, string | number>;
  /** Verilirse `groupFindings`'in önemi yerine geçer. */
  severity?: Severity;
}

/**
 * Adayları bulguya çevirir: aynı anahtarlılar tek bulgu olur (ilk öğenin seçici ve kutusu,
 * `details.tekrar` sayısı), sıra ilk görülme sırasıdır.
 */
export function groupFindings(checkId: string, severity: Severity, candidates: readonly TextCandidate[]): Finding[] {
  const byKey = new Map<string, { candidate: TextCandidate; count: number }>();
  for (const candidate of candidates) {
    const existing = byKey.get(candidate.key);
    if (existing) existing.count++;
    else byKey.set(candidate.key, { candidate, count: 1 });
  }
  return [...byKey.values()].map(({ candidate, count }) => ({
    checkId,
    severity: candidate.severity ?? severity,
    message: candidate.message,
    selector: candidate.sample.selector,
    box: candidate.sample.box,
    details: { ...candidate.details, tekrar: count },
  }));
}
