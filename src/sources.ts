import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';

export type Site = { folder: string } | { url: URL };

const loopback = '127.0.0.1';
const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webm': 'video/webm',
}));

async function fileInside(root: string, pathname: string): Promise<string | undefined> {
  const actual = await realpath(pathname).catch(() => undefined);
  if (!actual) return undefined;
  const fromRoot = relative(root, actual);
  if (isAbsolute(fromRoot) || fromRoot === '..' || fromRoot.startsWith(`..${sep}`)) return undefined;
  return (await stat(actual)).isFile() ? actual : undefined;
}

async function handle(root: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', `http://${loopback}`);
  const path = decodeURIComponent(url.pathname);
  if (!['GET', 'HEAD'].includes(request.method ?? '') || path.includes('\\') || path.includes('\0')) {
    response.writeHead(400).end();
    return;
  }
  const candidate = resolve(root, `.${path}`);
  const direct = await fileInside(root, candidate);
  const index = direct ? undefined : await fileInside(root, resolve(candidate, 'index.html'));
  if (index && !url.pathname.endsWith('/')) {
    response.writeHead(308, { Location: `./${url.pathname.split('/').at(-1)}/${url.search}` }).end();
    return;
  }
  const file = direct ?? index
    ?? (!extname(path) && !path.endsWith('/') && request.headers.accept?.includes('text/html')
      ? await fileInside(root, `${candidate}.html`) : undefined);

  if (!file) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    'Content-Type': types.get(extname(file).toLowerCase()) ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
  });
  if (request.method === 'HEAD') response.end();
  else await pipeline(createReadStream(file), response);
}

/** Validate an HTTP(S) page URL without embedded credentials. */
export function httpURL(value: string): URL {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('A URL must use HTTP(S) and omit credentials.');
  }
  return url;
}

/** Normalize a base URL. Page paths are resolved relative to this base. */
export function baseURL(value: string): URL {
  const url = httpURL(value);
  if (url.hash || url.search) throw new Error('A base URL must omit query and fragment.');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

/** Validate a relative page path, allowing one leading slash, query, and fragment. */
export function pageURL(base: URL, page: string): URL {
  const pathname = page.split(/[?#]/u, 1)[0]!;
  if (/[\u0000-\u0020\u007f\\]/u.test(page) || page.startsWith('//')
    || /^[a-z][a-z\d+.-]*:/iu.test(page) || pathname.split('/').some(segment => {
      const decoded = decodeURIComponent(segment);
      return decoded === '.' || decoded === '..' || /[\\/\u0000]/u.test(decoded);
    })) throw new Error('Pages must be paths within the supplied build folder or base URL.');
  const url = new URL(page.replace(/^\//u, ''), base);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
    throw new Error('Page resolves outside the supplied base URL.');
  }
  return url;
}

export async function openSite(site: Site): Promise<{ url: URL; close: () => Promise<void> }> {
  if ('url' in site) return { url: site.url, close: async () => {} };
  const root = await realpath(site.folder);
  if (!(await stat(root)).isDirectory()) throw new Error('A build folder must be a directory.');
  const server = createServer((request, response) => {
    void handle(root, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(400);
      response.end();
    });
  });
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, loopback, () => {
      server.off('error', reject);
      resolveListen();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Could not open the local build.');
  }
  return {
    url: new URL(`http://${loopback}:${address.port}/`),
    close: () => new Promise<void>((resolveClose, reject) =>
      server.close(error => error ? reject(error) : resolveClose())),
  };
}
