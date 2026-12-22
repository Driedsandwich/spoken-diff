import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';
import { buildTranscript, renderJSON } from '../src/core/index.ts';

const prefix = '/nested/report-viewer/';
const dist = resolve('dist');

it('opens the built viewer under a subfolder and works without requests after load', async () => {
  const requests: string[] = [];
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    requests.push(pathname);
    const filename = resolve(dist, pathname.slice(prefix.length) || 'index.html');
    if (!pathname.startsWith(prefix) || !filename.startsWith(dist + sep)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const content = await readFile(filename);
      response.writeHead(200, { 'content-type': filename.endsWith('.js') ? 'text/javascript' : 'text/html' }).end(content);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch().catch(error => {
    server.close();
    throw error;
  });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Smoke-test server did not start.');
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(5_000);
    const network: string[] = [];
    const errors: string[] = [];
    let loaded = false;
    page.on('load', () => { loaded = true; });
    context.on('request', request => {
      if (loaded && /^https?:/u.test(request.url())) network.push(request.url());
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });

    const response = await page.goto(`http://127.0.0.1:${address.port}${prefix}`, { waitUntil: 'load' });
    expect(response?.ok()).toBe(true);
    const startupRequests = requests.length;
    await context.setOffline(true);
    await page.getByText('5 grouped findings, 4 high severity, from 7 raw findings.').waitFor();
    const screenshots = page.getByRole('img', { name: /Screenshot of the (before|after) page/u });
    await expect.poll(() => screenshots.evaluateAll(images =>
      images.every(image => image instanceof HTMLImageElement && image.naturalWidth > 0) ? images.length : 0)).toBe(2);
    await page.getByText('role changed — “Add to cart”', { exact: false }).waitFor();
    await page.getByText('Raw findings (7)', { exact: true }).click();
    await page.locator('pre').filter({ hasText: '"kind": "now unreachable by keyboard"' }).first().waitFor();
    await page.getByText('Reading order', { exact: true }).click();
    await page.getByText('Previous role: button', { exact: true }).first().waitFor();
    await page.getByText(/Screenshot rectangle in CSS pixels:/u).first().waitFor();
    await page.getByText('Text transcript (before)', { exact: true }).click();
    await page.locator('pre:visible').filter({ hasText: 'button, Add to cart' }).first().waitFor();

    const before = page.getByRole('button', { name: 'Play before' });
    await before.focus();
    await before.press('Enter');
    await page.getByText(/^Playing before: /u).waitFor({ timeout: 8_000 });
    await page.getByRole('button', { name: 'Stop', exact: true }).press('Enter');
    await page.getByText('Audio ready.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Play after' }).click();
    await page.getByText(/^Playing after: /u).waitFor({ timeout: 8_000 });

    const visual = page.getByRole('button', { name: 'Visual-only shop change' });
    await visual.focus();
    await visual.press('Space');
    await page.getByText('No findings in the captured data. See page notes.', { exact: true }).waitFor();
    for (const side of ['Before', 'After']) {
      await page.getByText(`${side} · Live announcements were not monitored. The transcript includes initial reading content.`, {
        exact: true,
      }).waitFor();
    }
    expect(await page.getByRole('button', { name: 'Play before' }).isDisabled()).toBe(true);

    const input = page.getByLabel('Report file', { exact: true });
    await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{') });
    await page.getByText('This file is not valid JSON.', { exact: false }).waitFor();

    const empty = buildTranscript({ nodes: [], tab: { order: [], status: 'complete', cycle: [], presses: 0 } });
    const literal = '<strong data-report-markup>Literal report text</strong>';
    const json = renderJSON([
      { page: '/', before: empty, after: empty, changes: [] },
      { page: literal, before: empty, after: empty, changes: [] },
    ]);
    await page.evaluate(reportText => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([reportText], 'dropped.json', { type: 'application/json' }));
      document.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, cancelable: true }));
    }, json);
    await page.getByRole('heading', { name: 'dropped.json' }).waitFor();
    await page.getByText('No findings in this report.', { exact: true }).waitFor();
    await page.getByLabel('Report page', { exact: true }).selectOption('1');
    await page.getByRole('heading', { name: literal, exact: true }).waitFor();
    expect(await page.locator('[data-report-markup]').count()).toBe(0);

    const partial = renderJSON([
      { page: '/pricing', before: empty, after: empty, status: 'failed', issues: [
        { side: 'before', reason: '/pricing does not exist in before (HTTP 404).' },
        { side: 'after', reason: '/pricing failed in after. Page load failed (HTTP 500).' },
      ], changes: [], durationMs: 125 },
      { page: '/docs', before: empty, after: { ...empty, warnings: ['resource-failed'], resourceFailures: {
        count: 2, addresses: ['/blocked.js', '/missing.js'], crossOriginScript: true,
      } }, changes: [] },
    ]);
    await input.setInputFiles({ name: 'partial.json', mimeType: 'application/json', buffer: Buffer.from(partial) });
    await page.getByText('No findings in the captured data. See page notes.', { exact: true }).waitFor();
    await page.getByText('Comparison unavailable for this page.', { exact: true }).waitFor();
    await page.getByText('/pricing does not exist in before (HTTP 404).', { exact: true }).waitFor();
    await page.getByText('Page capture took 125 ms.', { exact: true }).waitFor();
    await page.getByLabel('Report page', { exact: true }).selectOption('1');
    const resourceNote = /2 blocked or failed requests.*\/blocked\.js.*\/missing\.js.*can hide a change/u;
    await page.locator('p').filter({ hasText: resourceNote }).waitFor();
    await page.getByText('Text transcript (after)', { exact: true }).click();
    await page.locator('pre:visible').filter({ hasText: resourceNote }).waitFor();

    await page.getByRole('button', { name: 'Shop refactor', exact: true }).click();
    await page.getByText('5 grouped findings, 4 high severity, from 7 raw findings.').waitFor();
    expect(requests).toHaveLength(startupRequests);
    expect(network).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await new Promise<void>(done => server.close(() => done()));
  }
});
