import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Browser } from 'playwright';
import { loadReport } from '../src/app/prepare.ts';
import type { WorkerMessage } from '../src/app/types.ts';
import { captureSource, launchBrowser } from '../src/browser/index.ts';
import { diff, transcriptNotices } from '../src/core/index.ts';
import { updateSticky } from '../src/sticky.ts';

const exec = promisify(execFile);
let browser: Browser;
beforeAll(async () => { browser = await launchBrowser(); });
afterAll(async () => { await browser?.close(); });

const capture = (html: string) => captureSource(browser, { html });
const changes = async (before: string, after: string) => diff(...await Promise.all([capture(before), capture(after)]));
const button = (name: string) => `<button>${name}</button>`;
const field = (name: string, id: string) => `<label for="${id}">${name}</label><input id="${id}">`;

async function cli(args: string[]) {
  try {
    const output = await exec(process.execPath, ['src/cli.ts', ...args]);
    return { ...output, code: 0 };
  } catch (error) {
    const result = error as { stdout: string; stderr: string; code: number };
    return { stdout: result.stdout, stderr: result.stderr, code: result.code };
  }
}

async function folder(run: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'hear-revision-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function serve(handler: RequestListener, run: (url: URL) => Promise<void>) {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Fixture server did not start.');
    await run(new URL(`http://127.0.0.1:${address.port}/`));
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

it('1 matches shifted generated IDs by their labels and keeps a stable rename', async () => {
  const email = field('Email', ':r1:');
  const phone = field('Phone', ':r2:');
  expect(await changes(email + phone, field('Name', ':r1:') + field('Email', ':r2:') + field('Phone', ':r3:')))
    .toMatchObject([{ kind: 'item new', after: { name: 'Name' } }]);
  expect(await changes(email + phone, field('Work email', ':r1:') + phone))
    .toMatchObject([{ kind: 'name changed', before: { name: 'Email' }, after: { name: 'Work email' } }]);
});

it('2 recognizes a roving Tab stop and native select options', async () => {
  const before = ['A', 'B', 'C'].map(button).join('');
  const widget = (entry: number) => `<div role="tablist">${['A', 'B', 'C'].map((name, i) =>
    `<button role="tab" tabindex="${i === entry ? 0 : -1}">${name}</button>`).join('')}</div>`;
  const after = await capture(widget(0) + '<select aria-label="Choice"><option>A</option><option>B</option></select>');
  expect(after.tab.entries.map(entry => entry.name)).toEqual(['A', 'Choice']);
  expect(after.tab.unreachable).toEqual([]);
  expect((await capture('<select multiple aria-label="Choice"><option>A</option><option>B</option></select>')).tab.unreachable)
    .toEqual([]);
  expect(transcriptNotices(after).join(' ')).toContain('Arrow keys were not tested.');
  const left = await capture(before);
  expect(diff(left, after).filter(change => change.sequence === 'tab' && change.severity === 'high')).toEqual([]);
  expect(diff(left, await capture(widget(-1))).filter(change => change.kind === 'now unreachable by keyboard')).toHaveLength(3);
});

it('3 reports a removed button once with the loss of reading and Tab access', async () => {
  expect(await changes(button('A'), '')).toMatchObject([{
    kind: 'item vanished', severity: 'high', sentence: expect.stringMatching(/reading order and Tab order/u),
  }]);
});

it('4 reports one list size change and a new item without shifted positions', async () => {
  const items = Array.from({ length: 10 }, (_, i) => `<li>Entry ${i + 1}</li>`);
  const list = (entries: string[]) => `<ul>${entries.join('')}</ul>`;
  expect(await changes(list(items), list(['<li>New</li>', ...items]))).toMatchObject([
    { kind: 'context changed', sentence: expect.stringMatching(/10.*11/u) }, { kind: 'item new' },
  ]);
  expect((await changes(list(items), list([...items.slice(1), items[0]!]))).map(change => change.kind)).toEqual(['order moved']);
});

const table = (rows: string) => `<table><tr><th>Name</th><th>Mail</th><th>Tel</th></tr>${rows}</table>`;

it('4 ignores table rows shifted by insertion and still reports a move', async () => {
  const row = (name: string) => `<tr><th scope="row">${name}</th><td>Shared mail</td><td>Shared tel</td></tr>`;
  const before = table(row('Alice') + row('Bob') + row('Carol'));
  const inserted = await changes(before, table(row('Dana') + row('Alice') + row('Bob') + row('Carol')));
  expect(inserted.every(change => change.kind === 'item new')).toBe(true);
  const moved = await changes(before, table(row('Bob') + row('Carol') + row('Alice')));
  expect(moved).toMatchObject([{ kind: 'order moved', after: { role: 'row' } }]);
});

it('5 assigns the Tel header and third column after a colspan and a rowspan', async () => {
  const report = await capture(table('<tr><td colspan="2">A</td><td>090</td></tr>'
    + '<tr><td rowspan="2">B</td><td>x</td><td>080</td></tr><tr><td>y</td><td>070</td></tr>'));
  for (const number of ['090', '070']) {
    expect(report.reading.find(entry => entry.name === number)?.context.table)
      .toMatchObject({ column: 3, columnHeader: 'Tel' });
  }
});

it('6 omits false defaults in speech and preserves their state transitions', async () => {
  const report = await capture(table('<tr><td>A</td><td>B</td><td>C</td></tr>')
    + '<input aria-label="Email"><input aria-label="Locked" readonly>'
    + '<select multiple aria-label="Choices"><option>A</option><option>B</option></select>');
  expect(report.reading.map(entry => entry.phrase).join(' ')).not.toMatch(/editable|optional|not selected/u);
  expect(report.reading.find(entry => entry.name === 'Locked')?.phrase).toContain('read only');
  const states = await changes('<input id="email" aria-label="Email" readonly required>',
    '<input id="email" aria-label="Email">');
  expect(states).toMatchObject([{ kind: 'state changed', sentence: expect.stringMatching(/read only to editable.*required to optional/u) }]);
});

it('7 reports both a one-sided page and a failed page, then finishes the run', async () => {
  await serve((request, response) => {
    const path = request.url!;
    const status = path === '/before/pricing' ? 404 : path === '/after/legacy' ? 410
      : path.endsWith('/broken') ? (path.startsWith('/before') ? 404 : 500) : 200;
    response.writeHead(status, { 'Content-Type': 'text/html' }).end(button(path.startsWith('/before') ? 'Buy' : 'Order'));
  }, async url => {
    const { code, stdout } = await cli(['compare', '--before-url', new URL('before/', url).href, '--after-url',
      new URL('after/', url).href, '--page', '/pricing', '--page', '/broken', '--page', '/legacy', '--page', '/', '--json']);
    expect(code).toBe(3);
    const json = JSON.parse(stdout);
    expect(json.pages).toMatchObject([
      { page: '/pricing', status: 'added', changes: [{ kind: 'page added' }],
        issues: [{ side: 'before', reason: '/pricing does not exist in before (HTTP 404).' }] },
      { page: '/broken', status: 'failed', changes: [], issues: [
        { side: 'before', reason: expect.stringContaining('does not exist in before') },
        { side: 'after', reason: expect.stringContaining('HTTP 500') },
      ] },
      { page: '/legacy', status: 'removed', changes: [{ kind: 'page removed' }],
        issues: [{ side: 'after', reason: '/legacy does not exist in after (HTTP 410).' }] },
      { page: '/', changes: [{ kind: 'name changed' }] },
    ]);
    const messages: WorkerMessage[] = [];
    await loadReport({ kind: 'example', id: 'shop' }, message => messages.push(message), () => stdout);
    expect(messages.at(-1)).toMatchObject({ kind: 'success', result: { findingCount: 3, pages: [
      { speech: { before: expect.stringContaining('/pricing does not exist in before') } },
      { report: { status: 'failed' }, speech: { after: expect.stringContaining('HTTP 500') } },
      { report: { status: 'removed' } },
      { report: { page: '/' } },
    ] } });
  });
});

it('8 follows same-origin redirects and names a blocked destination', async () => {
  let externalHits = 0;
  await serve((_request, response) => {
    externalHits++;
    response.writeHead(200).end();
  }, async other => {
    await serve((request, response) => {
      switch (request.url) {
        case '/final':
          response.writeHead(200, { 'Content-Type': 'text/html' })
            .end(button('Redirected') + '<script defer src="/script-start"></script><script defer src="/external-script"></script>');
          return;
        case '/asset.js':
          response.writeHead(200, { 'Content-Type': 'text/javascript' })
            .end('document.body.insertAdjacentHTML("beforeend", "<button>Redirected script</button>")');
          return;
        case '/script-start':
          response.writeHead(307, { Location: '/asset.js' }).end();
          return;
        case '/external':
        case '/external-script':
          response.writeHead(302, { Location: new URL('destination?secret=1', other).href }).end();
          return;
        default:
          response.writeHead(302, { Location: request.url === '/loop' ? '/loop' : '/final' }).end();
      }
    }, async url => {
      const result = await captureSource(browser, { url: new URL('start', url) });
      expect(result.reading.map(entry => entry.name)).toEqual(['Redirected', 'Redirected script']);
      expect(result.resourceFailures).toEqual({
        count: 1, addresses: [new URL('destination', other).href], crossOriginScript: true,
      });
      await expect(captureSource(browser, { url: new URL('external', url) }))
        .rejects.toThrow(`Cross-origin redirect blocked: ${new URL('destination', other).href}`);
      await expect(captureSource(browser, { url: new URL('loop', url) })).rejects.toThrow(/redirect limit/iu);
    });
  });
  expect(externalHits).toBe(0);
});

it('9 serves a folder route with a slash so its relative script runs', async () => folder(async directory => {
  await mkdir(join(directory, 'docs'));
  await writeFile(join(directory, 'docs', 'app.js'), 'document.body.innerHTML="<button>Docs script</button>"');
  await writeFile(join(directory, 'docs', 'index.html'), '<script defer src="app.js"></script>');
  const result = await cli(['transcript', '--folder', directory, '--page', '/docs', '--json']);
  expect(result.code).toBe(0);
  expect(JSON.parse(result.stdout).transcript.reading).toMatchObject([{ name: 'Docs script' }]);
}));

it('10 counts failed and blocked resources, strips queries, and qualifies the headline', async () => {
  await serve((_request, response) => response.writeHead(200).end(), async other => {
    await serve((request, response) => {
      if (request.url?.startsWith('/fail')) return response.writeHead(404).end();
      const scripts = Array.from({ length: 5 }, (_, i) => `<script src="/fail${i}.js?secret=1"></script>`);
      if (request.url === '/after/') scripts.unshift(`<script src="${new URL('blocked.js?secret=2', other)}"></script>`);
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(`${button('Same')}${scripts.join('')}`);
    }, async url => {
      const result = await cli(['compare', '--before-url', new URL('before/', url).href,
        '--after-url', new URL('after/', url).href]);
      expect(result.code).toBe(0);
      const [headline, ...lines] = result.stdout.split('\n');
      expect(headline).toMatch(/no changes.*captured data/iu);
      const note = lines.find(line => line.includes('(after)') && line.includes('resources'));
      expect(note).toContain('6');
      expect(note).toContain('blocked.js');
      expect(note?.match(/\.js/gu)).toHaveLength(5);
      expect(note).not.toContain('secret');
      expect(note).toContain('A blocked cross-origin script can hide a change.');
    });
  });
});

it('11 captures differences drawn 600 ms after load and warns on a quiet-wait cap', async () => {
  const delayed = (name: string) => `<script>setTimeout(() => document.body.innerHTML = "${button(name)}", 600)</script>`;
  expect((await changes(delayed('Before'), delayed('After'))).map(change => change.kind)).toContain('name changed');
  const busy = await capture('<p>0</p><script>setInterval(() => document.querySelector("p").textContent++, 100)</script>');
  expect(busy.warnings).toContain('settle-limit');
  expect(transcriptNotices(busy).join(' ')).toMatch(/quiet.*limit/iu);
  expect(busy).toMatchObject({ durationMs: expect.any(Number) });
});

it('12 clears the previous run’s clips and keeps unrelated output', async () => folder(async directory => {
  const args = ['compare', '--before-folder', 'sample/before', '--after-folder', 'sample/after', '--output', directory];
  for (const name of ['before.wav', 'after.wav', 'after.aiff']) {
    await writeFile(join(directory, name), 'previous capture');
  }
  await writeFile(join(directory, 'other.wav'), 'keep');
  await mkdir(join(directory, 'before.aiff'));
  expect((await cli(args)).code).toBe(0);
  expect(await readdir(directory)).toEqual(['after.txt', 'before.aiff', 'before.txt', 'comment.md', 'other.wav', 'report.json']);
  expect(await readFile(join(directory, 'other.wav'), 'utf8')).toBe('keep');
}));

it('13 updates only the marked comment by the authenticated author', async () => {
  const marker = '<!-- hear-the-pr:comparison -->';
  const request = vi.fn<typeof fetch>(async (url, init) => {
    if (String(url).endsWith('/user')) return Response.json({ login: 'preview-bot' });
    if (init?.method === 'GET') return Response.json([
      { id: 1, body: marker + '\nold', user: { login: 'github-actions[bot]' } },
      { id: 2, body: marker + '\nold', user: { login: 'preview-bot' } },
      { id: 3, body: 'No marker', user: { login: 'preview-bot' } },
    ]);
    return new Response(null, { status: 204 });
  });
  expect(await updateSticky({ apiURL: 'https://example.invalid', repository: 'example/shop', pull: 1,
    token: 'fixture', body: 'Refreshed', request })).toBe('updated');
  expect(request.mock.calls.filter(([, init]) => init?.method !== 'GET').map(([url]) => url))
    .toEqual(['https://example.invalid/repos/example/shop/issues/comments/2']);
});

it('reports a button replaced by a plain div once per sequence', async () => {
  const replaced = await changes(`<h1>T</h1>${button('One')}<p>x</p>`, '<h1>T</h1><div onclick="1">One</div><p>x</p>');
  expect(replaced.map(change => [change.sequence, change.kind])).toEqual([
    ['reading', 'role changed'], ['tab', 'now unreachable by keyboard'],
  ]);
  expect(replaced[0]).toMatchObject({ before: { phrase: 'button, One' }, after: { phrase: 'text, One' },
    sentence: '“One” is now announced as text instead of button.' });
  const unnamed = await changes('<button aria-label="Close">x</button>', '<button></button>');
  expect(unnamed.some(change => change.kind === 'name lost')).toBe(true);
});
