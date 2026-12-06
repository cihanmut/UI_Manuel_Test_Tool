import { describe, expect, it } from 'vitest';
import { ConfigError } from '../src/config/configError.js';
import { findForbiddenWord, parseSettings, parseViewport, type Settings } from '../src/config/settings.js';

const MINIMAL = `urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
`;

function issuesOf(text: string): string[] {
  try {
    parseSettings(text);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.issues.map((issue) => `${issue.line ?? '-'}: ${issue.message}`);
    }
    throw error;
  }
  throw new Error('Hata bekleniyordu');
}

function withPreSteps(steps: string): string {
  return `${MINIMAL}sayfalar:
  "https://seffaflik.epias.com.tr/fiyat":
    on_adimlar:
${steps}`;
}

describe('parseViewport', () => {
  it('ölçeksiz ve ölçekli tanımları çevirir', () => {
    expect(parseViewport('1920x1080')).toEqual({ label: '1920x1080', width: 1920, height: 1080, scale: 1 });
    expect(parseViewport('1536x864@1.25')).toEqual({ label: '1536x864@1.25', width: 1536, height: 864, scale: 1.25 });
    expect(parseViewport('1366x768@1')).toEqual({ label: '1366x768', width: 1366, height: 768, scale: 1 });
  });

  it('geçersiz tanımları reddeder', () => {
    for (const text of ['1920-1080', '1920x', 'x1080', '0x1080', '1920x1080@0', '1920x1080@', 'abc']) {
      expect(parseViewport(text), text).toBeUndefined();
    }
  });
});

describe('parseSettings — varsayılanlar', () => {
  it('sadece urunler varken bütün varsayılanları uygular', () => {
    const expected: Settings = {
      env: 'test',
      products: { seffaflik: { live: 'https://seffaflik.epias.com.tr' } },
      viewports: [
        { label: '1920x1080', width: 1920, height: 1080, scale: 1 },
        { label: '1536x864@1.25', width: 1536, height: 864, scale: 1.25 },
        { label: '1366x768', width: 1366, height: 768, scale: 1 },
        { label: '1280x720', width: 1280, height: 720, scale: 1 },
      ],
      extraViewports: [
        { label: '768x1024', width: 768, height: 1024, scale: 1 },
        { label: '390x844', width: 390, height: 844, scale: 1 },
      ],
      browsers: ['chrome', 'msedge'],
      edgeViewports: [
        { label: '1920x1080', width: 1920, height: 1080, scale: 1 },
        { label: '1366x768', width: 1366, height: 768, scale: 1 },
      ],
      parallel: 4,
      disabledChecks: [],
      ignoredErrors: ['favicon.ico'],
      mask: [],
      blockedUrls: [],
      pages: {},
    };
    expect(parseSettings(MINIMAL)).toEqual(expected);
  });
});

describe('parseSettings — geçerli dosya', () => {
  it('bütün alanları doğru tiplere çevirir', () => {
    const text = `ortam: test
urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
    test: https://seffaflik-test.example.com
    giris:
      adres: https://giris.example.com/login
      kullanici_alani: "#username"
      sifre_alani: "#password"
      basari_isareti: ".kullanici-menu"
  gop:
    canli: https://gop.example.com
    test:
ekranlar: [1440x900]
ek_ekranlar: []
tarayicilar: [chrome]
edge_ekranlari: [1440x900]
paralel: 2
kapali_kontroller: [erisilebilirlik]
yok_sayilacak_hatalar: [favicon.ico, analytics]
maskele: [".kullanici-adi"]
engelli_adresler: [https://seffaflik.epias.com.tr/admin]
sayfalar:
  "https://seffaflik.epias.com.tr/fiyat":
    on_adimlar:
      - tikla: "role=tab[name='Grafik']"
      - sec: { hedef: "#bolge", deger: "Trakya" }
  "https://seffaflik.epias.com.tr/uretim": {}
`;
    expect(parseSettings(text)).toEqual({
      env: 'test',
      products: {
        seffaflik: {
          live: 'https://seffaflik.epias.com.tr',
          test: 'https://seffaflik-test.example.com',
          login: {
            url: 'https://giris.example.com/login',
            usernameField: '#username',
            passwordField: '#password',
            successSelector: '.kullanici-menu',
          },
        },
        gop: { live: 'https://gop.example.com' },
      },
      viewports: [{ label: '1440x900', width: 1440, height: 900, scale: 1 }],
      extraViewports: [],
      browsers: ['chrome'],
      edgeViewports: [{ label: '1440x900', width: 1440, height: 900, scale: 1 }],
      parallel: 2,
      disabledChecks: ['erisilebilirlik'],
      ignoredErrors: ['favicon.ico', 'analytics'],
      mask: ['.kullanici-adi'],
      blockedUrls: ['https://seffaflik.epias.com.tr/admin'],
      pages: {
        'https://seffaflik.epias.com.tr/fiyat': {
          preSteps: [
            { action: 'click', target: "role=tab[name='Grafik']" },
            { action: 'select', target: '#bolge', value: 'Trakya' },
          ],
        },
        'https://seffaflik.epias.com.tr/uretim': { preSteps: [] },
      },
    } satisfies Settings);
  });

  it('CRLF ve BOM ile yazılmış dosyayı okur', () => {
    expect(parseSettings(`\uFEFF${MINIMAL.replace(/\n/g, '\r\n')}`).products).toEqual({
      seffaflik: { live: 'https://seffaflik.epias.com.tr' },
    });
  });
});

describe('parseSettings — satır numaralı hatalar', () => {
  it('bilinmeyen üst seviye anahtarı bildirir', () => {
    expect(issuesOf(`${MINIMAL}ekranlr: [1920x1080]\n`)).toEqual([
      '4: bilinmeyen anahtar: ekranlr. Geçerli anahtarlar: ortam, urunler, ekranlar, ek_ekranlar, tarayicilar, edge_ekranlari, paralel, kapali_kontroller, yok_sayilacak_hatalar, maskele, engelli_adresler, sayfalar.',
    ]);
  });

  it('üründe bilinmeyen anahtarı bildirir', () => {
    expect(issuesOf(`${MINIMAL}    tst: https://x.example.com\n`)).toEqual([
      "4: 'urunler.seffaflik' bilinmeyen anahtar: tst. Geçerli anahtarlar: canli, test, giris.",
    ]);
  });

  it('bozuk URL\'yi bildirir', () => {
    expect(
      issuesOf(`urunler:
  seffaflik:
    canli: https://seffaflik.epias.com.tr
    test: seffaflik-test
`),
    ).toEqual([
      "4: 'urunler.seffaflik.test' 'seffaflik-test' geçerli bir URL değil. Adres http:// ya da https:// ile başlamalı.",
    ]);
  });

  it('geçersiz ekran tanımını bildirir', () => {
    expect(issuesOf(`${MINIMAL}ekranlar:\n  - 1920x1080\n  - 1920-1080\n`)).toEqual([
      "6: 'ekranlar[1]' '1920-1080' geçerli bir ekran tanımı değil. Biçim: 1920x1080 ya da 1536x864@1.25.",
    ]);
  });

  it('birden fazla hatayı satır sırasıyla birlikte bildirir', () => {
    expect(
      issuesOf(`ortam: prod
urunler:
  Şeffaf:
    canli: https://a.example.com
paralel: 0
tarayicilar: [firefox]
`),
    ).toEqual([
      "1: 'ortam' 'prod' geçersiz. Geçerli değerler: test, canli.",
      "3: 'urunler.Şeffaf' ürün adı 'Şeffaf' geçersiz. Küçük harf, rakam ve '_' kullanın; Türkçe karakter ve boşluk olmasın (ör. seffaflik).",
      "5: 'paralel' pozitif bir tam sayı olmalı (ör. 4).",
      "6: 'tarayicilar[0]' 'firefox' geçersiz. Geçerli değerler: chrome, msedge.",
    ]);
  });

  it("'ortam: canli' değerini reddeder (canlı sadece --ortam canli ile)", () => {
    expect(issuesOf(`ortam: canli\n${MINIMAL}`)).toEqual([
      "1: 'ortam' 'canli' burada seçilemez. Canlı ortam sadece '--ortam canli' ile (ya da denetle-canli başlatıcısıyla) seçilebilir; bu satırı 'ortam: test' yapın ya da silin.",
    ]);
  });

  it('eksik urunler, eksik canli adresi ve boş dosyayı bildirir', () => {
    expect(issuesOf('ortam: test\n')).toEqual(["1: 'urunler' zorunlu alan eksik."]);
    expect(issuesOf('urunler:\n  seffaflik:\n    test: https://t.example.com\n')).toEqual([
      "2: 'urunler.seffaflik.canli' zorunlu alan eksik.",
    ]);
    expect(issuesOf('')).toEqual([
      "-: dosya boş. En az 'urunler' bölümünü yazın (bkz. docs/SPEC.md > ayarlar.yaml).",
    ]);
  });

  it('YAML hatalarını satır numarasıyla Türkçe bildirir', () => {
    expect(issuesOf(`${MINIMAL}  seffaflik:\n    canli: https://b.example.com\n`)).toEqual([
      '4: aynı anahtar iki kez yazılmış. Birini silin.',
    ]);
  });

  it('dosya adını ve satırı mesajın başına koyar', () => {
    expect(() => parseSettings('ortam: prod\n', 'ayarlar.yaml')).toThrow(/^ayarlar\.yaml, satır 1: /);
  });
});

describe('ön adımlar', () => {
  it('izinli tikla ve sec adımlarını kabul eder', () => {
    const settings = parseSettings(
      withPreSteps(`      - tikla: "role=tab[name='Tesis listesi']"
      - sec: { hedef: "#saat", deger: 12 }
`),
    );
    expect(settings.pages['https://seffaflik.epias.com.tr/fiyat']?.preSteps).toEqual([
      { action: 'click', target: "role=tab[name='Tesis listesi']" },
      { action: 'select', target: '#saat', value: '12' },
    ]);
  });

  it.each([
    ["role=button[name='Kaydet']", 'kaydet'],
    ["text=Onayla", 'onayla'],
    ['#sil-btn', 'sil'],
    ["role=button[name='Gönder']", 'gönder'],
    ['.gonder', 'gonder'],
    ["role=button[name='İPTAL']", 'iptal'],
    ['#btnSave', 'save'],
    ["button:has-text('DELETE')", 'delete'],
    ["input[type='SUBMIT']", 'submit'],
    ['.confirm-dialog button', 'confirm'],
    ['#Cancel', 'cancel'],
  ])("'%s' hedefini reddeder (%s)", (target, word) => {
    expect(findForbiddenWord(target)).toBe(word);
    const issues = issuesOf(withPreSteps(`      - tikla: ${JSON.stringify(target)}\n`));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/^7: .*on_adimlar\[0\]\.tikla' ön adım hedefi .* yasak bir kelime içeriyor/);
  });

  it('sec adımının hedefini de denetler', () => {
    const issues = issuesOf(withPreSteps('      - sec: { hedef: "#iptalNedeni", deger: "x" }\n'));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("'iptal'");
  });

  it('kökü kelimenin içinde geçen hedefleri kabul eder', () => {
    for (const target of ['Tesis listesi', 'role=tab[name="Grafik"]', '#basil', 'Ödeme sistemi', '.unsaved']) {
      expect(findForbiddenWord(target), target).toBeUndefined();
    }
  });

  it('bilinmeyen adım türünü bildirir', () => {
    expect(issuesOf(withPreSteps('      - bas: "#x"\n'))).toEqual([
      `7: 'sayfalar["https://seffaflik.epias.com.tr/fiyat"].on_adimlar[0]' ön adımda tek bir 'tikla' ya da 'sec' anahtarı olmalı. Biçim: '- tikla: "<seçici>"' ya da '- sec: { hedef: "<seçici>", deger: "<değer>" }'.`,
    ]);
  });
});
