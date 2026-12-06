import { describe, expect, it } from 'vitest';
import { ConfigError } from '../src/config/configError.js';
import { parseUrlList } from '../src/config/urlList.js';

function issuesOf(text: string): string[] {
  try {
    parseUrlList(text);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.issues.map((issue) => `${issue.line ?? '-'}: ${issue.message}`);
    }
    throw error;
  }
  throw new Error('Hata bekleniyordu');
}

describe('parseUrlList — geçerli dosyalar', () => {
  it('yorumları ve boş satırları atlar, anahtarları okur, satır numaralarını korur', () => {
    const text = [
      '# Şeffaflık Platformu',
      '',
      'https://seffaflik.epias.com.tr/home | ekran: tumu',
      '   ',
      'https://seffaflik.epias.com.tr/fiyat?tarih=2024-01-01 | ready: table tbody tr | ekran: varsayilan',
      '# https://yorum.example.com | ready: x',
      'https://seffaflik.epias.com.tr/uretim',
    ].join('\n');

    expect(parseUrlList(text)).toEqual([
      { raw: 'https://seffaflik.epias.com.tr/home', line: 3, screens: 'tumu' },
      {
        raw: 'https://seffaflik.epias.com.tr/fiyat?tarih=2024-01-01',
        line: 5,
        ready: 'table tbody tr',
        screens: 'varsayilan',
      },
      { raw: 'https://seffaflik.epias.com.tr/uretim', line: 7, screens: 'varsayilan' },
    ]);
  });

  it('CRLF satır sonlarını ve BOM\'u kaldırır', () => {
    const text = '\uFEFF# liste\r\nhttps://a.example.com/x | ready: #grid\r\n';
    expect(parseUrlList(text)).toEqual([
      { raw: 'https://a.example.com/x', line: 2, ready: '#grid', screens: 'varsayilan' },
    ]);
  });

  it("seçicideki ':' karakterini korur", () => {
    const [entry] = parseUrlList('https://a.example.com | ready: tr:nth-child(2) td');
    expect(entry?.ready).toBe('tr:nth-child(2) td');
  });
});

describe('parseUrlList — sayfa içi adımlar (İP-22)', () => {
  it('adim tekrar yazılabilir, sırası korunur; bekle önceki adıma ait; kısa yazımlar ve seçici', () => {
    const [entry] = parseUrlList(
      `https://a.example.com/fiyat | ready: h1 | adim: buton "Detay" | bekle: .modal | adim: sekme 'Grafik' | adim: baglanti "Yardım" | adim: yazi "İlerle" | adim: div.kart > button | ekran: tumu`,
    );
    expect(entry).toEqual({
      raw: 'https://a.example.com/fiyat',
      line: 1,
      ready: 'h1',
      screens: 'tumu',
      steps: [
        { text: 'buton "Detay"', kind: 'buton', value: 'Detay', wait: '.modal' },
        { text: "sekme 'Grafik'", kind: 'sekme', value: 'Grafik' },
        { text: 'baglanti "Yardım"', kind: 'baglanti', value: 'Yardım' },
        { text: 'yazi "İlerle"', kind: 'yazi', value: 'İlerle' },
        { text: 'div.kart > button', kind: 'secici', value: 'div.kart > button' },
      ],
    });
  });

  it('adımsız satırda steps alanı yazılmaz', () => {
    expect(parseUrlList('https://a.example.com')[0]).not.toHaveProperty('steps');
  });
});

describe('parseUrlList — hatalar', () => {
  it('bilinmeyen anahtarı satır numarasıyla bildirir', () => {
    expect(issuesOf('# yorum\nhttps://a.example.com | sure: 5')).toEqual([
      "2: bilinmeyen anahtar 'sure'. Geçerli anahtarlar: ready, ekran, adim, bekle.",
    ]);
  });

  it('adım hatalarını satır numarasıyla bildirir: bekle yeri, tırnak, boş ad, boş değer, yasak kelime', () => {
    expect(
      issuesOf(
        [
          'https://a.example.com | bekle: .modal | adim: buton "Detay"',
          'https://a.example.com | adim: buton "Detay" | bekle: .a | bekle: .b',
          'https://a.example.com | adim: buton "Detay',
          'https://a.example.com | adim: sekme Grafik',
          'https://a.example.com | adim: buton ""',
          'https://a.example.com | adim:',
          'https://a.example.com | adim: buton "Kaydet"',
          'https://a.example.com | adim: #btn-sil',
        ].join('\n'),
      ),
    ).toEqual([
      `1: 'bekle' bir 'adim'den hemen sonra yazılmalı ve o adıma aittir. Örnek: | adim: buton "Detay" | bekle: .modal`,
      `2: 'bekle' bir 'adim'den hemen sonra yazılmalı ve o adıma aittir. Örnek: | adim: buton "Detay" | bekle: .modal`,
      `3: 'buton "Detay' adımında tırnak kapanmamış. Örnek: buton "Detay".`,
      `4: 'sekme Grafik' adımında ad tırnak içinde yazılmalı. Örnek: sekme "Detay".`,
      `5: 'buton ""' adımında ad boş. Tırnak içine ekrandaki yazıyı yazın.`,
      "6: 'adim' anahtarının değeri boş. Değeri yazın ya da anahtarı silin.",
      `7: adım 'buton "Kaydet"' yasak bir kelime içeriyor ('kaydet'). Araç salt okunur çalışır; kaydetme, onaylama, silme, gönderme ya da iptal adımı yazılamaz. Bu adımı kaldırın.`,
      "8: adım '#btn-sil' yasak bir kelime içeriyor ('sil'). Araç salt okunur çalışır; kaydetme, onaylama, silme, gönderme ya da iptal adımı yazılamaz. Bu adımı kaldırın.",
    ]);
  });

  it('bozuk URL\'yi satır numarasıyla bildirir', () => {
    expect(issuesOf('https://a.example.com\nseffaflik.epias.com.tr/home\nftp://a.example.com')).toEqual([
      "2: 'seffaflik.epias.com.tr/home' geçerli bir adres değil. Adres http:// ya da https:// ile başlamalı.",
      "3: 'ftp://a.example.com' geçerli bir adres değil. Adres http:// ya da https:// ile başlamalı.",
    ]);
  });

  it('geçersiz ekran değerini, boş değeri, tekrarlanan anahtarı ve biçimsiz parçayı bildirir', () => {
    expect(
      issuesOf(
        [
          'https://a.example.com | ekran: mobil',
          'https://a.example.com | ready:',
          'https://a.example.com | ready: a | ready: b',
          'https://a.example.com | tumu',
        ].join('\n'),
      ),
    ).toEqual([
      "1: 'ekran' değeri 'mobil' geçersiz. 'varsayilan' ya da 'tumu' yazın.",
      "2: 'ready' anahtarının değeri boş. Değeri yazın ya da anahtarı silin.",
      "3: 'ready' anahtarı birden fazla yazılmış. Her anahtarı bir kez yazın.",
      '4: \'tumu\' "anahtar: değer" biçiminde değil. Örnek: | ready: table tbody tr',
    ]);
  });

  it('dosya adını ve satırı mesajın başına koyar', () => {
    expect(() => parseUrlList('x', 'urller.txt')).toThrow(/^urller\.txt, satır 1: 'x' geçerli bir adres değil/);
  });

  it('hiç adres yoksa hata verir', () => {
    expect(issuesOf('# sadece yorum\n\n')).toEqual([
      "-: taranacak adres yok. Her satıra bir adres yazın; boş satırlar ve '#' ile başlayan satırlar yok sayılır.",
    ]);
  });
});
