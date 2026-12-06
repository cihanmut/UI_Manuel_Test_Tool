import type { Check, Finding } from '../types.js';
import { collectTextSamples, toRegexSource, type TextSample } from './dom.js';
import { groupFindings, shorten, sourceSuffix, stripLinks, type TextCandidate } from './text-findings.js';

export interface BrokenTextPattern {
  /** `details.desen` değeri. */
  id: string;
  regex: RegExp;
  /** Türkçe tek cümle; `found` eşleşen parça, `shown` kısaltılmış metin. */
  message(found: string, shown: string, suffix: string): string;
}

/** Dosya adı gibi görünen 3 parçalı metinler (jquery.min.js) anahtar sayılmaz. */
const FILE_EXTENSIONS = /\.(?:js|mjs|css|html?|json|xml|pdf|png|jpe?g|gif|svg|webp|csv|txt|zip|xlsx?|docx?|pptx?)$/i;

/** Kelime sınırı: Türkçe harfler de harf sayılır. */
const word = (text: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}_])${text}(?![\\p{L}\\p{N}_])`, 'u');

/**
 * Sabit desen listesi (docs/SPEC.md > Kontroller > bozuk-metin). Ham çeviri anahtarı: en az 3 parça,
 * küçük harfle başlar, sonraki parçalar harf ya da `_` ile başlar (v1.2.3, 3.400,00 eşleşmez).
 */
export const BROKEN_TEXT_PATTERNS: readonly BrokenTextPattern[] = [
  {
    id: 'anahtar',
    regex: /(?<![\p{L}\p{N}_.@/-])[a-z][a-zA-Z0-9_-]*(?:\.[a-zA-Z_][a-zA-Z0-9_-]*){2,}(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}_])/u,
    message: (found, _shown, suffix) => `Ham çeviri anahtarı görünüyor: "${found}"${suffix}.`,
  },
  {
    id: 'undefined',
    regex: word('undefined'),
    message: (_found, shown, suffix) => `Sayfada 'undefined' görünüyor: "${shown}"${suffix}.`,
  },
  {
    id: 'NaN',
    regex: word('NaN'),
    message: (_found, shown, suffix) => `Sayfada 'NaN' görünüyor: "${shown}"${suffix}.`,
  },
  {
    id: 'null',
    regex: word('null'),
    message: (_found, shown, suffix) => `Sayfada 'null' görünüyor: "${shown}"${suffix}.`,
  },
  {
    id: '[object Object]',
    regex: /\[object Object\]/,
    message: (_found, shown, suffix) => `Sayfada '[object Object]' görünüyor: "${shown}"${suffix}.`,
  },
  {
    id: 'Invalid Date',
    regex: word('Invalid Date'),
    message: (_found, shown, suffix) => `Sayfada 'Invalid Date' görünüyor: "${shown}"${suffix}.`,
  },
  {
    id: 'sablon',
    regex: /\{\{[^{}]*\}\}/,
    message: (found, _shown, suffix) => `Doldurulmamış şablon ifadesi görünüyor: "${shorten(found)}"${suffix}.`,
  },
];

/** Tarayıcıda ön eleme: desenlerden birine uyabilecek metinler (gevşek). */
const PREFILTER = /[a-z][\w-]*\.[a-zA-Z_][\w-]*\.[a-zA-Z_]|undefined|NaN|null|\[object Object\]|Invalid Date|\{\{/;

function findPattern(pattern: BrokenTextPattern, text: string): string | undefined {
  const match = pattern.regex.exec(text);
  if (!match) return undefined;
  if (pattern.id === 'anahtar') {
    // Dosya adı gibi olanı atla, sonraki eşleşmeye bak
    const global = new RegExp(pattern.regex.source, `${pattern.regex.flags}g`);
    for (const found of text.matchAll(global)) {
      if (!FILE_EXTENSIONS.test(found[0])) return found[0];
    }
    return undefined;
  }
  return match[0];
}

/** Toplanan metinleri bulguya çevirir; kod bloğundaki metin, URL, e-posta ve alan adları elenir. */
export function brokenTextFindings(samples: readonly TextSample[]): Finding[] {
  const candidates: TextCandidate[] = [];
  for (const sample of samples) {
    if (sample.inCode) continue;
    const text = stripLinks(sample.text);
    const shown = shorten(sample.text);
    for (const pattern of BROKEN_TEXT_PATTERNS) {
      const found = findPattern(pattern, text);
      if (found === undefined) continue;
      candidates.push({
        sample,
        key: `${pattern.id} ${sample.source} ${shown}`,
        message: pattern.message(found, shown, sourceSuffix(sample)),
        details: { desen: pattern.id, metin: shown, kaynak: sample.source },
      });
    }
  }
  return groupFindings('bozuk-metin', 'kritik', candidates);
}

/** Görünür metinde ve özniteliklerde ham anahtar, undefined, NaN, null, [object Object], Invalid Date, {{...}}. */
export const bozukMetin: Check = {
  id: 'bozuk-metin',
  title: 'Bozuk metin',
  async run({ page }) {
    return brokenTextFindings(await collectTextSamples(page, toRegexSource(PREFILTER)));
  },
};
