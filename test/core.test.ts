import { describe, expect, it } from 'vitest';
import { buildTranscript, diff, escapeMarkdown, renderAudioScript, renderJSON, renderMarkdown } from '../src/core/index.ts';
import type { PageReport, SnapshotNode, Transcript } from '../src/core/index.ts';
import { pageAudioScriptLines } from '../src/core/render.ts';

function button(id: string, extra: Partial<SnapshotNode> = {}): SnapshotNode {
  return { key: id, identity: { id }, role: 'button', name: id, ...extra };
}

function snapshot(nodes: SnapshotNode[], tab: string[] = []): Transcript {
  return buildTranscript({ nodes, tab: { order: tab, status: 'complete', cycle: [], presses: tab.length + 1 } });
}

function permutations(values: string[]): string[][] {
  if (!values.length) return [[]];
  return values.flatMap((value, i) =>
    permutations(values.filter((_, position) => position !== i)).map(rest => [value, ...rest]));
}

function minimumMovesBySubsets(before: string[], after: string[]): number {
  let minimum = before.length;
  for (let mask = 0; mask < 2 ** before.length; mask++) {
    const removed = new Set(before.filter((_, i) => (mask & (1 << i)) !== 0));
    const left = before.filter(value => !removed.has(value));
    const right = after.filter(value => !removed.has(value));
    if (left.join(',') === right.join(',')) minimum = Math.min(minimum, removed.size);
  }
  return minimum;
}

describe('transcript and diff', () => {
  it('keeps changed landmarks in the speech comparison and details keep the full phrases', () => {
    const entry = button('Buy', { parent: 'section', description: 'Adds one mug' });
    const landmark = { key: 'section', identity: {}, role: 'main', name: 'Shop' };
    const before = snapshot([landmark, entry], ['Buy']);
    const after = snapshot([{ ...landmark, name: 'Checkout' }, entry], ['Buy']);
    const report = { page: '/', before, after, changes: diff(before, after) };
    const buyLines = (page: PageReport, side: 'before' | 'after') => pageAudioScriptLines(page, side)
      .filter(line => line.announcementKey === 'Buy').map(line => line.text);
    expect(buyLines(report, 'before')).toEqual(Array(2).fill('button, Buy, in Shop main landmark, description Adds one mug.'));
    expect(buyLines(report, 'after')).toEqual(Array(2).fill('button, Buy, in Checkout main landmark, description Adds one mug.'));
    expect(buyLines({ ...report, after: before }, 'after')).toEqual(Array(2).fill('button, Buy, description Adds one mug.'));
    expect(renderAudioScript(before)).toContain('button, Buy, in Shop main landmark, description Adds one mug.');
  });

  it('does not report a semantic change for different transient browser keys', () => {
    const before = snapshot([button('Checkout')], ['Checkout']);
    const after = snapshot([button('Checkout', { key: 'new-key' })], ['new-key']);
    expect(diff(before, after)).toEqual([]);
  });

  it('compares names, roles, heading levels, states, and new or removed items', () => {
    const title = { key: 'title', identity: { id: 'title' }, role: 'heading', name: 'Mugs', level: 2 };
    const before = snapshot([
      title, button('buy', { identity: { id: 'buy', path: '/buy' } }), button('save', { name: '', states: { expanded: false } }),
      button('rename', { name: 'Details' }), button('gone'),
    ]);
    const after = snapshot([
      { ...title, level: 4 }, button('buy', {
        identity: { id: 'buy', path: '/buy' }, role: 'generic', name: '', clickable: true,
      }),
      button('save', { name: 'Save', states: { expanded: true } }),
      button('rename', { name: 'Specifications' }), button('new', { role: 'link' }),
    ]);
    expect(diff(before, after).map(change => change.kind)).toEqual([
      'heading level changed', 'name lost', 'role changed', 'name gained', 'state changed',
      'name changed', 'item vanished', 'item new',
    ]);
  });

  it('keeps the relative order when an entry is added ahead of all existing entries', () => {
    const before = snapshot([button('a'), button('b')]);
    const after = snapshot([button('c'), button('a'), button('b')]);
    expect(diff(before, after).map(change => change.kind)).toEqual(['item new']);
  });

  it('agrees with brute force over every subsequence of all 120 five-item permutations', () => {
    const order = ['a', 'b', 'c', 'd', 'e'];
    const before = snapshot(order.map(id => button(id)));
    for (const permutation of permutations(order)) {
      const after = snapshot(permutation.map(id => button(id)));
      const changes = diff(before, after);
      expect(changes.every(change => change.kind === 'order moved')).toBe(true);
      expect(changes.length).toBe(minimumMovesBySubsets(order, permutation));
    }
  });

  it('reports Tab-only changes without inventing a reading-order move', () => {
    const nodes = [button('a'), button('b'), button('c')];
    const before = snapshot(nodes, ['a', 'b', 'c']);
    const after = snapshot(nodes, ['c', 'a', 'b']);
    expect(diff(before, after)).toMatchObject([{ kind: 'order moved', sequence: 'tab', after: { key: 'c' } }]);
  });

  it('avoids declaring newly unreachable targets after an incomplete trace', () => {
    const nodes = [button('a', { clickable: true }), button('b', { clickable: true })];
    const before = snapshot(nodes, ['a', 'b']);
    const after = buildTranscript({ nodes, tab: { status: 'limit', order: ['a'], cycle: [], presses: 1 } });
    expect(after.tab.unreachable).toEqual([]);
    expect(diff(before, after)).toEqual([]);
  });

  it('describes landmark, list, and table context and omits hidden nodes', () => {
    const report = snapshot([
      { key: 'main', identity: {}, role: 'main', name: 'Inventory' },
      { key: 'list', parent: 'main', identity: {}, role: 'list', name: '' },
      { key: 'item', parent: 'list', identity: {}, role: 'listitem', name: '' },
      { key: 'table', parent: 'main', identity: {}, role: 'table', name: 'Prices' },
      { key: 'header-row', parent: 'table', identity: {}, role: 'row', name: '' },
      { key: 'header', parent: 'header-row', identity: {}, role: 'columnheader', name: 'Price' },
      { key: 'row', parent: 'table', identity: {}, role: 'row', name: '' },
      { key: 'cell', parent: 'row', identity: {}, role: 'cell', name: '$18' },
      button('hidden', { hidden: true }), button('child', { parent: 'hidden' }),
    ]);
    expect(report.reading.find(entry => entry.key === 'item')?.context).toEqual({
      landmark: { role: 'main', name: 'Inventory' }, list: { position: 1, size: 1 },
    });
    expect(report.reading.find(entry => entry.key === 'cell')?.context.table).toEqual({
      name: 'Prices', row: 2, column: 1, columnHeader: 'Price',
    });
    expect(report.reading.map(entry => entry.name)).not.toContain('child');
  });
});

describe('renders', () => {
  const unsafe = 'News | <img src=a> </details>\n@team [click](bad) #123 `code` &lt;script&gt;';
  const before = snapshot([button('buy', { name: unsafe })], ['buy']);
  const after = snapshot([]);
  const reports: PageReport[] = [{ page: unsafe, before, after, changes: diff(before, after) }];

  it('neutralizes page-controlled Markdown, HTML, mentions, entities, and table delimiters', () => {
    const markdown = renderMarkdown(reports);
    expect(markdown).not.toContain('@team');
    expect(markdown).not.toContain('<img');
    expect(markdown).not.toContain('[click](bad)');
    expect(markdown).not.toContain('&lt;script');
    expect(markdown.match(/<\/details>/gu)).toHaveLength(2);
    expect(markdown.split('\n').find(line => line.startsWith('| high'))?.match(/\|/gu)).toHaveLength(5);
    expect(escapeMarkdown('@team #123')).toEqual('&#64;\u200bteam &#35;\u200b123');
  });

  it('renders complete machine data and an independent plain speech script', () => {
    expect(JSON.parse(renderJSON(reports))).toEqual({ schemaVersion: 1, pages: reports });
    expect(renderAudioScript(before)).toContain('Reading order.\nbutton, News | <img src=a>');
    expect(renderAudioScript(before)).toContain('Tab order.');
  });

  it('keeps oversized comments within the output budget and balances details blocks', () => {
    const oversized = Array.from({ length: 80 }, (_, index) => button(String(index), { name: '@*[]'.repeat(1000) }));
    const old = snapshot(oversized);
    const markdown = renderMarkdown([{ page: '/', before: old, after, changes: diff(old, after) }]);
    expect(new TextEncoder().encode(markdown).length).toBeLessThan(60_000);
    expect(markdown.match(/<details>/gu)).toHaveLength(markdown.match(/<\/details>/gu)?.length ?? 0);
    expect(markdown).toContain('more changes in the JSON report');
  });
});
