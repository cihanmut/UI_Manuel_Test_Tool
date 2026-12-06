import type { Check, Finding } from '../types.js';
import { collectTextSamples, toRegexSource, type TextSample } from './dom.js';
import { groupFindings, shorten, sourceSuffix, type TextCandidate } from './text-findings.js';

/**
 * Sabit kalıp listesi (docs/SPEC.md > Kontroller > turkce-karakter): UTF-8 Türkçe harflerin
 * Windows-1252 / Latin-1 sanılmasıyla oluşan çiftler ve yerine konan karakter (U+FFFD).
 */
export const MOJIBAKE_PATTERNS: readonly string[] = [
  'Ã§', // ç
  'Ã‡', // Ç
  'ÄŸ', // ğ
  'Äž', // Ğ
  'Ä±', // ı
  'Ä°', // İ
  'Ã¶', // ö
  'Ã–', // Ö
  'ÅŸ', // ş
  'Åž', // Ş
  'Ã¼', // ü
  'Ãœ', // Ü
  '�', // �
];

/** Latin-1 olarak okunan UTF-8: Ã, Ä ya da Å'den sonra C1 kontrol karakteri. */
const LATIN1_CONTROL = /[ÃÄÅ][\u0080-\u009F]/;

const PREFILTER = /[ÃÄÅ�]/;

/** Metindeki bozuk kalıplar, listedeki sırayla. */
export function mojibakeIn(text: string): string[] {
  const found = MOJIBAKE_PATTERNS.filter((pattern) => text.includes(pattern));
  const control = LATIN1_CONTROL.exec(text);
  if (control) found.push(control[0]);
  return found;
}

/** Toplanan metinleri bulguya çevirir; kod blokları da taranır (SPEC'te istisna yok). */
export function mojibakeFindings(samples: readonly TextSample[]): Finding[] {
  const candidates: TextCandidate[] = [];
  for (const sample of samples) {
    const found = mojibakeIn(sample.text);
    if (found.length === 0) continue;
    const shown = shorten(sample.text);
    candidates.push({
      sample,
      key: `${sample.source} ${shown}`,
      message: `Bozuk Türkçe karakter: "${shown}"${sourceSuffix(sample)}.`,
      details: { desen: found.join(' '), metin: shown, kaynak: sample.source },
    });
  }
  return groupFindings('turkce-karakter', 'kritik', candidates);
}

/** Bozuk kodlama kalıpları (Ã¼, Ä±, Åž…) ve � karakteri. */
export const turkceKarakter: Check = {
  id: 'turkce-karakter',
  title: 'Türkçe karakter bozulması',
  async run({ page }) {
    return mojibakeFindings(await collectTextSamples(page, toRegexSource(PREFILTER)));
  },
};
