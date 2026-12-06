// Sayfa içi adımlar (İP-22): urller.txt'deki `adim` ve `bekle` anahtarları. Adımlı satırın her ekranı
// (sayfanın kendisi ve her adımdan sonraki ekran) ayrı birim olarak taranır.
import type { Locator, Page } from 'playwright';
import { findForbiddenWord } from '../config/settings.js';
import type { Finding, PageStep, PageStepKind, RunUnit, Stage, Target, UnitResult } from '../types.js';

/** Raporda adım etiketlerini ayıran işaret. */
export const STAGE_SEPARATOR = ' › ';

const SHORTHAND_KINDS = ['buton', 'sekme', 'baglanti', 'yazi'] as const satisfies readonly PageStepKind[];

/** Adım biçimlerinin kısa yardımı (hata mesajlarında). */
export const STEP_FORMS = `buton "Ad", sekme "Ad", baglanti "Ad", yazi "Metin" ya da bir seçici (ör. #detay-btn)`;

/** Yasak kelime mesajı: araç salt okunur çalışır (Değişmez kural 1). */
export function forbiddenStepMessage(what: string, word: string): string {
  return `${what} yasak bir kelime içeriyor ('${word}'). Araç salt okunur çalışır; kaydetme, onaylama, silme, gönderme ya da iptal adımı yazılamaz. Bu adımı kaldırın.`;
}

/**
 * `adim` değerini ayrıştırır. `buton "Ad"` gibi kısa yazımlar ya da doğrudan Playwright seçicisi.
 * Hatalıysa Türkçe mesaj (string) döner.
 */
export function parseStep(text: string): PageStep | string {
  const trimmed = text.trim();
  if (trimmed === '') return `adım boş. Biçimler: ${STEP_FORMS}.`;
  const space = trimmed.search(/\s/);
  const head = space === -1 ? trimmed : trimmed.slice(0, space);
  const kind = SHORTHAND_KINDS.find((candidate) => candidate === head);

  let step: PageStep;
  if (kind !== undefined && space !== -1) {
    const rest = trimmed.slice(space).trim();
    const quote = rest[0];
    if (quote !== '"' && quote !== "'") {
      return `'${trimmed}' adımında ad tırnak içinde yazılmalı. Örnek: ${kind} "Detay".`;
    }
    if (rest.length < 2 || !rest.endsWith(quote)) {
      return `'${trimmed}' adımında tırnak kapanmamış. Örnek: ${kind} "Detay".`;
    }
    const value = rest.slice(1, -1).trim();
    if (value === '') return `'${trimmed}' adımında ad boş. Tırnak içine ekrandaki yazıyı yazın.`;
    step = { text: trimmed, kind, value };
  } else {
    step = { text: trimmed, kind: 'secici', value: trimmed };
  }

  const word = findForbiddenWord(step.value);
  if (word !== undefined) return forbiddenStepMessage(`adım '${trimmed}'`, word);
  return step;
}

/** Adımın sayfadaki öğesi (ilk eşleşen). */
export function stepLocator(page: Page, step: PageStep): Locator {
  switch (step.kind) {
    case 'buton':
      return page.getByRole('button', { name: step.value, exact: true }).first();
    case 'sekme':
      return page.getByRole('tab', { name: step.value, exact: true }).first();
    case 'baglanti':
      return page.getByRole('link', { name: step.value, exact: true }).first();
    case 'yazi':
      return page.getByText(step.value, { exact: true }).first();
    case 'secici':
      return page.locator(step.value).first();
  }
}

/**
 * Tıklanacak öğenin görünen yazısında, `aria-label`, `title` ya da `value` değerinde yasak kelime
 * varsa o kelimeyi döndürür. Seçiciyle yanlışlıkla bir "Kaydet" butonu hedeflenirse tıklanmaz.
 */
export async function forbiddenWordOnElement(locator: Locator): Promise<string | undefined> {
  const texts = await locator.evaluate((element) => {
    const html = element as HTMLElement;
    const value = element instanceof HTMLInputElement || element instanceof HTMLButtonElement ? element.value : '';
    return [html.innerText, element.getAttribute('aria-label') ?? '', element.getAttribute('title') ?? '', value];
  });
  for (const text of texts) {
    const word = text === '' ? undefined : findForbiddenWord(text);
    if (word !== undefined) return word;
  }
  return undefined;
}

/** Adımın raporda görünen etiketi. */
export function stepLabel(step: PageStep): string {
  return step.value;
}

/** Hedefin taranacak ekranları: sayfanın kendisi (`undefined`) ve her adımdan sonraki ekran. */
export function stagesOf(target: Target): (Stage | undefined)[] {
  const steps = target.entry.steps ?? [];
  return [
    undefined,
    ...steps.map((_, index) => ({
      index: index + 1,
      label: steps.slice(0, index + 1).map(stepLabel).join(STAGE_SEPARATOR),
    })),
  ];
}

/** Birimin sayfa etiketi: adres, adımlı ekranda `adres › Detay › İlerle`. */
export function pageLabel(unit: { target: { url: string }; stage?: { label: string } }): string {
  return unit.stage === undefined ? unit.target.url : `${unit.target.url}${STAGE_SEPARATOR}${unit.stage.label}`;
}

function groupKey(unit: RunUnit): string {
  return [unit.target.product, unit.target.url, unit.target.entry.line, unit.viewport.label, unit.browser].join('\n');
}

function findingKey(finding: Finding): string {
  return `${finding.checkId}\n${finding.selector ?? String(finding.details?.anahtar ?? '')}`;
}

/**
 * Adımlı ekranlarda, aynı satır, ekran boyutu ve tarayıcının önceki (hatasız) ekranlarında zaten
 * bulunan bulguları atar: popup açıkken arkadaki sayfanın hatası her ekranda tekrar raporlanmasın.
 * Böylece her bulgu ilk göründüğü ekranda kalır. Sonuçların sırası korunur; yeni dizi döner.
 */
export function dropRepeatedStageFindings(results: readonly UnitResult[]): UnitResult[] {
  const seen = new Map<string, { index: number; keys: Set<string> }[]>();
  for (const result of results) {
    if (result.error !== undefined) continue;
    const group = seen.get(groupKey(result.unit)) ?? [];
    group.push({ index: result.unit.stage?.index ?? 0, keys: new Set(result.findings.map(findingKey)) });
    seen.set(groupKey(result.unit), group);
  }
  return results.map((result) => {
    const index = result.unit.stage?.index ?? 0;
    if (index === 0) return result;
    const earlier = (seen.get(groupKey(result.unit)) ?? []).filter((entry) => entry.index < index);
    if (earlier.length === 0) return result;
    const findings = result.findings.filter((finding) => !earlier.some((entry) => entry.keys.has(findingKey(finding))));
    return findings.length === result.findings.length ? result : { ...result, findings };
  });
}
