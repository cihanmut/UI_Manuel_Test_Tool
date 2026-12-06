import type { Check, Finding, PageEvents } from '../types.js';

/** Mesaja ve anahtara giren metinlerin en fazla uzunluğu. */
export const MAX_TEXT_LENGTH = 200;

/** Chrome'un başarısız her istek için konsola yazdığı satır; istek ağ hatası olarak zaten raporlanır. */
const RESOURCE_CONSOLE_PREFIX = 'Failed to load resource';
/** İptal edilen istek (sayfadan çıkış, AbortController): hata sayılmaz. */
const ABORTED_ERROR = 'ERR_ABORTED';

type Kind = 'konsol' | 'js' | 'istek' | 'yanit';
const KIND_ORDER: readonly Kind[] = ['konsol', 'js', 'istek', 'yanit'];

interface Candidate {
  kind: Kind;
  key: string;
  message: string;
  /** `yok_sayilacak_hatalar` girdilerinin aranacağı metinler. */
  haystack: string[];
  details: Record<string, string | number>;
}

/**
 * Büyük-küçük harf duyarsız karşılaştırma için: küçük harfe çevirir ve Türkçe ı/İ'yi i'ye indirir
 * ("KONSOL HATASI" ile "konsol hatası" eşleşir, "FAVICON.ICO" ile "favicon.ico" da).
 */
export function foldCase(text: string): string {
  return text.toLowerCase().replace(/i\u0307/g, 'i').replace(/ı/g, 'i');
}

/** Tek satıra indirir, sondaki noktaları atar ve `MAX_TEXT_LENGTH`'te `…` ile keser. */
export function truncate(text: string): string {
  const single = text.replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
  return single.length > MAX_TEXT_LENGTH ? `${single.slice(0, MAX_TEXT_LENGTH - 1)}…` : single;
}

/** Tekilleştirme için URL: sorgu (`?…`) ve `#` atılır. */
export function urlKey(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.search = '';
    parsed.hash = '';
    return parsed.href;
  } catch {
    return url.split(/[?#]/)[0] ?? url;
  }
}

function candidates(events: PageEvents): Candidate[] {
  const list: Candidate[] = [];
  for (const { text, location } of events.consoleErrors) {
    if (text.startsWith(RESOURCE_CONSOLE_PREFIX)) continue;
    const shown = truncate(text);
    const details: Record<string, string | number> = {};
    if (location !== undefined) details.konum = location;
    list.push({
      kind: 'konsol',
      key: `konsol ${shown}`,
      message: `Konsolda hata var: ${shown}.`,
      haystack: [text, location ?? ''],
      details,
    });
  }
  for (const { message } of events.pageErrors) {
    const shown = truncate(message);
    list.push({
      kind: 'js',
      key: `js ${shown}`,
      message: `Yakalanmamış JavaScript hatası: ${shown}.`,
      haystack: [message],
      details: {},
    });
  }
  for (const { url, method, error } of events.failedRequests) {
    if (error.includes(ABORTED_ERROR)) continue;
    list.push({
      kind: 'istek',
      key: `istek ${method} ${truncate(urlKey(url))} ${error}`,
      message: `İstek tamamlanamadı (${error}): ${method} ${truncate(url)}.`,
      haystack: [url, error],
      details: { url },
    });
  }
  for (const { url, method, status } of events.errorResponses) {
    list.push({
      kind: 'yanit',
      key: `yanit ${status} ${method} ${truncate(urlKey(url))}`,
      message: `Sunucu ${status} yanıtı döndü: ${method} ${truncate(url)}.`,
      haystack: [url],
      details: { url, durum: status },
    });
  }
  return list;
}

/**
 * Toplanan sayfa olaylarını bulguya çevirir: `ignored` (yok_sayilacak_hatalar) girdileri büyük-küçük
 * harf duyarsız metin olarak aranıp elenir, aynı anahtarlı hatalar tek bulgu olur (`details.tekrar`).
 */
export function silentErrorFindings(events: PageEvents, ignored: readonly string[]): Finding[] {
  const patterns = ignored.map(foldCase).filter((entry) => entry !== '');
  const isIgnored = (candidate: Candidate): boolean =>
    candidate.haystack.some((text) => {
      const lower = foldCase(text);
      return patterns.some((pattern) => lower.includes(pattern));
    });

  const byKey = new Map<string, { candidate: Candidate; count: number }>();
  for (const candidate of candidates(events)) {
    if (isIgnored(candidate)) continue;
    const existing = byKey.get(candidate.key);
    if (existing) existing.count++;
    else byKey.set(candidate.key, { candidate, count: 1 });
  }

  const grouped = [...byKey.values()];
  return KIND_ORDER.flatMap((kind) =>
    grouped
      .filter(({ candidate }) => candidate.kind === kind)
      .map(
        ({ candidate, count }): Finding => ({
          checkId: 'sessiz-hata',
          severity: 'kritik',
          message: candidate.message,
          details: { tur: candidate.kind, anahtar: candidate.key, tekrar: count, ...candidate.details },
        }),
      ),
  );
}

/** Console hataları, yakalanmamış JS hataları, başarısız istekler ve 400 üstü yanıtlar. */
export const sessizHata: Check = {
  id: 'sessiz-hata',
  title: 'Sessiz hatalar',
  run({ events, settings }) {
    return Promise.resolve(silentErrorFindings(events, settings.ignoredErrors));
  },
};
