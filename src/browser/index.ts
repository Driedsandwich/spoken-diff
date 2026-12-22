import type { Browser, Page, Request, Response } from 'playwright';
import type { CaptureWarning, Transcript } from '../core/types.ts';
import { capturePage, watchNetwork } from './capture.ts';
import type { CaptureOptions } from './capture.ts';

export type { CaptureOptions } from './capture.ts';

/** Launch Chromium for CLI capture. Browser processes receive only runtime essentials. */
export async function launchBrowser(): Promise<Browser> {
  const { chromium } = await import('playwright');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(PATH|LANG|LC_.*|HOME|USERPROFILE|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|TZ|LD_LIBRARY_PATH)$/i.test(key)
  ));
  return chromium.launch({ env });
}

/** Capture inline HTML in a fresh Chromium context, or inspect a caller-owned Chromium Page. */
export async function transcript(input: string | Page, options?: CaptureOptions): Promise<Transcript> {
  if (typeof input !== 'string') return capturePage(input, options);
  const browser = await launchBrowser();
  try {
    return await captureSource(browser, { html: input }, options);
  } finally {
    await browser.close();
  }
}

const redirectLimit = 8;
const loadTimeoutMs = 15_000;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

export class PageLoadError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

function displayAddress(url: URL): string {
  return url.origin === 'null' ? url.protocol : url.origin + url.pathname;
}

/** Use a fresh context per capture. HTTP(S) requests are restricted to the supplied origin. */
export async function captureSource(
  browser: Browser, source: { html: string } | { url: URL }, options?: CaptureOptions,
): Promise<Transcript> {
  const started = performance.now();
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
  let network: ReturnType<typeof watchNetwork> | undefined;
  try {
    const origin = 'url' in source ? source.url.origin : undefined;
    const page = await context.newPage();
    network = watchNetwork(page);
    const warnings = new Set<CaptureWarning>();
    const failures = new Map<Request, string>();
    const blockedScripts = new Set<string>();
    const blockedSockets: string[] = [];
    let navigating: { url: URL; next?: URL; error?: string } | undefined;
    function failed(request: Request, url: URL, blocked = false) {
      const address = displayAddress(url);
      if (blocked && request.resourceType() === 'script') blockedScripts.add(address);
      if (!failures.has(request)) failures.set(request, address);
    }
    await context.route('**/*', async route => {
      const request = route.request();
      let url = new URL(request.url());
      const main = navigating && url.href === navigating.url.href && request.isNavigationRequest()
        && request.frame() === page.mainFrame() ? navigating : undefined;
      const fail = (reason: string, blocked = false) => {
        if (main) main.error = reason;
        failed(request, url, blocked);
        return route.abort('aborted');
      };
      if (url.origin !== origin || url.username || url.password) {
        return fail(`Cross-origin request blocked: ${displayAddress(url)}`, true);
      }
      if (request.method() !== 'GET') return fail('Only GET requests are allowed during capture.');
      const deadline = performance.now() + 12_000;
      for (let hops = 0; ; hops++) {
        const timeout = deadline - performance.now();
        if (timeout <= 0) return fail(`Request timed out: ${displayAddress(url)}`);
        const response = await route.fetch({ url: url.href, maxRedirects: 0, timeout }).catch(() => undefined);
        if (!response) return fail(`Request failed: ${displayAddress(url)}`);
        try {
          const location = response.headers().location;
          if (!redirectStatuses.has(response.status()) || !location) {
            if (response.status() >= 400) failed(request, url);
            return await route.fulfill({ response });
          }
          const target = URL.parse(location, url);
          if (!target) return await fail('Invalid HTTP redirect target.');
          url = target;
          if (url.origin !== origin || url.username || url.password || !/^https?:$/u.test(url.protocol)) {
            return await fail(`Cross-origin redirect blocked: ${displayAddress(url)}`, true);
          }
          // Navigate to the new document address so relative URLs use its location.
          // Follow resource hops in the route handler so Chromium cannot bypass request restrictions.
          if (main) {
            main.next = url;
            return await route.abort('aborted');
          }
          if (hops >= redirectLimit) return await fail(`HTTP redirect limit reached: ${displayAddress(url)}`);
        } finally {
          await response.dispose();
        }
      }
    });
    await context.routeWebSocket('**/*', socket => {
      blockedSockets.push(displayAddress(new URL(socket.url())));
      return socket.close();
    });
    page.on('pageerror', () => warnings.add('script-error'));
    page.on('requestfailed', request => {
      if (request.failure()?.errorText !== 'net::ERR_ABORTED') failed(request, new URL(request.url()));
    });
    if ('url' in source) {
      const deadline = performance.now() + loadTimeoutMs;
      let url = new URL(source.url);
      let response: Response | null;
      for (let hops = 0; ; hops++) {
        const timeout = deadline - performance.now();
        if (timeout <= 0) throw new PageLoadError('Page load timed out.');
        const attempt: NonNullable<typeof navigating> = { url: new URL(url) };
        attempt.url.hash = '';
        navigating = attempt;
        try {
          response = await page.goto(url.href, { waitUntil: 'load', timeout });
        } catch (error) {
          if (!attempt.next) throw new PageLoadError(attempt.error
            ?? (error instanceof Error && error.name === 'TimeoutError' ? 'Page load timed out.' : 'Page navigation failed.'));
          if (hops >= redirectLimit) throw new PageLoadError(`HTTP redirect limit reached: ${displayAddress(attempt.next)}`);
          url = attempt.next;
          continue;
        } finally {
          navigating = undefined;
        }
        break;
      }
      if (!response?.ok()) throw new PageLoadError(`Page load failed (HTTP ${response?.status() ?? 'unknown'}).`, response?.status());
      if (new URL(page.url()).origin !== origin) throw new PageLoadError('Page redirected to a different origin.');
      const mediaType = response.headers()['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
      if (mediaType && !['text/html', 'application/xhtml+xml', 'image/svg+xml'].includes(mediaType)) {
        throw new PageLoadError('Page load failed. The response was not an HTML, XHTML, or SVG document.');
      }
    } else {
      await page.setContent(source.html, { waitUntil: 'load', timeout: loadTimeoutMs });
    }
    const result = await capturePage(page, options, network);
    for (const warning of result.warnings ?? []) warnings.add(warning);
    const failedCount = failures.size + blockedSockets.length;
    if (failedCount) {
      warnings.add('resource-failed');
      const addresses = [...new Set([...blockedScripts].sort().concat([...failures.values(), ...blockedSockets].sort()))].slice(0, 5);
      result.resourceFailures = { count: failedCount, addresses, crossOriginScript: blockedScripts.size > 0 };
    }
    if (warnings.size) result.warnings = [...warnings].sort();
    result.durationMs = Math.round(performance.now() - started);
    return result;
  } finally {
    network?.stop();
    await context.close();
  }
}
