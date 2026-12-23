import { cleanText, comparisonPhrase } from './transcript.ts';
import { align } from './diff.ts';
import { compareFindings, groupFindings } from './group.ts';
import { comparisonNotices, hasCaptureLimit, pageSideAvailable, readingUncertain, transcriptNotices } from './notices.ts';
import type { Announcement, PageReport, Transcript } from './types.ts';

/** Encode Markdown punctuation and break potential at-mentions and issue references. */
export function escapeMarkdown(value: string): string {
  return cleanText(value).replace(/[@#]/gu, '$&\u200b').replace(/[!-/:-@[-`{-~]/gu,
    character => `&#${character.codePointAt(0)};`);
}

function readingLines(entries: Announcement[], empty: string): string[] {
  return entries.length ? entries.map(entry => `- ${escapeMarkdown(entry.phrase)}`) : [empty];
}

function clickTarget(entry: Announcement, phrase = entry.phrase): string {
  return entry.hint && entry.hint !== entry.name ? `${phrase} (visible text: ${entry.hint})` : phrase;
}

function transcriptLines(transcript: Transcript): string[] {
  return [
    '**Reading order**', '', ...readingLines(transcript.reading, 'No reading entries.'), '',
    '**Tab order**', '', ...readingLines(transcript.tab.entries, 'No focus stops.'), '',
    ...(transcript.tab.cycle.length ? ['**Focus cycle**', '', ...readingLines(transcript.tab.cycle, ''), ''] : []),
    ...(transcript.tab.unreachable.length ?
      ['**Click targets skipped by Tab**', '', ...transcript.tab.unreachable.map(entry => `- ${escapeMarkdown(clickTarget(entry))}`), ''] : []),
  ];
}

/** Produce a compact, bounded GitHub-compatible comment. Full data stays in JSON. */
export function renderMarkdown(reports: readonly PageReport[]): string {
  const rows = reports.flatMap(report => groupFindings(report.changes).map(finding => ({ page: report.page, finding })));
  rows.sort((a, b) => compareFindings(a.finding, b.finding));
  const high = rows.filter(row => row.finding.severity === 'high').length;
  const pageCount = `${reports.length} ${reports.length === 1 ? 'page' : 'pages'}`;
  const withheld = reports.filter(report => report.warnings?.includes('same-source-varies')).length;
  const limited = reports.filter(hasCaptureLimit).length;
  const provisional = reports.some(report => report.status === 'failed' || readingUncertain(report.before) || readingUncertain(report.after));
  const summary = rows.length
    ? `${rows.length} ${provisional ? 'observed ' : ''}${rows.length === 1 ? 'change' : 'changes'} (${high} high severity)`
    : withheld === reports.length && withheld ? 'comparison withheld'
      : reports.length && reports.every(report => report.status === 'failed') ? 'comparison unavailable'
        : limited ? 'no changes detected in the captured data' : 'no changes detected';
  const partial = reports.filter(report => report.before.tab.status === 'limit' || report.after.tab.status === 'limit').length;
  const lines = [`**Screen-reader comparison** · ${summary} across ${pageCount}.`, ''];
  if (withheld) lines.push(`Comparison withheld on ${withheld} of ${pageCount} because repeat captures differed.`, '');
  if (limited) lines.push(`Capture or matching limits apply on ${limited} of ${pageCount}. See the page notes and JSON report.`, '');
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
    for (const { page, finding } of rows) {
      const kinds = [...new Set(finding.parts.map(part => part.kind))].join(', ');
      const parts = finding.parts.map(part => escapeMarkdown(shortened(part.sentence, 600))).join('<br>');
      const line = `| ${finding.severity} | ${kinds} | ${escapeMarkdown(shortened(page, 120))} | ${parts} |`;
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
    const pageNotes = comparisonNotices(report).flatMap(note => [`**${title}** · ${escapeMarkdown(note)}`, '']);
    const overhead = 2 * bytes(title) + 300 + pageNotes.reduce((sum, line) => sum + bytes(line), 0);
    if (budget < overhead) {
      lines.push('Additional page transcripts are available in the JSON report.', '');
      break;
    }
    budget -= overhead;
    lines.push(...pageNotes);
    for (const side of ['before', 'after'] as const) {
      if (!pageSideAvailable(report, side)) continue;
      lines.push('<details>', `<summary>${side === 'before' ? 'Before' : 'After'} · ${title}</summary>`, '');
      const notes = transcriptNotices(report[side]).flatMap(note => [escapeMarkdown(note), '']);
      for (const line of [...notes, ...transcriptLines(report[side])]) {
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

/** Script lines carry capture-local keys for timing when synthesized individually. */
export function audioScriptLines(
  transcript: Transcript, other?: Transcript,
): { text: string; announcementKey?: string }[] {
  const phrases = (entries: Announcement[], format: (entry: Announcement) => string) =>
    entries.map(entry => ({ text: `${cleanText(format(entry))}.`, announcementKey: entry.key }));
  function matches(entries: Announcement[], others: Announcement[] = []) {
    return new Map((others.length ? align(entries, others) : []).map(pair => [entries[pair.before]!.key, others[pair.after]!]));
  }
  const reading = matches(transcript.reading, other?.reading);
  const tab = matches(transcript.tab.entries, other?.tab.entries);
  const skipped = matches(transcript.tab.unreachable, other?.tab.unreachable);
  return [
    ...transcriptNotices(transcript).map(text => ({ text })),
    { text: 'Reading order.' }, ...(transcript.reading.length
      ? phrases(transcript.reading, entry => comparisonPhrase(entry, reading.get(entry.key))) : [{ text: 'No reading entries.' }]),
    { text: '' }, { text: 'Tab order.' }, ...(transcript.tab.entries.length
      ? phrases(transcript.tab.entries, entry => comparisonPhrase(entry, tab.get(entry.key) ?? reading.get(entry.key)))
      : [{ text: 'No focus stops.' }]),
    ...(transcript.tab.unreachable.length ?
      [{ text: '' }, { text: 'Click targets skipped by Tab.' }, ...phrases(transcript.tab.unreachable,
        entry => clickTarget(entry, comparisonPhrase(entry, skipped.get(entry.key) ?? reading.get(entry.key))))] : []),
    { text: '' },
  ];
}

export function pageAudioScriptLines(report: PageReport, side: 'before' | 'after'): ReturnType<typeof audioScriptLines> {
  return [
    { text: `Page ${cleanText(report.page)}.` },
    ...comparisonNotices(report).map(text => ({ text })),
    ...(pageSideAvailable(report, side) ? audioScriptLines(report[side], report[side === 'before' ? 'after' : 'before']) : []),
  ];
}

/** Plain text for a local speech engine, including both reading and keyboard order. */
export function renderAudioScript(transcript: Transcript): string {
  return audioScriptLines(transcript).map(line => line.text).join('\n');
}
