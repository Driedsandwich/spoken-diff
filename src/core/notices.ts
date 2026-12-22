import type { CaptureWarning, ComparisonWarning, PageReport, Transcript } from './types.ts';

export const captureWarnings: Record<CaptureWarning, string> = {
  frames: 'Frame contents were excluded from reading capture.',
  'closed-shadow': 'Closed shadow roots limit keyboard capture. Reading includes any entries Chromium exposes.',
  'live-regions': 'Live announcements were not monitored. The transcript includes initial reading content.',
  'reading-changed': 'Reading content changed during the capture wait. The transcript reflects the later snapshot.',
  'replay-changed': 'Fresh captures of this source differed. Observed differences may vary between runs.',
  'resource-failed': 'Some page resources failed to load. The rendered content may be incomplete.',
  'script-error': 'Page scripts raised an error. The rendered content may be incomplete.',
  'settle-limit': 'The page did not become quiet before the capture wait limit. The rendered content may be incomplete.',
  'composite-keyboard': 'Arrow keys were not tested. A composite widget’s Tab stop counts as keyboard access to its members.',
};

export const comparisonWarnings: Record<ComparisonWarning, string> = {
  'same-source-varies': 'Comparison withheld because two captures of the same source differed.',
  'ambiguous-replacement': 'A removed entry and a new entry share a structural location. They may represent a single changed element.',
  'competing-matches': 'Different matches are possible for repeated labels when roles and reading contexts disagree.',
  'ambiguous-focus': 'Some reached and skipped click targets have indistinguishable announcements. Individual keyboard losses could not be confirmed.',
  'repeated-announcement-count': 'The position of an inserted or removed copy of a repeated announcement is uncertain. Reported moves can depend on which copy was matched.',
};

export function transcriptNotices(transcript: Transcript): string[] {
  return [
    ...(transcript.tab.status === 'limit' ? ['Tab trace is incomplete.'] : []),
    ...(transcript.tab.status === 'trap' ? ['Tab repeats the recorded focus cycle.'] : []),
    ...new Set((transcript.warnings ?? []).map(warning => {
      if (warning !== 'resource-failed' || !transcript.resourceFailures) return captureWarnings[warning];
      const { count, addresses } = transcript.resourceFailures;
      const addressList = addresses.length ? ` Addresses: ${addresses.join(', ')}.` : '';
      return `Some page resources failed to load (${count} blocked or failed ${count === 1 ? 'request' : 'requests'}).${addressList}`
        + ' The rendered content may be incomplete. A blocked cross-origin script can hide a change.';
    })),
  ];
}

export function comparisonNotices(report: PageReport): string[] {
  return [
    ...(report.status === 'failed' ? ['Comparison unavailable for this page.'] : []),
    ...new Set((report.warnings ?? []).map(warning => comparisonWarnings[warning])),
    ...(report.issues?.map(issue => issue.reason) ?? []),
    ...(report.durationMs === undefined ? [] : [`Page capture took ${report.durationMs} ms.`]),
  ];
}

export function pageSideAvailable(report: PageReport, side: 'before' | 'after'): boolean {
  return !report.issues?.some(issue => issue.side === side);
}

export function readingUncertain(transcript: Transcript): boolean {
  return transcript.warnings?.some(warning => warning === 'reading-changed' || warning === 'replay-changed'
    || warning === 'resource-failed' || warning === 'script-error' || warning === 'settle-limit') ?? false;
}

export function hasCaptureLimit(report: PageReport): boolean {
  return Boolean(report.status === 'failed' || report.before.warnings?.length || report.after.warnings?.length || report.warnings?.length
    || report.before.tab.status === 'limit' || report.after.tab.status === 'limit');
}
