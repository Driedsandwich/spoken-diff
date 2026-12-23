import { align } from '../core/diff.ts';
import { groupFindings } from '../core/group.ts';
import { comparisonNotices, pageSideAvailable, readingUncertain } from '../core/notices.ts';
import { renderAudioScript } from '../core/render.ts';
import { roleLabel, spokenState, stateKeys } from '../core/transcript.ts';
import type { Announcement } from '../core/types.ts';
import type { AnnouncementComparison, LoadInput, PageView, WorkerMessage } from './types.ts';
import { comparePixels } from './pixels.ts';
import { validate } from './validate.ts';

function compare(
  complete: boolean, positions: AnnouncementComparison['positions'], before?: Announcement, after?: Announcement,
): AnnouncementComparison {
  const pair = { positions, ...(before && { before }), ...(after && { after }) };
  if (!complete) return { ...pair, lost: [] };
  if (!before) return { ...pair, lost: [] };
  if (!after) return { ...pair, lost: ['No corresponding announcement was found in the after sequence.'] };
  const lost: string[] = [];
  if (before.name && !after.name) lost.push(`Accessible name: ${before.name}`);
  if (before.description && !after.description) lost.push(`Description: ${before.description}`);
  if (before.role !== after.role) lost.push(`Previous role: ${roleLabel(before.role)}`);
  if (before.level !== undefined && before.level !== after.level) lost.push(`Previous heading level: ${before.level}`);
  for (const key of stateKeys) {
    const previous = spokenState(before.role, key, before.states[key]);
    if (previous && !spokenState(after.role, key, after.states[key])) lost.push(`State announcement: ${previous}`);
  }
  const { landmark, list, table } = before.context;
  if (landmark && !after.context.landmark) {
    lost.push(`Landmark context: ${[landmark.name, roleLabel(landmark.role)].filter(Boolean).join(' ')}`);
  }
  if (list && !after.context.list) lost.push('List context');
  if (table && !after.context.table) lost.push(`Table context${table.name ? `: ${table.name}` : ''}`);
  return { ...pair, lost };
}

function comparisons(before: Announcement[], after: Announcement[], complete = true): AnnouncementComparison[] {
  const pairs = align(before, after);
  const rightByLeft = new Map(pairs.map(pair => [pair.before, pair.after]));
  const taken = new Set(rightByLeft.values());
  return [
    ...before.map((entry, index) => {
      const right = rightByLeft.get(index);
      return right === undefined ? compare(complete, { before: index + 1 }, entry)
        : compare(complete, { before: index + 1, after: right + 1 }, entry, after[right]);
    }),
    ...after.flatMap((entry, index) => taken.has(index) ? [] : [compare(complete, { after: index + 1 }, undefined, entry)]),
  ];
}

export const maxReportBytes = 16_000_000;

export async function loadReport(
  input: LoadInput, send: (message: WorkerMessage) => void, example: (id: string) => string,
): Promise<void> {
  let text: string;
  if (input.kind === 'file') {
    if (input.file.size > maxReportBytes) return send({ kind: 'unsupported', code: 'size' });
    send({ kind: 'progress', progress: 'reading' });
    try {
      text = await input.file.text();
    } catch {
      return send({ kind: 'error', code: 'read' });
    }
  } else {
    text = example(input.id);
  }
  send({ kind: 'progress', progress: 'checking' });
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return send({ kind: 'error', code: 'json' });
  }
  const validated = validate(value);
  if ('kind' in validated) return send(validated);
  send({ kind: 'progress', progress: 'preparing' });

  const pages: PageView[] = [];
  for (const { media = {}, screenshotsMatch, ...report } of validated.pages) {
    const { before, after, changes } = report;
    const readingReliable = !report.status && !readingUncertain(before) && !readingUncertain(after) && !report.warnings?.length;
    const complete = readingReliable && before.tab.status !== 'limit' && after.tab.status !== 'limit';
    const withComparisonNotes = (text: string) => [...comparisonNotices(report), text].join('\n');
    const speech = (side: 'before' | 'after') => withComparisonNotes(
      pageSideAvailable(report, side) ? renderAudioScript(report[side]) : '');
    const pixels = await comparePixels(media.before?.screenshot?.png, media.after?.screenshot?.png);
    pages.push({
      report,
      screenshotsMatch: screenshotsMatch === true && Boolean(media.before?.screenshot
        && media.before.screenshot.png === media.after?.screenshot?.png),
      ...(pixels && { pixels }),
      findings: groupFindings(changes),
      announcements: {
        reading: comparisons(before.reading, after.reading, readingReliable),
        tab: comparisons(before.tab.entries, after.tab.entries, complete),
        skipped: comparisons(before.tab.unreachable, after.tab.unreachable, complete),
        cycle: comparisons(before.tab.cycle, after.tab.cycle, complete),
      },
      media,
      speech: {
        before: speech('before'),
        after: speech('after'),
      },
    });
  }
  send({
    kind: 'success',
    result: {
      pages,
      findingCount: pages.reduce((sum, entry) => sum + entry.findings.length, 0),
      rawCount: pages.reduce((sum, entry) => sum + entry.report.changes.length, 0),
      highCount: pages.reduce((sum, entry) => sum + entry.findings.filter(item => item.severity === 'high').length, 0),
    },
  });
}
