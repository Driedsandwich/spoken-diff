import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser } from 'playwright';
import { captureSource, launchBrowser, transcript } from '../src/browser/index.ts';
import { diff } from '../src/core/index.ts';
import { comparePages } from '../src/report.ts';

let browser: Browser;
beforeAll(async () => { browser = await launchBrowser(); });
afterAll(async () => { await browser?.close(); });

const capture = (html: string, maxTabs?: number) =>
  captureSource(browser, { html }, maxTabs === undefined ? {} : { maxTabs });

describe('real Chromium accessibility and keyboard capture', () => {
  it('reports the shop regressions through the same path used by the Action', async () => {
    const [report] = await comparePages({ folder: 'sample/before' }, { folder: 'sample/after' }, ['/']);
    expect(report).toBeDefined();
    expect(report?.before.tab.entries.map(entry => entry.name)).toEqual(['Collection', 'Quantity', 'Add to cart', 'Save for later']);
    expect(report?.after.tab.entries.map(entry => entry.name)).toEqual(['Collection', '']);
    expect(report?.after.tab.unreachable.map(entry => entry.hint)).toEqual(['Add to cart', 'Save for later']);
    expect(report?.after.reading).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'image', name: '', phrase: expect.stringContaining('no description') }),
    ]));
    expect(report?.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'name lost', before: expect.objectContaining({ role: 'image' }) }),
      expect.objectContaining({ kind: 'name lost', before: expect.objectContaining({ name: 'Quantity' }) }),
      expect.objectContaining({ kind: 'role changed', before: expect.objectContaining({ role: 'button' }) }),
      expect.objectContaining({ kind: 'heading level changed', after: expect.objectContaining({ level: 4 }) }),
      expect.objectContaining({ kind: 'now unreachable by keyboard', before: expect.objectContaining({ name: 'Add to cart' }) }),
    ]));
  });

  it('reports no changes for the visual-only control pair', async () => {
    const [report] = await comparePages({ folder: 'sample/visual-before' }, { folder: 'sample/visual-after' }, ['/']);
    expect(report?.before.reading.length).toBeGreaterThan(5);
    expect(report?.before.tab.status).toBe('complete');
    expect(report?.after.tab.status).toBe('complete');
    expect(report?.changes).toEqual([]);
  });

  it.each([
    ['direct text', 'onclick="0"', 'Add to cart', ['text, Add to cart']],
    ['nested spans', 'onclick="0"', '<span><span>Add to cart</span></span>', ['text, Add to cart']],
    ['described image', 'onclick="0"', '<img alt="Mug" aria-description="Ridged">', ['image, Mug, description Ridged']],
    ['empty click target', 'onclick="0"', '', ['generic element']],
    ['named generic', 'onclick="0" aria-label="Cart"', 'Visible label', ['generic element, Cart', 'text, Visible label']],
    ['focusable generic', 'onclick="0" tabindex="0"', 'Add to cart', ['generic element', 'text, Add to cart']],
  ] as const)('reads a generic wrapper with %s', async (_label, attributes, contents, phrases) => {
    const report = await capture(`<div id="target" ${attributes}>${contents}</div>`);
    expect(report.reading.map(entry => entry.phrase)).toEqual(phrases);
    const targets = attributes.includes('tabindex') ? report.tab.entries : report.tab.unreachable;
    expect(targets.map(entry => entry.identity.id)).toEqual(['target']);
  });

  it('uses accessible name computation, states, and AX reading context', async () => {
    const report = await capture(`
      <main aria-label="Stock">
        <h1 id="title">Inventory</h1>
        <button aria-labelledby="title" aria-expanded="false"></button>
        <div role="checkbox" tabindex="0" aria-label="Gift" aria-checked="mixed"
             aria-required="true" aria-invalid="spelling"></div>
        <button disabled>Disabled choice</button>
        <a href="#" aria-current="step">Step</a>
        <ul><li>One</li><li>Two</li></ul>
        <table><caption>Sizes</caption><tr><th>Volume</th></tr><tr><td>250 ml</td></tr></table>
        <section aria-hidden="true"><h2>Hidden</h2></section>
        <article role="presentation"><p>Exposed child</p></article>
      </main>
    `);
    expect(report.reading).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'button', name: 'Inventory', states: { expanded: false } }),
      expect.objectContaining({ role: 'checkbox', name: 'Gift',
        states: expect.objectContaining({ checked: 'mixed', required: true, invalid: 'spelling' }) }),
      expect.objectContaining({ role: 'button', name: 'Disabled choice', states: { disabled: true } }),
      expect.objectContaining({ role: 'link', name: 'Step', states: { current: 'step' } }),
      expect.objectContaining({ role: 'listitem', context: expect.objectContaining({ list: { position: 2, size: 2 } }) }),
      expect.objectContaining({ role: 'cell', context: expect.objectContaining({
        table: expect.objectContaining({ name: 'Sizes', row: 2, column: 1, columnHeader: 'Volume' }),
      }) }),
      expect.objectContaining({ role: 'StaticText', name: 'Exposed child' }),
    ]));
    expect(report.reading.some(entry => entry.name === 'Hidden' || entry.role === 'article')).toBe(false);
    expect(report.tab.unreachable).toEqual([]);
  });

  it('observes actual positive tabindex ordering, with no false trap on normal wrap', async () => {
    const report = await capture('<button>Natural</button><button tabindex="2">Second</button><button tabindex="1">First</button>');
    expect(report.tab.entries.map(entry => entry.name)).toEqual(['First', 'Second', 'Natural']);
    expect(report.tab.status).toBe('complete');
    expect(report.tab.cycle).toEqual([]);
  });

  it('finds a click listener on a div and preserves its identifying text', async () => {
    const report = await capture(`
      <button>Reachable</button><div id="target">Mouse only</div>
      <script>document.querySelector('#target').addEventListener('click', () => {});</script>
    `);
    expect(report.tab.entries.map(entry => entry.name)).toEqual(['Reachable']);
    expect(report.tab.unreachable).toMatchObject([{ identity: { id: 'target' }, hint: 'Mouse only' }]);
  });

  it('does not flag radio group peers, inert controls, or hidden controls as unreachable', async () => {
    const report = await capture(`
      <input type="radio" name="size" checked aria-label="Small">
      <input type="radio" name="size" aria-label="Large">
      <button inert>Inert</button><button hidden>Hidden</button>
    `);
    expect(report.tab.entries.map(entry => entry.name)).toEqual(['Small']);
    expect(report.tab.unreachable).toEqual([]);
  });

  it('records and diffs a repeated focus trap caused by a Tab handler', async () => {
    const before = await capture('<button id="stop">First</button><a href="#">Later</a>');
    const after = await capture(`
      <button id="stop" onkeydown="if (event.key === 'Tab') event.preventDefault()">First</button>
      <a href="#">Later</a>
    `);
    expect(after.tab.status).toBe('trap');
    expect(after.tab.cycle.map(entry => entry.name)).toEqual(['First']);
    expect(diff(before, after).map(change => change.kind)).toEqual(expect.arrayContaining([
      'focus trap', 'now unreachable by keyboard',
    ]));
    expect(diff(after, after)).toEqual([]);
  });

  it('does not claim a trap on a page with no interactive elements', async () => {
    const result = await transcript('<h1>Read only</h1><p>Nothing to focus.</p>');
    expect(result.tab).toMatchObject({ status: 'complete', entries: [], cycle: [], unreachable: [] });
  });

  it('marks a low Tab cap as incomplete without reporting unvisited targets', async () => {
    const report = await capture('<button>One</button><button>Two</button>', 1);
    expect(report.tab).toMatchObject({ status: 'limit', presses: 1, unreachable: [] });
    expect(report.tab.entries.map(entry => entry.name)).toEqual(['One']);
  });

  it('accepts a caller-owned Chromium page', async () => {
    const page = await browser.newPage();
    try {
      await page.setContent('<button aria-label="Existing page"></button>');
      expect((await transcript(page)).tab.entries.map(entry => entry.name)).toEqual(['Existing page']);
      expect(page.isClosed()).toBe(false);
    } finally {
      await page.close();
    }
  });
});
