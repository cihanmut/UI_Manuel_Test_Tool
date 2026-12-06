/**
 * Bağımlılıksız iş havuzu: en fazla `concurrency` iş aynı anda çalışır, sonuçlar girdi
 * sırasıyla döner. Bir işin hatası diğerlerini durdurmaz; hata `onError` ile sonuca çevrilir.
 */
export async function runPool<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  onError: (error: unknown, item: T, index: number) => R,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;

  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      const item = items[index] as T;
      try {
        results[index] = await worker(item, index);
      } catch (error) {
        results[index] = onError(error, item, index);
      }
    }
  };

  const lanes = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: lanes }, lane));
  return results;
}
