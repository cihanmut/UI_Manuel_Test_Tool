import type { EnvName, Target, UrlEntry } from '../types.js';
import { ConfigError, type ConfigIssue } from './configError.js';
import type { ProductSettings, Settings } from './settings.js';

/** Canlı ortamda aynı anda açılabilecek en fazla sayfa (Değişmez kural 2). */
export const LIVE_MAX_PARALLEL = 2;

export interface ProductMatch {
  product: string;
  sourceEnv: EnvName;
  base: string;
}

export interface ResolvedTargets {
  targets: Target[];
  warnings: string[];
}

export interface BlockedHit {
  line: number;
  url: string;
  pattern: string;
}

export interface FileNames {
  urlList: string;
  settings: string;
}

const DEFAULT_FILES: FileNames = { urlList: 'urller.txt', settings: 'ayarlar.yaml' };

/** Adresin yol öneki, sondaki '/' olmadan ("https://x.com/" → "", "https://x.com/app/" → "/app"). */
function pathPrefix(url: URL): string {
  return url.pathname.replace(/\/+$/, '');
}

function hasPathPrefix(pathname: string, prefix: string): boolean {
  return prefix === '' || pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function envAddresses(product: ProductSettings): [EnvName, string][] {
  const result: [EnvName, string][] = [['canli', product.live]];
  if (product.test !== undefined) result.push(['test', product.test]);
  return result;
}

/**
 * URL'nin ait olduğu ürünü ve ortamı bulur. Host (port dahil) ve yol öneki karşılaştırılır,
 * protokol önemsenmez. Birden fazla adres uyarsa en uzun yol öneki kazanır.
 */
export function findProduct(url: string, products: Settings['products']): ProductMatch | undefined {
  const target = new URL(url);
  let best: { match: ProductMatch; length: number } | undefined;

  for (const [name, product] of Object.entries(products)) {
    for (const [env, address] of envAddresses(product)) {
      const base = new URL(address);
      const prefix = pathPrefix(base);
      if (base.host !== target.host || !hasPathPrefix(target.pathname, prefix)) continue;
      if (best === undefined || prefix.length > best.length) {
        best = { match: { product: name, sourceEnv: env, base: address }, length: prefix.length };
      }
    }
  }
  return best?.match;
}

/** Adresin kaynak ortam kısmını hedef ortamınkiyle değiştirir; yolun kalanı, parametreler ve # korunur. */
export function translateUrl(url: string, fromBase: string, toBase: string): string {
  const source = new URL(url);
  const from = new URL(fromBase);
  const to = new URL(toBase);
  const rest = source.pathname.slice(pathPrefix(from).length);
  const result = new URL(to.origin);
  result.pathname = `${pathPrefix(to)}${rest}` || '/';
  result.search = source.search;
  result.hash = source.hash;
  return result.href;
}

function sameAddress(a: string, b: string): boolean {
  const left = new URL(a);
  const right = new URL(b);
  return left.host === right.host && pathPrefix(left) === pathPrefix(right);
}

function knownHosts(products: Settings['products']): string {
  const hosts = new Set<string>();
  for (const product of Object.values(products)) {
    for (const [, address] of envAddresses(product)) hosts.add(new URL(address).host);
  }
  return [...hosts].join(', ');
}

/**
 * urller.txt satırlarını seçilen ortamın hedeflerine çevirir.
 * Hiçbir ürüne uymayan satır ve test adresi canlıyla aynı olan ürün ConfigError verir.
 * Test ortamında test adresi olmayan ürünün satırları atlanır ve uyarıya yazılır.
 */
export function resolveTargets(
  entries: UrlEntry[],
  settings: Settings,
  env: EnvName,
  files: FileNames = DEFAULT_FILES,
): ResolvedTargets {
  const issues: ConfigIssue[] = [];

  for (const [name, product] of Object.entries(settings.products)) {
    if (product.test !== undefined && sameAddress(product.test, product.live)) {
      issues.push({
        file: files.settings,
        message: `'urunler.${name}' ürününün test adresi canlı adresiyle aynı (${product.test}). Canlıya kendiliğinden geçilmemesi için 'test' alanına ürünün test ortamı adresini yazın ya da alanı silin.`,
      });
    }
  }

  const targets: Target[] = [];
  const skipped = new Map<string, number[]>();

  for (const entry of entries) {
    const match = findProduct(entry.raw, settings.products);
    if (match === undefined) {
      issues.push({
        file: files.urlList,
        line: entry.line,
        message: `'${entry.raw}' hiçbir ürüne uymuyor. Adresin ürününü ${files.settings} dosyasındaki 'urunler' bölümüne ekleyin (tanımlı alan adları: ${knownHosts(settings.products)}).`,
      });
      continue;
    }

    const product = settings.products[match.product];
    const targetBase = env === 'canli' ? product?.live : product?.test;
    if (targetBase === undefined) {
      const lines = skipped.get(match.product) ?? [];
      lines.push(entry.line);
      skipped.set(match.product, lines);
      continue;
    }

    targets.push({
      product: match.product,
      env,
      url: translateUrl(entry.raw, match.base, targetBase),
      entry,
    });
  }

  if (issues.length > 0) throw new ConfigError(issues);

  const warnings = [...skipped].map(
    ([name, lines]) =>
      `'${name}' ürününün test adresi yok; ${lines.length} adres atlandı (satır ${lines.join(', ')}). Adresi ${files.settings} dosyasında 'urunler.${name}.test' alanına yazın.`,
  );
  return { targets, warnings };
}

/**
 * engelli_adresler girdilerini büyük-küçük harf ayrımı yapmadan metin olarak arar:
 * urller.txt'deki her adreste ve ortama çevrilmiş her hedefte.
 */
export function findBlocked(entries: UrlEntry[], targets: Target[], patterns: string[]): BlockedHit[] {
  const lowered = patterns.map((pattern) => ({ pattern, text: pattern.toLowerCase() }));
  const hits: BlockedHit[] = [];
  const seenLines = new Set<number>();

  // Her satır bir kez raporlanır; önce asıl adrese, sonra çevrilmiş adrese bakılır.
  const check = (line: number, url: string): void => {
    if (seenLines.has(line)) return;
    const hit = lowered.find(({ text }) => url.toLowerCase().includes(text));
    if (hit !== undefined) {
      seenLines.add(line);
      hits.push({ line, url, pattern: hit.pattern });
    }
  };

  for (const entry of entries) check(entry.line, entry.raw);
  for (const target of targets) check(target.entry.line, target.url);
  return hits.sort((a, b) => a.line - b.line);
}

/** Canlıda paralelliği en fazla 2 ile sınırlar; sınır uygulandıysa bilgi mesajı da verir. */
export function effectiveParallel(settings: Settings, env: EnvName): { parallel: number; note?: string } {
  if (env === 'canli' && settings.parallel > LIVE_MAX_PARALLEL) {
    return {
      parallel: LIVE_MAX_PARALLEL,
      note: `Canlı ortamda paralellik ${settings.parallel} yerine ${LIVE_MAX_PARALLEL} olarak kullanılacak.`,
    };
  }
  return { parallel: settings.parallel };
}
