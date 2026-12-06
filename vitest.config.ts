import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Gerçek Chrome testleri paralel dosyalarda yükte 5 sn'yi aşabiliyor
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
