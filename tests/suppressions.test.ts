import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSuppressions, parseSuppressions } from '../src/report/suppressions.js';

// Yerel takvimde 2026-12-05 öğleden sonra
const TODAY = new Date(2026, 11, 5, 15, 30);
const A = 'a3f9c2e17b0d4e85';
const B = '0123456789abcdef';

describe('gizlenenler.txt ayrıştırma', () => {
  it('yorum ve boş satırları atlar, geçerli satırı okur; gerekçe | içerebilir', () => {
    const parsed = parseSuppressions(`# bilinen sorunlar\n\n${A} | 2026-12-01 | Grafik taşması | JIRA-12\r\n`, TODAY);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.active.get(A)).toEqual({ date: '2026-12-01', reason: 'Grafik taşması | JIRA-12', line: 3 });
    expect(parsed.expired.size).toBe(0);
  });

  it('30. gün geçerli, 31. gün süresi dolmuş sayılır ve uyarı verilir', () => {
    const parsed = parseSuppressions(`${A} | 2026-11-05 | otuz gün\n${B} | 2026-11-04 | otuz bir gün\n`, TODAY);
    expect([...parsed.active.keys()]).toEqual([A]);
    expect(parsed.expired.get(B)).toEqual({ date: '2026-11-04', reason: 'otuz bir gün', line: 2 });
    expect(parsed.warnings).toEqual([
      'gizlenenler.txt, satır 2: gizleme 30 günü geçti (2026-11-04); bulgu yeniden gösteriliyor. Satırı silin ya da tarihi yenileyin.',
    ]);
  });

  it('hatalı satırlar satır numarasıyla uyarı verir ve yok sayılır', () => {
    const text = [
      'bu satır bozuk',
      `abc | 2026-12-01 | kısa iz`,
      `${A} | 2026-02-30 | geçersiz gün`,
      `${A} | 05.12.2026 | yanlış biçim`,
      `${A} | 2026-12-06 | ileri tarih`,
      `${A} | 2026-12-01 | <gerekçe yazın>`,
      `${A} | 2026-12-01 |   `,
    ].join('\n');
    const parsed = parseSuppressions(text, TODAY);
    expect(parsed.active.size).toBe(0);
    expect(parsed.warnings).toEqual([
      "gizlenenler.txt, satır 1: satır '<parmak izi> | <YYYY-AA-GG> | <gerekçe>' biçiminde değil; yok sayıldı. Satırı rapordaki Gizle butonuyla yeniden kopyalayın.",
      "gizlenenler.txt, satır 2: 'abc' geçerli bir parmak izi değil (16 haneli 0-9, a-f olmalı); yok sayıldı. Parmak izini rapordan kopyalayın.",
      "gizlenenler.txt, satır 3: '2026-02-30' geçerli bir tarih değil (YYYY-AA-GG olmalı, ör. 2026-12-05); yok sayıldı.",
      "gizlenenler.txt, satır 4: '05.12.2026' geçerli bir tarih değil (YYYY-AA-GG olmalı, ör. 2026-12-05); yok sayıldı.",
      'gizlenenler.txt, satır 5: tarih 2026-12-06 ileri bir gün; yok sayıldı. Gizlemenin yapıldığı günü yazın.',
      "gizlenenler.txt, satır 6: gerekçe yazılmamış; yok sayıldı. '<gerekçe yazın>' yerine bulgunun neden gizlendiğini yazın.",
      "gizlenenler.txt, satır 7: gerekçe yazılmamış; yok sayıldı. '<gerekçe yazın>' yerine bulgunun neden gizlendiğini yazın.",
    ]);
  });

  it('aynı iz birden çok satırdaysa en yeni tarih geçerli; geçerli satır süresi dolmuşu bastırır', () => {
    const parsed = parseSuppressions(`${A} | 2026-10-01 | eski\n${A} | 2026-12-02 | yeni\n${A} | 2026-11-20 | orta\n`, TODAY);
    expect(parsed.active.get(A)?.reason).toBe('yeni');
    expect(parsed.expired.size).toBe(0);
    expect(parsed.warnings).toEqual([]);
  });

  it('büyük harfli iz küçük harfe çevrilir', () => {
    expect(parseSuppressions(`${A.toUpperCase()} | 2026-12-01 | büyük harf\n`, TODAY).active.has(A)).toBe(true);
  });

  it('dosya yoksa boş liste; varsa proje kökünden okunur', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ui-denetci-gizli-'));
    try {
      expect(loadSuppressions(dir, TODAY).active.size).toBe(0);
      writeFileSync(path.join(dir, 'gizlenenler.txt'), `${A} | 2026-12-01 | bilinen\n`);
      expect(loadSuppressions(dir, TODAY).active.has(A)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
