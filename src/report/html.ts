// HTML rapor (İP-12): `RunResult`'tan dış bağımlılığı olmayan, çevrimdışı açılan `rapor.html`.
// Görseller rapor klasörüne göreli yolla bağlanır; klasör taşınınca da açılır.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserName, Finding, RunResult, Severity, UnitResult } from '../types.js';
import { REPORT_CSS, REPORT_SCRIPT } from './assets.js';
import { pageLabel } from '../runner/steps.js';
import { fingerprint } from './fingerprint.js';
import type { Suppression } from './suppressions.js';

/** Rapor klasöründeki HTML rapor dosyası. */
export const REPORT_FILE = 'rapor.html';

/** Bulgunun önceki çalıştırmaya ve gizlenenler.txt'ye göre durumu (İP-13, `compareRuns`). */
export type FindingStatus = 'yeni' | 'devam-eden' | 'gizlenen';

/** Karşılaştırma sonucu: parmak izi → durum, artı bu çalıştırmada görülmeyen (çözülen) bulgu sayısı. */
export interface ReportComparison {
  statuses: ReadonlyMap<string, FindingStatus>;
  resolved: number;
  /** Geçerli gizlemeler (parmak izi → satır); kartta tarih ve gerekçe gösterilir. */
  suppressed?: ReadonlyMap<string, Suppression>;
  /** Süresi dolmuş gizlemeler; kartta not gösterilir. */
  expired?: ReadonlyMap<string, Suppression>;
  /** Karşılaştırılan önceki çalıştırmanın klasör adı; yoksa önceki çalıştırma bulunamadı. */
  previous?: string;
}

/** Karşılaştırma verilmezse önceki çalıştırma yokmuş gibi: hepsi yeni, çözülen 0. */
const NO_COMPARISON: ReportComparison = { statuses: new Map(), resolved: 0 };

const SEVERITIES: readonly Severity[] = ['kritik', 'orta', 'bilgi'];
const SEVERITY_RANK: Record<Severity, number> = { kritik: 0, orta: 1, bilgi: 2 };
const BROWSER_LABEL: Record<BrowserName, string> = { chrome: 'Chrome', msedge: 'Edge' };
const STATUS_LABEL: Record<FindingStatus, string> = { yeni: 'yeni', 'devam-eden': 'devam eden', gizlenen: 'gizlenen' };
const STATUS_RANK: Record<FindingStatus, number> = { yeni: 0, 'devam-eden': 1, gizlenen: 2 };

export interface ReportSummary {
  /** Farklı adres sayısı. */
  pages: number;
  units: number;
  failedUnits: number;
  /** Bütün bulgular (gizlenenler dahil). */
  findings: number;
  /** Gizlenmeyen bulguların önem dağılımı. */
  bySeverity: Record<Severity, number>;
  newFindings: number;
  ongoing: number;
  suppressed: number;
  resolved: number;
  durationMs: number;
}

/** HTML metni ve öznitelik değeri için kaçışlama. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

/** Yerel saatle `2026-12-05 14:30`. */
export function formatLocalTime(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `850 ms` → "1 sn", `192000` → "3 dk 12 sn", `3_900_000` → "1 sa 5 dk". */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} sn`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} dk ${seconds % 60} sn`;
  return `${Math.floor(minutes / 60)} sa ${minutes % 60} dk`;
}

function statusOf(comparison: ReportComparison, finding: Finding, unit: UnitResult): FindingStatus {
  return comparison.statuses.get(fingerprint(finding, unit.unit)) ?? 'yeni';
}

export function summarize(result: RunResult, comparison: ReportComparison = NO_COMPARISON): ReportSummary {
  const bySeverity: Record<Severity, number> = { kritik: 0, orta: 0, bilgi: 0 };
  const byStatus: Record<FindingStatus, number> = { yeni: 0, 'devam-eden': 0, gizlenen: 0 };
  let findings = 0;
  for (const unit of result.units) {
    for (const finding of unit.findings) {
      findings++;
      const status = statusOf(comparison, finding, unit);
      byStatus[status]++;
      if (status !== 'gizlenen') bySeverity[finding.severity]++;
    }
  }
  return {
    pages: new Set(result.units.map((unit) => unit.unit.target.url)).size,
    units: result.units.length,
    failedUnits: result.units.filter((unit) => unit.error !== undefined).length,
    findings,
    bySeverity,
    newFindings: byStatus.yeni,
    ongoing: byStatus['devam-eden'],
    suppressed: byStatus.gizlenen,
    resolved: comparison.resolved,
    durationMs: Math.max(0, Date.parse(result.finishedAt) - Date.parse(result.startedAt)),
  };
}

/** Kopyala butonunun panoya koyduğu hata kaydı metni. */
export function issueText(result: RunResult, unit: UnitResult, finding: Finding): string {
  const { target, viewport, browser } = unit.unit;
  const lines = [
    `[${finding.severity}] ${finding.checkId}: ${finding.message}`,
    `Adres: ${target.url}`,
    ...(unit.unit.stage === undefined ? [] : [`Adımlar: ${unit.unit.stage.label}`]),
    `Ekran: ${viewport.label} · Tarayıcı: ${browser} · Ortam: ${result.env} · İşletim sistemi: ${result.os}`,
  ];
  if (finding.selector !== undefined) lines.push(`Seçici: ${finding.selector}`);
  const details = Object.entries(finding.details ?? {});
  if (details.length > 0) lines.push(`Ayrıntılar: ${details.map(([key, value]) => `${key}=${value}`).join(', ')}`);
  const image = finding.screenshot ?? unit.screenshot;
  if (image !== '') lines.push(`Görüntü: ${image}`);
  lines.push(`Tarih: ${formatLocalTime(result.startedAt)}`);
  lines.push(`Parmak izi: ${fingerprint(finding, unit.unit)}`);
  return lines.join('\n');
}

const unitAnchor = (index: number): string => `birim-${pad(index + 1, 3)}`;

function worstSeverity(findings: readonly Finding[]): Severity | undefined {
  return [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])[0]?.severity;
}

function renderSummary(result: RunResult, summary: ReportSummary): string {
  const tile = (value: string | number, label: string): string =>
    `<div><b>${escapeHtml(String(value))}</b><span>${escapeHtml(label)}</span></div>`;
  return `<div class="ozet" id="ozet">
${tile(summary.pages, 'sayfa')}
${tile(summary.units, 'birim (sayfa × ekran × tarayıcı)')}
${tile(summary.failedUnits, 'hatalı birim')}
${tile(summary.bySeverity.kritik, 'kritik')}
${tile(summary.bySeverity.orta, 'orta')}
${tile(summary.bySeverity.bilgi, 'bilgi')}
${tile(summary.newFindings, 'yeni')}
${tile(summary.ongoing, 'devam eden')}
${tile(summary.resolved, 'çözülen')}
${tile(summary.suppressed, 'gizlenen')}
${tile(formatDuration(summary.durationMs), 'süre')}
${tile(result.env, 'ortam')}
${tile(result.os, 'işletim sistemi')}
</div>`;
}

function renderMatrix(result: RunResult, comparison: ReportComparison): string {
  // Satır: sayfa ya da adımlı ekran (`adres › Detay`), İP-22.
  const pages = [...new Set(result.units.map((unit) => pageLabel(unit.unit)))];
  const labels = [...new Set(result.units.map((unit) => unit.unit.viewport.label))];
  const head = `<tr><th>Adres</th>${labels.map((label) => `<th>${escapeHtml(label)}</th>`).join('')}</tr>`;
  const rows = pages.map((page) => {
    const cells = labels.map((label) => {
      const badges = result.units.flatMap((unit, index) => {
        if (pageLabel(unit.unit) !== page || unit.unit.viewport.label !== label) return [];
        const browser = BROWSER_LABEL[unit.unit.browser];
        const shown = unit.findings.filter((finding) => statusOf(comparison, finding, unit) !== 'gizlenen');
        const worst = worstSeverity(shown);
        const cls = unit.error !== undefined ? 'hata' : worst === undefined ? 'temiz' : `onem-${worst}`;
        const text = unit.error !== undefined ? `${browser} hata` : `${browser} ${shown.length}`;
        return [`<a class="rozet ${cls}" href="#${unitAnchor(index)}">${escapeHtml(text)}</a>`];
      });
      return `<td>${badges.length > 0 ? badges.join('') : '—'}</td>`;
    });
    return `<tr><td class="adres">${escapeHtml(page)}</td>${cells.join('')}</tr>`;
  });
  return `<table class="matris" id="matris">\n${head}\n${rows.join('\n')}\n</table>`;
}

function renderFilters(summary: ReportSummary): string {
  const boxes = SEVERITIES.map(
    (severity) => `<label><input type="checkbox" data-filtre-onem="${severity}" checked> ${severity}</label>`,
  ).join('\n');
  return `<div class="filtreler">
<strong>Önem:</strong>
${boxes}
<label><input type="checkbox" id="sadece-yeniler"> Sadece yeniler</label>
<label><input type="checkbox" id="gizlenenleri-goster"> Gizlenenleri göster (${summary.suppressed})</label>
<span id="gorunen-sayi">${summary.findings - summary.suppressed} bulgu gösteriliyor</span>
</div>`;
}

function renderFinding(result: RunResult, unit: UnitResult, finding: Finding, comparison: ReportComparison): string {
  const status = statusOf(comparison, finding, unit);
  const print = fingerprint(finding, unit.unit);
  const parts = [
    `<article class="bulgu" data-onem="${finding.severity}" data-durum="${status}" data-iz="${print}">`,
    `<header><span class="onem onem-${finding.severity}">${finding.severity}</span><span class="durum durum-${status}">${STATUS_LABEL[status]}</span><code>${escapeHtml(finding.checkId)}</code></header>`,
    `<p class="mesaj">${escapeHtml(finding.message)}</p>`,
  ];
  const suppression = comparison.suppressed?.get(print);
  if (status === 'gizlenen' && suppression !== undefined) {
    parts.push(
      `<p class="gizleme">Gizlendi (${escapeHtml(suppression.date)}): ${escapeHtml(suppression.reason)}</p>`,
    );
  }
  const expired = comparison.expired?.get(print);
  if (status !== 'gizlenen' && expired !== undefined) {
    parts.push(
      `<p class="gizleme suresi-doldu">Gizleme süresi doldu (${escapeHtml(expired.date)}): ${escapeHtml(expired.reason)}</p>`,
    );
  }
  const rows: string[] = [];
  if (finding.selector !== undefined) rows.push(`<tr><td>seçici</td><td><code>${escapeHtml(finding.selector)}</code></td></tr>`);
  for (const [key, value] of Object.entries(finding.details ?? {})) {
    rows.push(`<tr><td>${escapeHtml(key)}</td><td>${escapeHtml(String(value))}</td></tr>`);
  }
  if (rows.length > 0) parts.push(`<table class="ayrinti">${rows.join('')}</table>`);
  if (finding.screenshot !== undefined) {
    const full = unit.screenshot === '' ? finding.screenshot : unit.screenshot;
    parts.push(
      `<a class="gorsel" href="${escapeHtml(full)}" target="_blank" title="Tam sayfa görüntüyü aç"><img src="${escapeHtml(finding.screenshot)}" loading="lazy" alt="${escapeHtml(`${finding.checkId} yakın görüntüsü`)}"></a>`,
    );
  } else if (unit.screenshot !== '') {
    parts.push(`<p><a href="${escapeHtml(unit.screenshot)}" target="_blank">Tam sayfa görüntüde göster</a></p>`);
  }
  parts.push(
    `<footer class="islem"><code class="iz" title="Parmak izi">${print}</code><button type="button" data-kopyala="${escapeHtml(issueText(result, unit, finding))}">Kopyala</button><button type="button" data-gizle="${print}">Gizle</button><span class="bildirim" aria-live="polite"></span></footer>`,
    `<textarea class="elle" readonly hidden></textarea>`,
    `</article>`,
  );
  return parts.join('\n');
}

function renderUnit(result: RunResult, unit: UnitResult, index: number, comparison: ReportComparison): string {
  const { viewport, browser } = unit.unit;
  const failed = unit.error !== undefined;
  const meta = [`Süre ${formatDuration(unit.durationMs)}`];
  if (unit.screenshot !== '') meta.push(`<a href="${escapeHtml(unit.screenshot)}" target="_blank">Tam sayfa görüntü</a>`);
  const findings = unit.findings
    .map((finding, order) => ({ finding, order }))
    .map((item) => ({ ...item, rank: STATUS_RANK[statusOf(comparison, item.finding, unit)] }))
    .sort(
      (a, b) =>
        a.rank - b.rank || SEVERITY_RANK[a.finding.severity] - SEVERITY_RANK[b.finding.severity] || a.order - b.order,
    )
    .map(({ finding }) => renderFinding(result, unit, finding, comparison));
  return [
    `<section class="birim" id="${unitAnchor(index)}" data-hata="${failed ? '1' : '0'}">`,
    `<h3>${escapeHtml(pageLabel(unit.unit))} · ${escapeHtml(viewport.label)} · ${BROWSER_LABEL[browser]}</h3>`,
    `<p class="meta">${meta.join(' · ')}</p>`,
    failed ? `<p class="birim-hata">Hata: ${escapeHtml(unit.error ?? '')}</p>` : '',
    !failed && findings.length === 0 ? '<p class="bos">Bulgu yok.</p>' : '',
    ...findings,
    '</section>',
  ]
    .filter((part) => part !== '')
    .join('\n');
}

/** Raporun tam HTML'i; saf fonksiyon (dosya okumaz, yazmaz). */
export function renderReport(result: RunResult, comparison: ReportComparison = NO_COMPARISON): string {
  const summary = summarize(result, comparison);
  const title = `UI Denetçisi Raporu — ${result.env} · ${result.os} · ${formatLocalTime(result.startedAt)}`;
  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${REPORT_CSS}</style>
</head>
<body>
<header class="ust"><h1>UI Denetçisi Raporu</h1><p>Başlangıç ${escapeHtml(formatLocalTime(result.startedAt))} · ortam ${escapeHtml(result.env)} · ${escapeHtml(result.os)}</p>
<p id="karsilastirma">${comparison.previous === undefined ? 'Önceki çalıştırma yok; bütün bulgular yeni sayıldı.' : `Karşılaştırılan çalıştırma: ${escapeHtml(comparison.previous)}`}</p></header>
<main>
<h2>Özet</h2>
${renderSummary(result, summary)}
<h2>Sayfa × ekran</h2>
${renderMatrix(result, comparison)}
<h2>Bulgular</h2>
${renderFilters(summary)}
${result.units.map((unit, index) => renderUnit(result, unit, index, comparison)).join('\n')}
</main>
<script>${REPORT_SCRIPT}</script>
</body>
</html>
`;
}

/** `rapor.html`'i rapor klasörüne yazar ve dosyanın yolunu döner. */
export function writeReport(reportDir: string, result: RunResult, comparison?: ReportComparison): string {
  const file = path.join(reportDir, REPORT_FILE);
  writeFileSync(file, renderReport(result, comparison), 'utf8');
  return file;
}
