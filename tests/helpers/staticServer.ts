import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

export interface StaticServer {
  /** Sondaki '/' olmadan kök adres, ör. http://127.0.0.1:53211 */
  url: string;
  /** Sunucuya gelen isteklerin yolu ve parametreleri, geliş sırasıyla. */
  requests: string[];
  /** Başarılı giriş sayısı (auth açıksa). */
  logins(): number;
  /** Bütün oturumları geçersiz kılar: süresi dolmuş oturum denemesi için. */
  expireSessions(): void;
  close(): Promise<void>;
}

export interface StaticServerOptions {
  root?: string;
  /**
   * Basit giriş: `POST /giris/gonder` (k, s, next alanları) doğruysa çerez verir; `/giris/korumali*`
   * sayfaları çerez yoksa `/giris/giris.html?next=...` adresine yönlendirir.
   */
  auth?: { username: string; password: string; loginPage?: string };
}

const SESSION_COOKIE = 'oturum';
const DEFAULT_LOGIN_PAGE = '/giris/giris.html';

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function cookieValue(request: IncomingMessage, name: string): string | undefined {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}

function redirect(response: ServerResponse, location: string, cookie?: string): void {
  response.writeHead(302, { location, ...(cookie === undefined ? {} : { 'set-cookie': cookie }) }).end();
}

/** Yönlendirme hedefi sadece bu sunucudaki bir yol olabilir. */
function localPath(next: string | null): string {
  return next !== null && next.startsWith('/') && !next.startsWith('//') ? next : '/giris/korumali.html';
}

/** tests/fixtures/ altını rastgele bir portta sunan bağımlılıksız sunucu. */
export async function startStaticServer(options: StaticServerOptions = {}): Promise<StaticServer> {
  const root = options.root ?? FIXTURES_DIR;
  const auth = options.auth;
  const requests: string[] = [];
  const sessions = new Set<string>();
  let logins = 0;

  const handleAuth = async (request: IncomingMessage, response: ServerResponse, requested: URL): Promise<boolean> => {
    if (auth === undefined) return false;
    const loginPage = auth.loginPage ?? DEFAULT_LOGIN_PAGE;
    if (request.method === 'POST' && requested.pathname === '/giris/gonder') {
      const form = new URLSearchParams(await readBody(request));
      const next = localPath(form.get('next'));
      if (form.get('k') === auth.username && form.get('s') === auth.password) {
        const token = randomUUID();
        sessions.add(token);
        logins++;
        redirect(response, next, `${SESSION_COOKIE}=${token}; Path=/; HttpOnly`);
      } else {
        redirect(response, `${loginPage}?hata=1&next=${encodeURIComponent(next)}`);
      }
      return true;
    }
    if (requested.pathname.startsWith('/giris/korumali')) {
      const token = cookieValue(request, SESSION_COOKIE);
      if (token === undefined || !sessions.has(token)) {
        redirect(response, `${loginPage}?next=${encodeURIComponent(requested.pathname + requested.search)}`);
        return true;
      }
    }
    return false;
  };

  const server: Server = createServer((request, response) => {
    const requested = new URL(request.url ?? '/', 'http://localhost');
    requests.push(`${requested.pathname}${requested.search}`);
    handleAuth(request, response, requested).then(
      (handled) => {
        if (!handled) serveFile(response, requested);
      },
      () => response.writeHead(500).end(),
    );
  });

  const serveFile = (response: ServerResponse, requested: URL): void => {
    const pathname = decodeURIComponent(requested.pathname);
    const file = path.resolve(root, `.${pathname}`);
    if (!file.startsWith(root + path.sep)) {
      response.writeHead(403).end();
      return;
    }
    readFile(file).then(
      (body) => {
        response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
        response.end(body);
      },
      () => response.writeHead(404, { 'content-type': 'text/plain' }).end('bulunamadı'),
    );
  };
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    logins: () => logins,
    expireSessions: () => sessions.clear(),
    close: () =>
      new Promise((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
