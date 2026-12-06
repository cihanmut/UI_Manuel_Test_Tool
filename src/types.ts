// Temel tipler (docs/SPEC.md > Teknik mimari > Temel tipler).
import type { Page } from 'playwright';
import type { Settings } from './config/settings.js';

export type Severity = 'kritik' | 'orta' | 'bilgi';
export type EnvName = 'test' | 'canli';
export type BrowserName = 'chrome' | 'msedge';

/** Adımın hedef türü: kısa yazımlar (`buton "Ad"` gibi) ya da doğrudan Playwright seçicisi. */
export type PageStepKind = 'buton' | 'sekme' | 'baglanti' | 'yazi' | 'secici';

/** urller.txt'deki bir `adim` (İP-22): sayfada sırayla tıklanır, ardından gelen ekran ayrıca kontrol edilir. */
export interface PageStep {
  /** Satırda yazıldığı gibi, ör. `buton "Detay"`. */
  text: string;
  kind: PageStepKind;
  /** Kısa yazımda görünen ad, `secici`'de seçici. Raporda adım etiketi olarak da kullanılır. */
  value: string;
  /** Tıklamadan sonra görünmesi beklenen öğenin seçicisi (`bekle`). */
  wait?: string;
}

export interface UrlEntry {
  raw: string;
  line: number;
  ready?: string;
  screens: 'varsayilan' | 'tumu';
  /** Sayfa içi adımlar; yoksa alan yazılmaz. */
  steps?: PageStep[];
}

export interface Target {
  product: string;
  env: EnvName;
  url: string;
  entry: UrlEntry;
}

export interface Viewport {
  label: string;
  width: number;
  height: number;
  scale: number;
}

/** Adımlı satırda, sayfanın kendisinden sonraki ekranlardan biri (İP-22). */
export interface Stage {
  /** Uygulanan adım sayısı (1'den). */
  index: number;
  /** Uygulanan adımların etiketleri, ör. `Detay › İlerle`. */
  label: string;
}

export interface RunUnit {
  target: Target;
  viewport: Viewport;
  browser: BrowserName;
  /** Yoksa sayfanın kendisi; varsa ilk `stage.index` adım uygulanmış ekran. */
  stage?: Stage;
}

export interface Finding {
  checkId: string;
  severity: Severity;
  message: string;
  selector?: string;
  box?: { x: number; y: number; width: number; height: number };
  details?: Record<string, string | number>;
  /** Bulgunun kırmızı kutulu yakın görüntüsü, rapor klasörüne göreli (İP-11); `box` yoksa olmaz. */
  screenshot?: string;
}

/** Sayfa açıldığı andan kontrollere kadar toplanan ham olaylar; filtrelenmez (İP-07 filtreler). */
export interface PageEvents {
  /** `console.error` mesajları. */
  consoleErrors: { text: string; location?: string }[];
  /** Yakalanmamış JavaScript hataları. */
  pageErrors: { message: string }[];
  /** Hiç yanıt alamayan istekler (bağlantı hatası, iptal). */
  failedRequests: { url: string; method: string; error: string }[];
  /** Durum kodu 400 ve üstü yanıtlar. */
  errorResponses: { url: string; method: string; status: number }[];
}

export interface CheckContext {
  page: Page;
  unit: RunUnit;
  settings: Settings;
  events: PageEvents;
}

export interface Check {
  /** Kebab-case kimlik, ör. 'yatay-tasma'; `kapali_kontroller`'de bu ad yazılır. */
  id: string;
  /** Türkçe başlık. */
  title: string;
  run(ctx: CheckContext): Promise<Finding[]>;
}

export interface UnitResult {
  unit: RunUnit;
  findings: Finding[];
  screenshot: string;
  durationMs: number;
  error?: string;
}

export interface RunResult {
  startedAt: string;
  /** Taramanın bittiği an; rapordaki süre `finishedAt - startedAt`'tır (İP-12). */
  finishedAt: string;
  env: EnvName;
  os: 'windows' | 'macos';
  units: UnitResult[];
}
