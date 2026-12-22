import { cleanText } from './transcript.ts';
import type { Announcement, Change, PageReport, Transcript } from './types.ts';

/** Encode Markdown punctuation and break potential at-mentions and issue references. */
export function escapeMarkdown(value: string): string {
  return cleanText(value).replace(/[@#]/gu, '$&\u200b').replace(/[!-/:-@[-`{-~]/gu,
    character => `&#${character.codePointAt(0)};`);
}

const lossKinds = new Set<Change['kind']>(['name lost', 'role changed', 'item vanished',
  'now unreachable by keyboard', 'focus trap']);
const severityRank = { high: 0, medium: 1, info: 2 };

function tabNote(tab: Transcript['tab']): string {
  if (tab.status === 'limit') return 'Tab trace is incomplete.';
  if (tab.status === 'trap') return 'Tab repeats the recorded focus cycle.';
  return '';
}

function readingLines(entries: Announcement[], empty: string): string[] {
  return entries.length ? entries.map(entry => `- ${escapeMarkdown(entry.phrase)}`) : [empty];
}

function clickTarget(entry: Announcement): string {
  return entry.hint ? `${entry.phrase} (visible text: ${entry.hint})` : entry.phrase;
}

function transcriptLines(transcript: Transcript): string[] {
  const note = tabNote(transcript.tab);
  return [
    '**Reading order**', '', ...readingLines(transcript.reading, 'No reading entries.'), '',
    '**Tab order**', '', ...readingLines(transcript.tab.entries, 'No focus stops.'), '',
    ...(note ? [note, ''] : []),
    ...(transcript.tab.cycle.length ? ['**Focus cycle**', '', ...readingLines(transcript.tab.cycle, ''), ''] : []),
    ...(transcript.tab.unreachable.length ?
      ['**Click targets skipped by Tab**', '', ...transcript.tab.unreachable.map(entry => `- ${escapeMarkdown(clickTarget(entry))}`), ''] : []),
  ];
}

/** Produce a compact, bounded GitHub-compatible comment. Full data stays in JSON. */
export function renderMarkdown(reports: readonly PageReport[]): string {
  const rows = reports.flatMap(report => report.changes.map(change => ({ page: report.page, change })));
  rows.sort((a, b) => {
    const rank = (change: Change) => lossKinds.has(change.kind) && change.severity !== 'info' ? 0 : 1;
    return rank(a.change) - rank(b.change) || severityRank[a.change.severity] - severityRank[b.change.severity];
  });
  const high = rows.filter(row => row.change.severity === 'high').length;
  const pageCount = `${reports.length} ${reports.length === 1 ? 'page' : 'pages'}`;
  const summary = rows.length ? `${rows.length} ${rows.length === 1 ? 'change' : 'changes'} (${high} high severity)`
    : 'no changes detected';
  const partial = reports.filter(report => report.before.tab.status === 'limit' || report.after.tab.status === 'limit').length;
  const lines = [`**Screen-reader comparison** · ${summary} across ${pageCount}.`, ''];
  if (partial) lines.push(`Tab capture was incomplete on ${partial} of ${pageCount}.`, '');
  const encoder = new TextEncoder();
  const bytes = (line: string) => encoder.encode(line).length + 1;
  const shortened = (value: string, max: number) => {
    const points = Array.from(value);
    return points.length > max ? points.slice(0, max - 1).join('') + '…' : value;
  };
  if (rows.length) {
    lines.push('| Severity | Change | Page | What changes |', '| --- | --- | --- | --- |');
    let budget = 16_000;
    let shown = 0;
    for (const { page, change } of rows) {
      const line = `| ${change.severity} | ${change.kind} | ${escapeMarkdown(shortened(page, 120))} | ${escapeMarkdown(shortened(change.sentence, 600))} |`;
      budget -= bytes(line);
      if (budget < 0) break;
      lines.push(line);
      shown++;
    }
    lines.push('');
    if (shown < rows.length) lines.push(`${rows.length - shown} more changes in the JSON report.`, '');
  }
  let budget = 40_000;
  for (const report of reports) {
    const title = escapeMarkdown(shortened(report.page, 120));
    const overhead = 2 * bytes(title) + 300;
    if (budget < overhead) {
      lines.push('Additional page transcripts are available in the JSON report.', '');
      break;
    }
    budget -= overhead;
    for (const side of ['before', 'after'] as const) {
      lines.push('<details>', `<summary>${side === 'before' ? 'Before' : 'After'} · ${title}</summary>`, '');
      for (const line of transcriptLines(report[side])) {
        const cost = bytes(line);
        if (cost > budget) {
          lines.push('Transcript shortened. See the JSON report for all entries.', '');
          break;
        }
        budget -= cost;
        lines.push(line);
      }
      lines.push('</details>', '');
    }
  }
  return lines.join('\n');
}

/** Versioned machine-readable comparison including complete transcripts. */
export function renderJSON(reports: readonly PageReport[]): string {
  return JSON.stringify({ schemaVersion: 1, pages: reports }, null, 2) + '\n';
}

/** Plain text for a local speech engine, including both reading and keyboard order. */
export function renderAudioScript(transcript: Transcript): string {
  const phrases = (entries: Announcement[]) => entries.map(entry => `${cleanText(entry.phrase)}.`);
  const note = tabNote(transcript.tab);
  return [
    'Reading order.', ...(transcript.reading.length ? phrases(transcript.reading) : ['No reading entries.']),
    '', 'Tab order.', ...(transcript.tab.entries.length ? phrases(transcript.tab.entries) : ['No focus stops.']),
    ...(note ? [note] : []),
    ...(transcript.tab.unreachable.length ?
      ['', 'Click targets skipped by Tab.', ...transcript.tab.unreachable.map(entry => `${cleanText(clickTarget(entry))}.`)] : []),
    '',
  ].join('\n');
}
