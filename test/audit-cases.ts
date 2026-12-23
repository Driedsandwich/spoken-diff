import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Announcement, PageReport } from '../src/core/types.ts';

const exec = promisify(execFile);
const button = '<button id="act">Continue</button>';
const options = (expanded: boolean) => `<button aria-expanded="${expanded}">Options</button>`;
const nested = (tag: string) => `<${tag}>${button}</${tag.split(' ')[0]}>`;
const table = (head: string) => `<table><caption>Stock</caption><tr><th>${head}</th></tr><tr><td>4</td></tr></table>`;
const modal = '<dialog id="dialog"><button>Close</button></dialog>';
const shadow = (mode: string, name: string) =>
  `<div id="host"></div><script>document.querySelector('#host').attachShadow({mode:'${mode}'}).innerHTML='<button>${name}</button>'</script>`;
const compare = (before: string, after: string) => ({ before, after });

export const inputs = {
  identical: compare('<h1>Home</h1>' + button, '<h1>Home</h1>' + button),
  visual: compare('<style>body { background: red }</style>' + button, '<style>body { background: blue }</style>' + button),
  reorder: compare('<p>Alpha</p><p>Beta</p>', '<section><p>Beta</p></section><p>Alpha</p>'),
  duplicates: compare(options(true) + options(false), options(false) + options(true)),
  'duplicate-insert': compare(options(true) + options(false), options(false) + options(true) + options(false)),
  'crossed-hints': compare('<nav aria-label="Main"><button>Help</button></nav><main><a href="/help">Help</a></main>',
    '<nav aria-label="Main"><a href="/help">Help</a></nav><main><button>Help</button></main>'),
  'duplicate-role': compare('<nav aria-label="Main"><button>Help</button></nav><main><button>Help</button></main>',
    '<main><button>Help</button></main><nav aria-label="Main"><a href="/help">Help</a></nav>'),
  'moved-text': compare('<h2>Help</h2><div><p>Help</p></div><p>Home</p>',
    '<p>Home</p><div><section><p>Help</p></section></div><p>Help</p>'),
  'moved-duplicate-text': compare('<main><p>Help</p><p>Help</p></main>',
    '<main><section><h2>Help</h2><h2>Help</h2></section></main>'),
  'no-id-replace': compare('<button>Proceed</button>', '<a href="/next">Next</a>'),
  'button-to-text': compare('<main><button id="act">Add to cart</button></main>',
    '<main><div id="act" onclick="0"><span>Add to cart</span></div></main>'),
  labelledby: compare('<span id="l" hidden>Continue</span><button id="act" aria-labelledby="l"></button>',
    '<span id="l" hidden>Continue</span><button id="act"></button>'),
  title: compare('<button id="act" title="Continue"></button>', '<button id="act"></button>'),
  description: compare('<button id="act" title="Opens a new section">Continue</button>', button),
  describedby: compare('<button id="act" aria-describedby="hint">Continue</button><span id="hint" hidden>Extra help</span>',
    button + '<span id="hint" hidden>Extra help</span>'),
  pressed: compare('<button id="act" aria-pressed="true">Mute</button>', '<button id="act" aria-pressed="false">Mute</button>'),
  selected: compare('<div role="tablist"><button role="tab" aria-selected="true">One</button></div>',
    '<div role="tablist"><button role="tab" aria-selected="false">One</button></div>'),
  readonly: compare('<input id="act" aria-label="Email" readonly>', '<input id="act" aria-label="Email">'),
  expanded: compare(options(true), options(false)),
  'aria-hidden': compare(button, nested('section aria-hidden="true"')),
  inert: compare(button, nested('section inert')),
  display: compare(button, nested('section style="display:none"')),
  modal: compare(button + modal, button + modal + '<script>document.querySelector("dialog").showModal()</script>'),
  'modal-click': compare('<div onclick="void 0">Background</div>' + modal, '<div onclick="void 0">Background</div>' + modal
    + '<script>document.querySelector("dialog").showModal()</script>'),
  'modal-inert': compare('<button id="act">Continue</button>', '<div inert><dialog><button id="act" tabindex="-1">Continue</button><button autofocus>Close</button></dialog></div>'
    + '<script>document.querySelector("dialog").showModal()</script>'),
  'non-focus-frame': compare('<iframe tabindex="-1" title="Preview" srcdoc="<p>Alpha</p>"></iframe>',
    '<iframe tabindex="-1" title="Preview" srcdoc="<p>Beta</p>"></iframe>'),
  'static-frame': compare('<iframe title="Preview" srcdoc="<p>Alpha</p>"></iframe>',
    '<iframe title="Preview" srcdoc="<p>Beta</p>"></iframe>'),
  'focus-frame': compare('<iframe title="Preview" srcdoc="<button>Alpha</button>"></iframe>',
    '<iframe title="Preview" srcdoc="<button>Beta</button>"></iframe>'),
  'open-shadow': compare(shadow('open', 'Alpha'), shadow('open', 'Beta')),
  'closed-shadow': compare(shadow('closed', 'Alpha'), shadow('closed', 'Beta')),
  live: compare('<p aria-live="polite">Ready</p>', '<p aria-live="assertive">Ready</p>'),
  table: compare(table('Units'), table('Cases')),
  list: compare('<ul><li>One</li><li>Two</li></ul>', '<ul><li>One</li></ul>'),
  'tab-order': compare(button + '<button id="other">Back</button>', button + '<button id="other" tabindex="1">Back</button>'),
  unreachable: compare(button, '<button id="act" tabindex="-1">Continue</button>'),
  'duplicate-focus': compare('<button name="primary">Save</button><button name="secondary" tabindex="-1">Save</button>',
    '<button name="secondary" tabindex="-1">Save</button><button name="primary">Save</button>'),
  'indistinguishable-focus': compare('<button>Save</button><button tabindex="-1">Save</button>',
    '<button tabindex="-1">Save</button><button>Save</button>'),
  delayed: compare('<p>Ready</p>', '<p>Ready</p><script>setTimeout(() => document.querySelector("p").textContent = "Updated", 150)</script>'),
  unstable: compare('<p>Ready</p>', '<p>Ready</p>'),
  'same-url': compare('', ''),
  'masked-unstable': compare('<p>Variant 1</p>', ''),
  comment: compare('<p>News | &lt;em&gt;text&lt;/em&gt; @group #42 [label](relative) &amp;lt;</p>', '<p>News</p>'),
  'long-page': compare(Array.from({ length: 1200 }, (_, i) => `<p>Entry ${i}</p>`).join(''),
    Array.from({ length: 1200 }, (_, i) => `<p>Entry ${i}</p>`).join('') + '<p>Last entry</p>'),
  'long-tabs': compare('<button>Button</button>'.repeat(205), '<button>Button</button>'.repeat(205)),
  'plain-tab-limit': compare('<button>Button</button>'.repeat(205), '<button>Button</button>'.repeat(205)),
  'http-404': compare(button, button),
  'http-500': compare(button, button),
  'wrong-type': compare('<p>Ready</p>', '<p>Ready</p>'),
  'failed-script': compare('<p>Ready</p>', '<p>Ready</p><script src="/missing.js"></script>'),
  'script-crash': compare('<p>Ready</p>', '<p>Ready</p><script>throw new Error("Fixture error")</script>'),
  'folder-missing': compare(button, button),
  'extensionless-file': compare(button, button),
  usage: compare(button, button),
  'normal-audio': compare(button, '<button id="act">Stop</button>'),
};

type Case = keyof typeof inputs;
export async function runCase(id: Case) {
  const { before, after } = inputs[id];
  let requests = 0;
  const server = createServer((request, response) => {
    const left = request.url === '/before/';
    let status = 200;
    let contentType = 'text/html; charset=utf-8';
    let body = left ? before : after;
    if (request.url === '/missing.js' || (!left && id === 'http-404')) status = 404;
    if (!left && id === 'http-500') status = 500;
    if (id === 'wrong-type') {
      contentType = 'application/json';
      body = '{"message":"temporarily unavailable"}';
    }
    if ((['unstable', 'masked-unstable'].includes(id) && !left) || id === 'same-url') body = `<p>Variant ${++requests % 2}</p>`;
    response.writeHead(status, { 'content-type': contentType }).end(body);
  });
  const directory = await mkdtemp(join(tmpdir(), 'hear-audit-'));
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Fixture server did not start.');
    const origin = `http://127.0.0.1:${address.port}`;
    const output = join(directory, 'report');
    let args = ['compare', '--before-url', `${origin}/before/`, '--after-url',
      id === 'same-url' ? `${origin}/before/` : `${origin}/after/`];
    if (id === 'usage') args.push('--page', 'invalid path');
    if (id === 'folder-missing' || id === 'extensionless-file') {
      const folder = join(directory, 'site');
      await mkdir(folder);
      await writeFile(join(folder, 'index.html'), button);
      await writeFile(join(folder, 'help.html'), '<h1>Actual help</h1>');
      args = ['compare', '--before-folder', folder, '--after-folder', folder,
        '--page', id === 'folder-missing' ? '/misspelled' : '/help'];
    }
    if (id === 'normal-audio') args.push('--audio');
    if (id !== 'plain-tab-limit') args.push('--json');
    args.push('--output', output);
    let code = 0;
    let stdout = '';
    let stderr = '';
    try {
      ({ stdout, stderr } = await exec(process.execPath, ['src/cli.ts', ...args], {
        maxBuffer: 32_000_000, timeout: 40_000,
      }));
    } catch (error) {
      const failure = error as { code: number; stdout: string; stderr: string };
      if (typeof failure.code !== 'number') throw error;
      ({ code, stdout, stderr } = failure);
    }
    const report = stdout && id !== 'plain-tab-limit' ? (JSON.parse(stdout) as { pages: PageReport[] }).pages[0] : undefined;
    const comment = await readFile(join(output, 'comment.md'), 'utf8').catch(() => '');
    const speech = await readFile(join(output, 'after.txt'), 'utf8').catch(() => '');
    const files = await readdir(output).catch((): string[] => []);
    return { code, stdout, stderr, report, comment, speech, files };
  } finally {
    await Promise.all([new Promise<void>(resolve => server.close(() => resolve())), rm(directory, { recursive: true, force: true })]);
  }
}

function summarizeEntry(entry: Announcement) {
  return [entry.name || entry.hint || '', entry.role, entry.states, entry.context];
}

async function printCase(id: Case) {
  const { code, stdout, stderr, report, comment, files } = await runCase(id);
  console.log(JSON.stringify({ id, code, stderr: stderr.trim(), ...(id === 'plain-tab-limit' && { stdout: stdout.trim() }), ...(report && {
    changes: report.changes.slice(0, 18).map(change => [change.kind, change.sequence,
      change.before && summarizeEntry(change.before), change.after && summarizeEntry(change.after)]),
    count: report.changes.length,
    sides: [report.before, report.after].map(transcript => ({
      reading: transcript.reading.length,
      sample: transcript.reading.slice(0, 6).map(entry => entry.phrase),
      last: transcript.reading.at(-1)?.phrase,
      tab: transcript.tab.status,
      stops: transcript.tab.entries.length,
      focus: transcript.tab.entries.slice(0, 6).map(entry => entry.phrase),
      skipped: transcript.tab.unreachable.map(entry => entry.name || entry.hint),
      warnings: transcript.warnings,
    })),
    warnings: report.warnings,
    comment: comment.split('\n').filter(line => /comparison|incomplete|uncertain|shortened|more changes|&#64;|excluded|roots limit|not monitored|after capture|differed|failed to load|raised an error|structural location|matches are possible|indistinguishable/iu.test(line)).slice(0, 12),
    bytes: Buffer.byteLength(comment),
    files,
  }) }));
}

if (import.meta.main) {
  for (const id of process.argv.slice(2) as Case[]) {
    if (!Object.hasOwn(inputs, id)) throw new Error(`Unknown case: ${id}`);
    await printCase(id);
  }
}
