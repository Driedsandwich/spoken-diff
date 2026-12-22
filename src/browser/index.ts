import type { Browser, Page } from 'playwright';
import type { CaptureWarning, Transcript } from '../core/types.ts';
import { capturePage } from './capture.ts';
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

/** Use a fresh context per capture. HTTP(S) requests are restricted to the supplied origin. */
export async function captureSource(
  browser: Browser, source: { html: string } | { url: URL }, options?: CaptureOptions,
): Promise<Transcript> {
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
  try {
    const origin = 'url' in source ? source.url.origin : undefined;
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() !== 'GET') return route.abort();
      const response = await route.fetch({ maxRedirects: 0, timeout: 12_000 }).catch(() => undefined);
      if (!response) return route.abort();
      try {
        if (response.status() >= 300 && response.status() < 400 && response.headers().location) {
          await route.fulfill({ status: 502, body: 'Use a direct URL for accessibility capture.' });
        } else {
          await route.fulfill({ response });
        }
      } finally {
        await response.dispose();
      }
    });
    await context.routeWebSocket('**/*', socket => socket.close());
    const page = await context.newPage();
    const warnings = new Set<CaptureWarning>();
    page.on('pageerror', () => warnings.add('script-error'));
    page.on('requestfailed', request => {
      if (request.failure()?.errorText !== 'net::ERR_ABORTED') warnings.add('resource-failed');
    });
    page.on('response', response => {
      if (response.status() >= 400) warnings.add('resource-failed');
    });
    if ('url' in source) {
      const response = await page.goto(source.url.href, { waitUntil: 'load', timeout: 15_000 });
      if (!response?.ok()) throw new Error(`Page load failed (HTTP ${response?.status() ?? 'unknown'}).`);
      if (new URL(page.url()).origin !== origin) throw new Error('Page redirected to a different origin.');
      const mediaType = response.headers()['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
      if (mediaType && !['text/html', 'application/xhtml+xml', 'image/svg+xml'].includes(mediaType)) {
        throw new Error('Page load failed. The response was not an HTML, XHTML, or SVG document.');
      }
    } else {
      await page.setContent(source.html, { waitUntil: 'load', timeout: 15_000 });
    }
    const result = await capturePage(page, options);
    for (const warning of result.warnings ?? []) warnings.add(warning);
    if (warnings.size) result.warnings = [...warnings].sort();
    return result;
  } finally {
    await context.close();
  }
}
