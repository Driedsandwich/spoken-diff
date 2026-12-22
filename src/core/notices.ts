import type { CaptureWarning, ComparisonWarning, PageReport, Transcript } from './types.ts';

export const captureWarnings: Record<CaptureWarning, string> = {
  frames: 'Frame contents were excluded from reading capture.',
  'closed-shadow': 'Closed shadow roots limit keyboard capture. Reading includes any entries Chromium exposes.',
  'live-regions': 'Live announcements were not monitored. The transcript includes initial reading content.',
  'reading-changed': 'Reading content changed after capture. The transcript reflects the initial snapshot.',
  'replay-changed': 'Fresh captures of this source differed. Observed differences may vary between runs.',
  'resource-failed': 'Some page resources failed to load. The rendered content may be incomplete.',
  'script-error': 'Page scripts raised an error. The rendered content may be incomplete.',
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
    ...new Set((transcript.warnings ?? []).map(warning => captureWarnings[warning])),
  ];
}

export function comparisonNotices(report: PageReport): string[] {
  return [...new Set((report.warnings ?? []).map(warning => comparisonWarnings[warning]))];
}

export function readingUncertain(transcript: Transcript): boolean {
  return transcript.warnings?.some(warning => warning === 'reading-changed' || warning === 'replay-changed'
    || warning === 'resource-failed' || warning === 'script-error') ?? false;
}

export function hasCaptureLimit(report: PageReport): boolean {
  return Boolean(report.before.warnings?.length || report.after.warnings?.length || report.warnings?.length
    || report.before.tab.status === 'limit' || report.after.tab.status === 'limit');
}
