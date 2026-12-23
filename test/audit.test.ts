import { expect, it } from 'vitest';
import { loadReport } from '../src/app/prepare.ts';
import type { WorkerMessage } from '../src/app/types.ts';
import { runCase } from './audit-cases.ts';

it.each(['duplicates', 'duplicate-insert'] as const)('matches distinguishable duplicate states in %s', async id => {
  const { report, comment } = await runCase(id);
  expect(report?.changes.some(change => change.kind === 'state changed')).toBe(false);
  expect(report?.changes.map(change => change.kind)).toContain(id === 'duplicates' ? 'order moved' : 'item new');
  if (id === 'duplicate-insert') {
    expect(report).toMatchObject({ warnings: ['repeated-announcement-count'] });
    expect(comment).toContain('The position of an inserted or removed copy');
  }
}, 45_000);

it('keeps a duplicate role change in its original landmark after reordering', async () => {
  const { report } = await runCase('duplicate-role');
  const role = report?.changes.find(change => change.kind === 'role changed');
  expect(role?.before?.context.landmark?.role).toBe('navigation');
  expect(role?.after?.context.landmark?.role).toBe('navigation');
  expect(report?.changes.some(change => change.kind === 'context changed')).toBe(false);
}, 45_000);

it('preserves repeated text that moves and becomes headings', async () => {
  const { report } = await runCase('moved-duplicate-text');
  expect(report?.changes.map(change => change.kind)).toEqual(['role changed', 'role changed']);
}, 45_000);

it('labels an ambiguous unkeyed replacement in user-visible output', async () => {
  const { report, comment } = await runCase('no-id-replace');
  expect(report).toMatchObject({ warnings: ['ambiguous-replacement'] });
  expect(comment).toContain('A removed entry and a new entry share a structural location');
}, 45_000);

it('carries a button-to-text change from the CLI capture into the comment and speech', async () => {
  const { code, report, comment, speech } = await runCase('button-to-text');
  expect(code).toBe(0);
  expect(report?.changes.map(change => change.kind)).toEqual(['role changed', 'now unreachable by keyboard']);
  expect(report?.changes[0]).toMatchObject({ before: { role: 'button', name: 'Add to cart' },
    after: { role: 'StaticText', name: 'Add to cart' }, sentence: '“Add to cart” is now announced as text instead of button.' });
  expect(comment).toContain('“Add to cart” is now announced as text instead of button&#46;');
  expect(speech).toContain('\ntext, Add to cart.\n');
  expect(speech).not.toMatch(/generic element|in main landmark/u);
}, 45_000);

it.each(['description', 'describedby'] as const)('reports a Chromium description loss in %s across outputs', async id => {
  const { report, comment } = await runCase(id);
  const change = report?.changes.find(entry => entry.kind === 'description lost');
  expect(change?.before?.phrase).toContain('description');
  expect(comment).toContain('description lost');
  const messages: WorkerMessage[] = [];
  await loadReport({ kind: 'example', id: 'shop' }, message => messages.push(message),
    () => JSON.stringify({ schemaVersion: 1, pages: [report] }));
  expect(messages.at(-1)).toMatchObject({ kind: 'success', result: { pages: [{
    announcements: { reading: [{ lost: [expect.stringContaining('Description: ')] }] },
  }] } });
}, 45_000);

it.each([['pressed', 'pressed'], ['selected', 'selected'], ['readonly', 'readOnly']] as const)(
  'announces and compares the %s state', async (id, state) => {
    const { report } = await runCase(id);
    expect(report?.changes).toContainEqual(expect.objectContaining({
      kind: 'state changed', before: expect.objectContaining({ states: expect.objectContaining({ [state]: true }) }),
    }));
  }, 45_000,
);

it('excludes click handlers outside an active native modal from skipped targets', async () => {
  const { report } = await runCase('modal-click');
  expect(report?.after.tab.unreachable).toEqual([]);
  expect(report?.after.tab.entries.map(entry => entry.name)).toEqual(['Close']);
}, 45_000);

it('does not swap the reached and skipped controls when duplicate names reorder', async () => {
  const { report } = await runCase('duplicate-focus');
  expect(report?.changes).toEqual([]);
}, 45_000);

it.each([
  ['static-frame', 'frames', 'Frame contents were excluded'],
  ['focus-frame', 'frames', 'Frame contents were excluded'],
  ['closed-shadow', 'closed-shadow', 'Closed shadow roots limit keyboard capture'],
  ['live', 'live-regions', 'Live announcements were not monitored'],
  ['delayed', 'reading-changed', 'Reading content changed during the capture wait'],
  ['unstable', 'replay-changed', 'Fresh captures of this source differed'],
  ['failed-script', 'resource-failed', 'Some page resources failed to load'],
  ['script-crash', 'script-error', 'Page scripts raised an error'],
] as const)('surfaces uncertainty for %s in JSON, comment and speech', async (id, warning, note) => {
  const { report, comment, speech } = await runCase(id);
  expect(report?.after).toMatchObject({ warnings: expect.arrayContaining([warning]) });
  expect(comment).toContain(note);
  expect(speech).toContain(note);
  if (id === 'closed-shadow') expect(report?.after.tab.status).toBe('limit');
}, 45_000);

it('withholds findings when two captures of the same URL disagree', async () => {
  const { report, comment } = await runCase('same-url');
  expect(report?.changes).toEqual([]);
  expect(report).toMatchObject({ warnings: ['same-source-varies'] });
  expect(comment).toContain('Comparison withheld');
}, 45_000);

it('warns about a truncated Tab probe in the plain CLI summary', async () => {
  const { code, stdout } = await runCase('plain-tab-limit');
  expect(code).toBe(0);
  expect(stdout).toContain('Tab trace is incomplete');
}, 45_000);

it.each(['folder-missing', 'wrong-type'] as const)('records a failed page without comparing it in %s', async id => {
  const { code, stdout, report, comment } = await runCase(id);
  expect(code).toBe(3);
  expect(JSON.parse(stdout)).toMatchObject({ schemaVersion: 1 });
  const reason = id === 'folder-missing' ? 'HTTP 404' : 'response was not an HTML';
  expect(report).toMatchObject({ status: 'failed', changes: [], issues: [
    { side: 'before', reason: expect.stringContaining(reason) },
    { side: 'after', reason: expect.stringContaining(reason) },
  ] });
  expect(comment).toContain('comparison unavailable');
}, 45_000);

it('resolves a real extensionless HTML file before any fallback', async () => {
  const { report } = await runCase('extensionless-file');
  expect(report?.after.reading.map(entry => entry.name)).toEqual(['Actual help']);
  expect(report?.changes).toEqual([]);
}, 45_000);

it('warns when duplicate labels give conflicting role and landmark matches', async () => {
  const { report, comment } = await runCase('crossed-hints');
  expect(report).toMatchObject({ warnings: ['competing-matches'] });
  expect(comment).toContain('Different matches are possible');
}, 45_000);

it('checks reachability inside a modal that escapes an inert ancestor', async () => {
  const { report } = await runCase('modal-inert');
  expect(report?.after.tab.unreachable.map(entry => entry.name)).toEqual(['Continue']);
  expect(report?.changes.map(entry => entry.kind)).toContain('now unreachable by keyboard');
}, 45_000);

it('warns about frames even when the keyboard probe never enters them', async () => {
  const { report, comment } = await runCase('non-focus-frame');
  expect(report?.after.tab.status).toBe('complete');
  expect(comment).toContain('Frame contents were excluded');
}, 45_000);

it('replays an apparently unchanged comparison to catch a variable source', async () => {
  const { report, comment } = await runCase('masked-unstable');
  expect(report?.changes).toEqual([]);
  expect(report?.after).toMatchObject({ warnings: ['replay-changed'] });
  expect(comment).toContain('Fresh captures of this source differed');
}, 45_000);

it('does not attribute a keyboard loss to one of two indistinguishable controls', async () => {
  const { report, comment } = await runCase('indistinguishable-focus');
  expect(report?.changes).toEqual([]);
  expect(report).toMatchObject({ warnings: ['ambiguous-focus'] });
  expect(comment).toContain('reached and skipped click targets have indistinguishable announcements');
}, 45_000);
