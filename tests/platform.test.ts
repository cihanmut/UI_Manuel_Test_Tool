import { describe, expect, it } from 'vitest';
import type { RunUnit } from '../src/types.js';
import { currentOs, reportDirName, screenshotName, slug } from '../src/util/platform.js';

describe('platform', () => {
  it('işletim sistemini çevirir', () => {
    expect(currentOs('win32')).toBe('windows');
    expect(currentOs('darwin')).toBe('macos');
  });

  it('rapor klasörü adı YYYY-AA-GG_SSDD-ortam-sistem', () => {
    expect(reportDirName(new Date(2026, 11, 3, 8, 5), 'test', 'windows')).toBe('2026-12-03_0805-test-windows');
  });

  it('dosya adında Türkçe karakter, boşluk ve özel karakter bırakmaz', () => {
    expect(slug('/Üretim Planı/Şubat?tarih=2024-01-01')).toBe('uretim-plani-subat-tarih-2024-01-01');
    expect(slug('/')).toBe('sayfa');
  });

  it('görüntü adı sıra, ürün, yol, ekran ve tarayıcıdan oluşur', () => {
    const unit: RunUnit = {
      target: {
        product: 'seffaflik',
        env: 'test',
        url: 'https://x.example.com/home',
        entry: { raw: 'https://x.example.com/home', line: 1, screens: 'varsayilan' },
      },
      viewport: { label: '1536x864@1.25', width: 1536, height: 864, scale: 1.25 },
      browser: 'msedge',
    };
    const name = screenshotName(6, unit);
    expect(name).toBe('007-seffaflik-home-1536x864_1.25-msedge.png');
    expect(name).toMatch(/^[a-z0-9._-]+$/);
  });
});
