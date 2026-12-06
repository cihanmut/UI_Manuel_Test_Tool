import { describe, expect, it } from 'vitest';
import { isYes } from '../src/util/prompt.js';

describe('isYes', () => {
  it('sadece "e" ve "evet" onaydır (büyük harf ve boşluklar önemsiz)', () => {
    for (const answer of ['e', 'E', 'evet', 'EVET', ' Evet ']) expect(isYes(answer), answer).toBe(true);
  });

  it('başka her cevap hayırdır', () => {
    for (const answer of ['', 'h', 'hayır', 'y', 'yes', 'ee', 'evet değil']) expect(isYes(answer), answer).toBe(false);
  });
});
