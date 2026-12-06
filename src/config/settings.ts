import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isMap, isPair, isScalar, isSeq, LineCounter, parseDocument, type Document } from 'yaml';
import { z } from 'zod';
import type { BrowserName, EnvName, Viewport } from '../types.js';
import { ConfigError, isHttpUrl, type ConfigIssue } from './configError.js';

// ---------------------------------------------------------------------------
// Dışa açılan tipler (kodda İngilizce; ayarlar.yaml anahtarları Türkçe)
// ---------------------------------------------------------------------------

export interface LoginSettings {
  url?: string;
  usernameField?: string;
  passwordField?: string;
  successSelector?: string;
}

export interface ProductSettings {
  live: string;
  test?: string;
  login?: LoginSettings;
}

export type PreStep =
  | { action: 'click'; target: string }
  | { action: 'select'; target: string; value: string };

export interface PageSettings {
  preSteps: PreStep[];
}

export interface Settings {
  env: EnvName;
  products: Record<string, ProductSettings>;
  viewports: Viewport[];
  extraViewports: Viewport[];
  browsers: BrowserName[];
  edgeViewports: Viewport[];
  parallel: number;
  disabledChecks: string[];
  ignoredErrors: string[];
  mask: string[];
  blockedUrls: string[];
  pages: Record<string, PageSettings>;
}

export const SETTINGS_FILE = 'ayarlar.yaml';

export const DEFAULTS = {
  ortam: 'test',
  ekranlar: ['1920x1080', '1536x864@1.25', '1366x768', '1280x720'],
  ek_ekranlar: ['768x1024', '390x844'],
  tarayicilar: ['chrome', 'msedge'],
  edge_ekranlari: ['1920x1080', '1366x768'],
  paralel: 4,
  kapali_kontroller: [],
  yok_sayilacak_hatalar: ['favicon.ico'],
  maskele: [],
  engelli_adresler: [],
} as const;

// ---------------------------------------------------------------------------
// Ekran tanımı
// ---------------------------------------------------------------------------

const VIEWPORT_PATTERN = /^(\d+)x(\d+)(?:@(\d+(?:\.\d+)?))?$/;

/** `1920x1080` ya da `1536x864@1.25` biçimini çevirir; geçersizse undefined döner. */
export function parseViewport(text: string): Viewport | undefined {
  const match = VIEWPORT_PATTERN.exec(text.trim());
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  const scale = match[3] === undefined ? 1 : Number(match[3]);
  if (width <= 0 || height <= 0 || scale <= 0) return undefined;
  const label = scale === 1 ? `${width}x${height}` : `${width}x${height}@${scale}`;
  return { label, width, height, scale };
}

// ---------------------------------------------------------------------------
// Ön adımlar ve yasak hedefler
// ---------------------------------------------------------------------------

/**
 * Hedefte bir kelimenin başında geçen bu kökler reddedilir (Değişmez kural 1).
 * Türkçe kökler, ASCII yazımları ve İngilizce karşılıkları birlikte tutulur.
 */
export const FORBIDDEN_STEP_WORDS = [
  'kaydet',
  'onayla',
  'sil',
  'gönder',
  'gonder',
  'iptal',
  'save',
  'delete',
  'submit',
  'confirm',
  'cancel',
] as const;

/** Hedefte yasak bir kök kelime başında geçiyorsa o kökü döndürür. */
export function findForbiddenWord(target: string): string | undefined {
  // camelCase sınırlarını kelime sınırı say: "btnSave" → "btn Save".
  const spaced = target.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
  // Türkçe ve İngilizce küçük harf çevirisi farklı ("SUBMIT" → "submıt"), ikisine de bak.
  const variants = [spaced.toLocaleLowerCase('tr-TR'), spaced.toLowerCase()];
  return FORBIDDEN_STEP_WORDS.find((word) => {
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${word}`, 'u');
    return variants.some((variant) => pattern.test(variant));
  });
}

function forbiddenMessage(target: string, word: string): string {
  return `ön adım hedefi '${target}' yasak bir kelime içeriyor ('${word}'). Araç salt okunur çalışır; kaydetme, onaylama, silme, gönderme ya da iptal adımı yazılamaz. Bu adımı kaldırın.`;
}

const STEP_HELP = "Biçim: '- tikla: \"<seçici>\"' ya da '- sec: { hedef: \"<seçici>\", deger: \"<değer>\" }'.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

const preStepSchema = z.unknown().transform((value, ctx): PreStep => {
  const fail = (message: string, issuePath: PropertyKey[] = []): typeof z.NEVER => {
    ctx.addIssue({ code: 'custom', message, input: value, path: issuePath });
    return z.NEVER;
  };

  if (!isRecord(value)) return fail(`ön adım geçersiz. ${STEP_HELP}`);
  const keys = Object.keys(value);
  if (keys.length !== 1 || (keys[0] !== 'tikla' && keys[0] !== 'sec')) {
    return fail(`ön adımda tek bir 'tikla' ya da 'sec' anahtarı olmalı. ${STEP_HELP}`);
  }

  if (keys[0] === 'tikla') {
    const target = value.tikla;
    if (!nonEmptyString(target)) return fail(`'tikla' bir seçici olmalı. ${STEP_HELP}`, ['tikla']);
    const word = findForbiddenWord(target);
    if (word !== undefined) return fail(forbiddenMessage(target, word), ['tikla']);
    return { action: 'click', target };
  }

  const select = value.sec;
  if (!isRecord(select)) return fail(`'sec' adımı 'hedef' ve 'deger' içermeli. ${STEP_HELP}`, ['sec']);
  const unknownKeys = Object.keys(select).filter((key) => key !== 'hedef' && key !== 'deger');
  if (unknownKeys.length > 0) {
    return fail(
      `'sec' adımında bilinmeyen anahtar: ${unknownKeys.join(', ')}. Geçerli anahtarlar: hedef, deger.`,
      ['sec', unknownKeys[0] ?? ''],
    );
  }
  const { hedef, deger } = select;
  if (!nonEmptyString(hedef)) return fail(`'sec.hedef' bir seçici olmalı. ${STEP_HELP}`, ['sec']);
  if (typeof deger !== 'string' && typeof deger !== 'number') {
    return fail(`'sec.deger' seçilecek değeri içermeli. ${STEP_HELP}`, ['sec']);
  }
  const word = findForbiddenWord(hedef);
  if (word !== undefined) return fail(forbiddenMessage(hedef, word), ['sec', 'hedef']);
  return { action: 'select', target: hedef, value: String(deger) };
});

// ---------------------------------------------------------------------------
// Şema
// ---------------------------------------------------------------------------

/** Bilinmeyen anahtarda geçerli anahtarları listeleyen sıkı nesne. */
function strictObject<T extends z.ZodRawShape>(shape: T) {
  const valid = Object.keys(shape).join(', ');
  return z.strictObject(shape, {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? `bilinmeyen anahtar: ${issue.keys.join(', ')}. Geçerli anahtarlar: ${valid}.`
        : undefined,
  });
}

const urlString = z.string().superRefine((value, ctx) => {
  if (!isHttpUrl(value)) {
    ctx.addIssue({
      code: 'custom',
      message: `'${value}' geçerli bir URL değil. Adres http:// ya da https:// ile başlamalı.`,
      input: value,
    });
  }
});

const selectorString = z.string().trim().min(1, { error: 'boş olamaz; bir seçici yazın.' });
const stringList = z.array(z.string().trim().min(1, { error: 'boş değer olamaz.' }));

const viewportString = z.string().transform((value, ctx): Viewport => {
  const viewport = parseViewport(value);
  if (viewport === undefined) {
    ctx.addIssue({
      code: 'custom',
      message: `'${value}' geçerli bir ekran tanımı değil. Biçim: 1920x1080 ya da 1536x864@1.25.`,
      input: value,
    });
    return z.NEVER;
  }
  return viewport;
});

const viewportList = z.array(viewportString).min(1, { error: 'en az bir ekran yazın.' });

const PRODUCT_NAME = /^[a-z][a-z0-9_]*$/;

const productSchema = strictObject({
  canli: urlString,
  // "test:" boş bırakılırsa adres yok sayılır (ürün testte atlanır).
  test: urlString.nullish(),
  giris: strictObject({
    adres: urlString.optional(),
    kullanici_alani: selectorString.optional(),
    sifre_alani: selectorString.optional(),
    basari_isareti: selectorString.optional(),
  }).optional(),
});

const productsSchema = z.record(z.string(), productSchema).superRefine((products, ctx) => {
  const names = Object.keys(products);
  if (names.length === 0) {
    ctx.addIssue({ code: 'custom', message: 'en az bir ürün tanımlayın.', input: products });
  }
  for (const name of names) {
    if (!PRODUCT_NAME.test(name)) {
      ctx.addIssue({
        code: 'custom',
        message: `ürün adı '${name}' geçersiz. Küçük harf, rakam ve '_' kullanın; Türkçe karakter ve boşluk olmasın (ör. seffaflik).`,
        input: name,
        path: [name],
      });
    }
  }
});

const pagesSchema = z
  .record(
    z.string(),
    strictObject({ on_adimlar: z.array(preStepSchema).prefault([]) }),
  )
  .superRefine((pages, ctx) => {
    for (const address of Object.keys(pages)) {
      if (!isHttpUrl(address)) {
        ctx.addIssue({
          code: 'custom',
          message: `sayfa adresi '${address}' geçerli bir URL değil. Adres http:// ya da https:// ile başlamalı.`,
          input: address,
          path: [address],
        });
      }
    }
  });

const positiveInt = z
  .number({ error: 'pozitif bir tam sayı olmalı (ör. 4).' })
  .int({ error: 'pozitif bir tam sayı olmalı (ör. 4).' })
  .min(1, { error: 'pozitif bir tam sayı olmalı (ör. 4).' });

const settingsSchema = strictObject({
  // Değişmez kural 2: canlı sadece --ortam canli ile seçilir; dosyada sadece 'test' geçerli.
  ortam: z
    .enum(['test', 'canli'])
    .superRefine((value, ctx) => {
      if (value === 'canli') {
        ctx.addIssue({
          code: 'custom',
          message:
            "'canli' burada seçilemez. Canlı ortam sadece '--ortam canli' ile (ya da denetle-canli başlatıcısıyla) seçilebilir; bu satırı 'ortam: test' yapın ya da silin.",
          input: value,
        });
      }
    })
    .prefault(DEFAULTS.ortam),
  urunler: productsSchema,
  ekranlar: viewportList.prefault([...DEFAULTS.ekranlar]),
  ek_ekranlar: z.array(viewportString).prefault([...DEFAULTS.ek_ekranlar]),
  tarayicilar: z
    .array(z.enum(['chrome', 'msedge']))
    .min(1, { error: 'en az bir tarayıcı yazın.' })
    .prefault([...DEFAULTS.tarayicilar]),
  edge_ekranlari: z.array(viewportString).prefault([...DEFAULTS.edge_ekranlari]),
  paralel: positiveInt.prefault(DEFAULTS.paralel),
  kapali_kontroller: stringList.prefault([]),
  yok_sayilacak_hatalar: stringList.prefault([...DEFAULTS.yok_sayilacak_hatalar]),
  maskele: stringList.prefault([]),
  engelli_adresler: stringList.prefault([]),
  sayfalar: pagesSchema.prefault({}),
}).transform((raw): Settings => {
  const products: Record<string, ProductSettings> = {};
  for (const [name, product] of Object.entries(raw.urunler)) {
    const result: ProductSettings = { live: product.canli };
    if (product.test != null) result.test = product.test;
    if (product.giris !== undefined) {
      const login: LoginSettings = {};
      if (product.giris.adres !== undefined) login.url = product.giris.adres;
      if (product.giris.kullanici_alani !== undefined) login.usernameField = product.giris.kullanici_alani;
      if (product.giris.sifre_alani !== undefined) login.passwordField = product.giris.sifre_alani;
      if (product.giris.basari_isareti !== undefined) login.successSelector = product.giris.basari_isareti;
      result.login = login;
    }
    products[name] = result;
  }

  const pages: Record<string, PageSettings> = {};
  for (const [address, page] of Object.entries(raw.sayfalar)) {
    pages[address] = { preSteps: page.on_adimlar };
  }

  return {
    env: raw.ortam,
    products,
    viewports: raw.ekranlar,
    extraViewports: raw.ek_ekranlar,
    browsers: raw.tarayicilar,
    edgeViewports: raw.edge_ekranlari,
    parallel: raw.paralel,
    disabledChecks: raw.kapali_kontroller,
    ignoredErrors: raw.yok_sayilacak_hatalar,
    mask: raw.maskele,
    blockedUrls: raw.engelli_adresler,
    pages,
  };
});

// ---------------------------------------------------------------------------
// Türkçe hata mesajları ve satır numaraları
// ---------------------------------------------------------------------------

const TYPE_NAMES: Record<string, string> = {
  string: 'metin',
  number: 'sayı',
  int: 'tam sayı',
  boolean: 'evet/hayır (true/false)',
  array: 'liste',
  object: '"anahtar: değer" grubu',
  record: '"anahtar: değer" grubu',
};

/** Şemada özel mesajı olmayan sorunlar için Türkçe mesaj. */
function turkishMessage(issue: z.core.$ZodRawIssue): string {
  switch (issue.code) {
    case 'invalid_type':
      if (issue.input === undefined) return 'zorunlu alan eksik.';
      return `${TYPE_NAMES[issue.expected] ?? issue.expected} olmalı.`;
    case 'invalid_value':
      return `'${String(issue.input)}' geçersiz. Geçerli değerler: ${issue.values.map(String).join(', ')}.`;
    case 'too_small':
      return issue.origin === 'array' || issue.origin === 'string'
        ? 'boş olamaz.'
        : `en az ${String(issue.minimum)} olmalı.`;
    case 'unrecognized_keys':
      return `bilinmeyen anahtar: ${issue.keys.join(', ')}.`;
    default:
      return 'geçersiz değer. Biçim için docs/SPEC.md > ayarlar.yaml bölümüne bakın.';
  }
}

function formatPath(issuePath: readonly PropertyKey[]): string {
  let result = '';
  for (const segment of issuePath) {
    if (typeof segment === 'number') result += `[${segment}]`;
    else if (typeof segment === 'string' && /^[\p{L}\p{N}_]+$/u.test(segment)) {
      result += result === '' ? segment : `.${segment}`;
    } else result += `["${String(segment)}"]`;
  }
  return result;
}

/** Yoldaki en derin düğümün satırını bulur; yol tam bulunamazsa son bulunan düğümünkini verir. */
function findLine(doc: Document, lineCounter: LineCounter, issuePath: readonly PropertyKey[]): number | undefined {
  let node: unknown = doc.contents;
  let offset: number | undefined = rangeStart(node);

  for (const segment of issuePath) {
    let next: unknown;
    if (isMap(node)) {
      const pair = node.items.find((item) => isScalar(item.key) && String(item.key.value) === String(segment));
      if (isPair(pair)) {
        next = pair.value ?? pair.key;
        // Tek değerli anahtarda değerin satırı, grup ya da boş değerde anahtarın satırı.
        offset = (isScalar(pair.value) ? rangeStart(pair.value) : undefined) ?? rangeStart(pair.key) ?? offset;
      }
    } else if (isSeq(node) && typeof segment === 'number') {
      next = node.items[segment];
      offset = rangeStart(next) ?? offset;
    }
    if (next === undefined) break;
    node = next;
  }
  return offset === undefined ? undefined : lineCounter.linePos(offset).line;
}

function rangeStart(node: unknown): number | undefined {
  if (typeof node === 'object' && node !== null && 'range' in node) {
    const range = (node as { range?: [number, number, number] | null }).range;
    return range?.[0];
  }
  return undefined;
}

const YAML_ERROR_MESSAGES: Record<string, string> = {
  DUPLICATE_KEY: 'aynı anahtar iki kez yazılmış. Birini silin.',
  BAD_INDENT: 'girinti hatalı. Aynı seviyedeki satırları aynı sayıda boşlukla başlatın (sekme kullanmayın).',
  TAB_AS_INDENT: 'girintide sekme (Tab) var. Sekme yerine boşluk kullanın.',
};

/** ayarlar.yaml içeriğini doğrular, varsayılanları uygular ve Settings'e çevirir. */
export function parseSettings(text: string, fileName = SETTINGS_FILE): Settings {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text.replace(/^\uFEFF/, ''), { lineCounter, uniqueKeys: true });

  if (doc.errors.length > 0) {
    throw new ConfigError(
      doc.errors.map((error) => ({
        file: fileName,
        line: error.linePos?.[0].line,
        message:
          YAML_ERROR_MESSAGES[error.code] ??
          `YAML biçim hatası (${error.code}). Girintiyi, iki nokta üst üsteyi ve tırnakları kontrol edin.`,
      })),
    );
  }

  const data: unknown = doc.toJS();
  if (data === null || data === undefined) {
    throw new ConfigError([
      { file: fileName, message: "dosya boş. En az 'urunler' bölümünü yazın (bkz. docs/SPEC.md > ayarlar.yaml)." },
    ]);
  }

  const result = settingsSchema.safeParse(data, { error: turkishMessage });
  if (result.success) return result.data;

  const issues: ConfigIssue[] = result.error.issues.map((issue) => {
    const issuePath = issue.code === 'unrecognized_keys' ? [...issue.path, issue.keys[0] ?? ''] : issue.path;
    const where = formatPath(issue.path);
    return {
      file: fileName,
      line: findLine(doc, lineCounter, issuePath),
      message: where === '' ? issue.message : `'${where}' ${issue.message}`,
    };
  });
  issues.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  throw new ConfigError(issues);
}

export function loadSettings(filePath: string): Settings {
  return parseSettings(readFileSync(filePath, 'utf8'), path.basename(filePath));
}
