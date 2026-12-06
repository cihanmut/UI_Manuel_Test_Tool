import { describe, expect, it } from 'vitest';
import { runPool } from '../src/runner/pool.js';

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('runPool', () => {
  it('eşzamanlılık sınırını aşmaz ve sırayı korur', async () => {
    let active = 0;
    let peak = 0;
    const results = await runPool(
      [30, 10, 20, 5, 15, 25],
      2,
      async (ms, index) => {
        active++;
        peak = Math.max(peak, active);
        await delay(ms);
        active--;
        return index;
      },
      () => -1,
    );
    expect(peak).toBe(2);
    expect(results).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('bir işin hatası diğerlerini durdurmaz', async () => {
    const results = await runPool(
      ['a', 'b', 'c'],
      3,
      async (item) => {
        if (item === 'b') throw new Error('bozuk');
        return item.toUpperCase();
      },
      (error, item) => `${item}:${error instanceof Error ? error.message : ''}`,
    );
    expect(results).toEqual(['A', 'b:bozuk', 'C']);
  });

  it('boş listede hemen döner', async () => {
    expect(await runPool([], 4, () => Promise.resolve(1), () => 0)).toEqual([]);
  });
});
