import { describe, expect, it } from 'vitest';
import { ConfigError } from '../src/config/configError.js';
import {
  effectiveParallel,
  findBlocked,
  findProduct,
  resolveTargets,
  translateUrl,
} from '../src/config/environment.js';
import { parseSettings, type Settings } from '../src/config/settings.js';
import { parseUrlList } from '../src/config/urlList.js';

const SETTINGS_YAML = `urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
    test: https://seffaflik-test.example.com
  gop:
    canli: https://portal.example.com/gop
    test: http://test-portal.example.com:8080/gop-test/
  ydm:
    canli: https://portal.example.com
`;

const settings: Settings = parseSettings(SETTINGS_YAML);

function issuesOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.issues.map((issue) => `${issue.file}, ${issue.line ?? '-'}: ${issue.message}`);
    }
    throw error;
  }
  throw new Error('Hata bekleniyordu');
}

describe('findProduct', () => {
  it('canlı ve test adresinden ürünü ve kaynak ortamı bulur', () => {
    expect(findProduct('https://seffaflik.epias.com.tr/home', settings.products)).toEqual({
      product: 'seffaflik',
      sourceEnv: 'canli',
      base: 'https://seffaflik.epias.com.tr',
    });
    expect(findProduct('https://seffaflik-test.example.com/x', settings.products)?.sourceEnv).toBe('test');
  });

  it('aynı host\'ta en uzun yol öneki kazanır', () => {
    expect(findProduct('https://portal.example.com/gop/teklif', settings.products)?.product).toBe('gop');
    expect(findProduct('https://portal.example.com/gop', settings.products)?.product).toBe('gop');
    expect(findProduct('https://portal.example.com/gopx', settings.products)?.product).toBe('ydm');
    expect(findProduct('https://portal.example.com/ydm', settings.products)?.product).toBe('ydm');
  });

  it('host büyük-küçük harfini ve protokolü önemsemez, portu önemser', () => {
    expect(findProduct('http://SEFFAFLIK.epias.com.tr/a', settings.products)?.product).toBe('seffaflik');
    expect(findProduct('https://seffaflik.epias.com.tr:8443/a', settings.products)).toBeUndefined();
  });

  it('bilinmeyen alan adında undefined döner', () => {
    expect(findProduct('https://baska.example.com/', settings.products)).toBeUndefined();
  });
});

describe('translateUrl', () => {
  it('canlıyı teste çevirir; yol, parametreler ve # korunur', () => {
    expect(
      translateUrl(
        'https://seffaflik.epias.com.tr/a/b?x=1&y=2#z',
        'https://seffaflik.epias.com.tr',
        'https://seffaflik-test.example.com',
      ),
    ).toBe('https://seffaflik-test.example.com/a/b?x=1&y=2#z');
  });

  it('testi canlıya çevirir', () => {
    expect(
      translateUrl(
        'https://seffaflik-test.example.com/fiyat?tarih=2024-01-01',
        'https://seffaflik-test.example.com',
        'https://seffaflik.epias.com.tr',
      ),
    ).toBe('https://seffaflik.epias.com.tr/fiyat?tarih=2024-01-01');
  });

  it('yol öneki, port ve protokol farkını doğru çevirir', () => {
    const live = 'https://portal.example.com/gop';
    const test = 'http://test-portal.example.com:8080/gop-test/';
    expect(translateUrl('https://portal.example.com/gop/teklif?id=5', live, test)).toBe(
      'http://test-portal.example.com:8080/gop-test/teklif?id=5',
    );
    expect(translateUrl('http://test-portal.example.com:8080/gop-test/teklif?id=5', test, live)).toBe(
      'https://portal.example.com/gop/teklif?id=5',
    );
    expect(translateUrl('https://portal.example.com/gop', live, test)).toBe(
      'http://test-portal.example.com:8080/gop-test',
    );
  });

  it('kök adresi kök adrese çevirir', () => {
    expect(
      translateUrl('https://seffaflik.epias.com.tr', 'https://seffaflik.epias.com.tr', 'https://t.example.com'),
    ).toBe('https://t.example.com/');
  });
});

describe('resolveTargets', () => {
  const entries = parseUrlList(
    [
      'https://seffaflik.epias.com.tr/home | ekran: tumu',
      'https://seffaflik-test.example.com/fiyat?tarih=2024-01-01',
      'https://portal.example.com/ydm/liste',
      'https://portal.example.com/ydm/detay',
    ].join('\n'),
  );

  it('test ortamında adresleri teste çevirir, test adresi olmayan ürünü atlayıp uyarır', () => {
    const { targets, warnings } = resolveTargets(entries, settings, 'test');
    expect(targets.map((t) => [t.product, t.env, t.url, t.entry.line])).toEqual([
      ['seffaflik', 'test', 'https://seffaflik-test.example.com/home', 1],
      ['seffaflik', 'test', 'https://seffaflik-test.example.com/fiyat?tarih=2024-01-01', 2],
    ]);
    expect(warnings).toEqual([
      "'ydm' ürününün test adresi yok; 2 adres atlandı (satır 3, 4). Adresi ayarlar.yaml dosyasında 'urunler.ydm.test' alanına yazın.",
    ]);
  });

  it('canlı ortamda her adresi canlıya çevirir, ürün atlamaz', () => {
    const { targets, warnings } = resolveTargets(entries, settings, 'canli');
    expect(targets.map((t) => t.url)).toEqual([
      'https://seffaflik.epias.com.tr/home',
      'https://seffaflik.epias.com.tr/fiyat?tarih=2024-01-01',
      'https://portal.example.com/ydm/liste',
      'https://portal.example.com/ydm/detay',
    ]);
    expect(targets.every((t) => t.env === 'canli')).toBe(true);
    expect(warnings).toEqual([]);
  });

  it('hiçbir ürüne uymayan adresi satır numarasıyla bildirir', () => {
    const list = parseUrlList('https://seffaflik.epias.com.tr/a\nhttps://baska.example.com/x');
    expect(issuesOf(() => resolveTargets(list, settings, 'test'))).toEqual([
      "urller.txt, 2: 'https://baska.example.com/x' hiçbir ürüne uymuyor. Adresin ürününü ayarlar.yaml dosyasındaki 'urunler' bölümüne ekleyin (tanımlı alan adları: seffaflik.epias.com.tr, seffaflik-test.example.com, portal.example.com, test-portal.example.com:8080).",
    ]);
  });

  it('test adresi canlıyla aynı olan ürünü reddeder', () => {
    const same = parseSettings(`urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
    test: https://seffaflik.epias.com.tr/
`);
    const issues = issuesOf(() => resolveTargets(parseUrlList('https://seffaflik.epias.com.tr/a'), same, 'test'));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("ayarlar.yaml, -: 'urunler.seffaflik' ürününün test adresi canlı adresiyle aynı");
  });
});

describe('findBlocked', () => {
  const entries = parseUrlList(
    'https://seffaflik.epias.com.tr/home\nhttps://seffaflik.epias.com.tr/Admin/kullanicilar\nhttps://seffaflik.epias.com.tr/fiyat',
  );
  const { targets } = resolveTargets(entries, settings, 'test');

  it('engelli girdiyi büyük-küçük harf ayrımı yapmadan asıl adreste bulur', () => {
    expect(findBlocked(entries, targets, ['/admin'])).toEqual([
      { line: 2, url: 'https://seffaflik.epias.com.tr/Admin/kullanicilar', pattern: '/admin' },
    ]);
  });

  it('engelli girdiyi ortama çevrilmiş adreste de bulur', () => {
    expect(findBlocked(entries, targets, ['seffaflik-test.example.com/fiyat'])).toEqual([
      { line: 3, url: 'https://seffaflik-test.example.com/fiyat', pattern: 'seffaflik-test.example.com/fiyat' },
    ]);
  });

  it('eşleşme yoksa ya da liste boşsa boş döner', () => {
    expect(findBlocked(entries, targets, [])).toEqual([]);
    expect(findBlocked(entries, targets, ['/yonetim'])).toEqual([]);
  });
});

describe('effectiveParallel', () => {
  it('canlıda paralelliği 2 ile sınırlar ve bildirir', () => {
    expect(effectiveParallel({ ...settings, parallel: 8 }, 'canli')).toEqual({
      parallel: 2,
      note: 'Canlı ortamda paralellik 8 yerine 2 olarak kullanılacak.',
    });
    expect(effectiveParallel({ ...settings, parallel: 1 }, 'canli')).toEqual({ parallel: 1 });
  });

  it('test ortamında ayardaki değeri kullanır', () => {
    expect(effectiveParallel({ ...settings, parallel: 8 }, 'test')).toEqual({ parallel: 8 });
  });
});
