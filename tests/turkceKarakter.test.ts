import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TextSample, TextSource } from '../src/checks/dom.js';
import { MOJIBAKE_PATTERNS, mojibakeFindings, mojibakeIn, turkceKarakter } from '../src/checks/turkce-karakter.js';
import { chromeAvailable, startCheckHarness, type CheckHarness } from './helpers/checkHarness.js';

const MESSAGE = /^[A-ZÇĞİÖŞÜ][^\n]*\.$/;

function sample(text: string, extra: { source?: TextSource; inCode?: boolean } = {}): TextSample {
  return { text, source: extra.source ?? 'metin', selector: '#x', box: { x: 0, y: 0, width: 10, height: 10 }, inCode: extra.inCode ?? false };
}

describe('mojibakeFindings', () => {
  it('her bozuk kalıp, UTF-8 Türkçe harflerin Latin-1 olarak okunmasından elde edilir', () => {
    const latin1 = (text: string): string => Buffer.from(text, 'utf8').toString('latin1');
    const cp1252Like = MOJIBAKE_PATTERNS.filter((p) => p !== '�');
    expect(cp1252Like).toHaveLength(12);
    // ı, İ, ç, ö, ü ve büyük Ç/Ö/Ü dışındakiler 0x80–0x9F baytı içerir: Latin-1'de kontrol karakteri olur
    for (const letter of ['ç', 'ı', 'İ', 'ö', 'ü']) expect(mojibakeIn(latin1(letter))).not.toEqual([]);
    for (const letter of ['ğ', 'Ğ', 'ş', 'Ş', 'Ç', 'Ö', 'Ü']) expect(mojibakeIn(latin1(letter))).not.toEqual([]);
  });

  it('"Ã¼" ve "�" yakalanır; mesaj Türkçe tek cümle', () => {
    const findings = mojibakeFindings([sample('Ã¼rÃ¼n'), sample('Tan� verisi'), sample('Ã§Ä±kÄ±ÅŸ', { source: 'title' })]);
    expect(findings.map((f) => f.message)).toEqual([
      'Bozuk Türkçe karakter: "Ã¼rÃ¼n".',
      'Bozuk Türkçe karakter: "Tan� verisi".',
      'Bozuk Türkçe karakter: "Ã§Ä±kÄ±ÅŸ" (title özniteliği).',
    ]);
    expect(findings[0]).toMatchObject({ checkId: 'turkce-karakter', severity: 'kritik', selector: '#x', details: { desen: 'Ã¼', kaynak: 'metin', tekrar: 1 } });
    expect(findings[2]?.details?.desen).toBe('Ã§ Ä± ÅŸ');
    for (const finding of findings) expect(finding.message).toMatch(MESSAGE);
  });

  it('doğru Türkçe metin (İş, çıkış, Öğle ve bütün Türkçe harfler) yakalanmaz', () => {
    expect(mojibakeFindings(['İş', 'çıkış', 'Öğle', 'ÇĞİÖŞÜ çğıöşü', 'Âlâ, kâr, rüzgâr', 'Ağrı Dağı'].map((t) => sample(t)))).toEqual([]);
  });

  it('kod bloğu da taranır (istisna yok)', () => {
    expect(mojibakeFindings([sample('Ã¼', { inCode: true })])).toHaveLength(1);
  });

  it('aynı metin tek bulgu olur', () => {
    const findings = mojibakeFindings([sample('Ã¼rÃ¼n'), sample('Ã¼rÃ¼n')]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.details?.tekrar).toBe(2);
  });
});

const chromeInstalled = await chromeAvailable();
if (!chromeInstalled) console.warn("Google Chrome bulunamadı; 'turkce-karakter' tarayıcı testleri atlandı.");

describe.skipIf(!chromeInstalled)("'turkce-karakter' fixture'larda (gerçek Chrome)", () => {
  let harness: CheckHarness;

  beforeAll(async () => {
    harness = await startCheckHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('pozitif: Ã¼, Ä°/ÅŸ, � ve title özniteliği yakalanır', async () => {
    const run = await harness.run(turkceKarakter, 'kontroller/turkce-karakter-var.html');
    expect(run.error).toBeUndefined();
    expect(run.findings.map((f) => [f.selector, f.details?.kaynak, f.details?.metin])).toEqual([
      ['#baslik', 'metin', 'Ã¼rÃ¼n listesi'],
      ['#sehir', 'metin', 'Ä°stanbul ÅŸirketleri'],
      ['#bilinmeyen', 'metin', 'Tan� verisi'],
      ['#cikis', 'title', 'Ã§Ä±kÄ±ÅŸ'],
    ]);
    for (const finding of run.findings) {
      expect(finding.severity).toBe('kritik');
      expect(finding.box?.width).toBeGreaterThan(0);
    }
  });

  it('negatif: doğru Türkçe metin (İş, çıkış, Öğle) yakalanmaz', async () => {
    const run = await harness.run(turkceKarakter, 'kontroller/turkce-karakter-yok.html');
    expect(run.error).toBeUndefined();
    expect(run.ran).toBe(true);
    expect(run.findings).toEqual([]);
  });
});
