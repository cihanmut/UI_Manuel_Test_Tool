import type { Page } from 'playwright';
import type { PageEvents } from '../types.js';

/**
 * Sayfanın olaylarını dinlemeye başlar ve canlı dolan bir `PageEvents` döner. Sayfa açılmadan
 * (goto'dan önce) çağrılmalı ki ilk yüklemedeki hatalar da yakalansın. Filtre uygulanmaz.
 */
export function collectPageEvents(page: Page): PageEvents {
  const events: PageEvents = { consoleErrors: [], pageErrors: [], failedRequests: [], errorResponses: [] };
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const { url, lineNumber } = message.location();
    const entry: PageEvents['consoleErrors'][number] = { text: message.text() };
    if (url !== '') entry.location = `${url}:${lineNumber + 1}`;
    events.consoleErrors.push(entry);
  });
  page.on('pageerror', (error) => {
    events.pageErrors.push({ message: error.message });
  });
  page.on('requestfailed', (request) => {
    events.failedRequests.push({
      url: request.url(),
      method: request.method(),
      error: request.failure()?.errorText ?? 'bilinmeyen hata',
    });
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    events.errorResponses.push({ url: response.url(), method: response.request().method(), status: response.status() });
  });
  return events;
}
