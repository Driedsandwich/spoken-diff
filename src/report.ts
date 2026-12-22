import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { captureSource, launchBrowser, PageLoadError } from './browser/index.ts';
import type { CaptureOptions } from './browser/index.ts';
import { analyzeDiff, renderJSON, renderMarkdown } from './core/index.ts';
import { pageAudioScriptLines } from './core/render.ts';
import type { Announcement, Change, ComparisonWarning, PageIssue, PageReport, Transcript } from './core/index.ts';
import { findSpeechProvider } from './audio.ts';
import { openSite, pageURL } from './sources.ts';
import type { Site } from './sources.ts';

function captureSignature(transcript: Transcript): string {
  const audible = (entries: Announcement[]) => entries.map(entry => [entry.phrase, entry.hint, entry.states]);
  return JSON.stringify([
    audible(transcript.reading), transcript.tab.status, audible(transcript.tab.entries),
    audible(transcript.tab.unreachable), audible(transcript.tab.cycle), audible(transcript.tab.widgetMembers ?? []),
    transcript.warnings ?? [], transcript.resourceFailures,
  ]);
}

type CaptureOutcome = { transcript: Transcript } | { issue: PageIssue; missing: boolean };
const emptyTranscript = (): Transcript => ({
  reading: [], tab: { entries: [], unreachable: [], status: 'complete', cycle: [], presses: 0 },
});

export async function comparePages(
  before: Site, after: Site, pages: string[],
  captureOptions?: (page: string, side: 'before' | 'after') => CaptureOptions,
): Promise<PageReport[]> {
  const left = await openSite(before);
  try {
    const sameSource = 'folder' in before && 'folder' in after ? resolve(before.folder) === resolve(after.folder)
      : 'url' in before && 'url' in after && before.url.href === after.url.href;
    const right = sameSource ? { url: left.url, close: async () => {} } : await openSite(after);
    try {
      const browser = await launchBrowser();
      try {
        const reports: PageReport[] = [];
        for (const page of pages) {
          const started = performance.now();
          const leftURL = pageURL(left.url, page);
          const rightURL = pageURL(right.url, page);
          const leftOptions = captureOptions?.(page, 'before');
          const rightOptions = captureOptions?.(page, 'after');
          async function captureSide(url: URL, side: PageIssue['side'], options?: CaptureOptions): Promise<CaptureOutcome> {
            try {
              return { transcript: await captureSource(browser, { url }, options) };
            } catch (error) {
              const code = error instanceof PageLoadError ? error.status : undefined;
              const missing = code === 404 || code === 410;
              const reason = missing ? `${page} does not exist in ${side} (HTTP ${code}).`
                : `${page} failed in ${side}. ${error instanceof Error ? error.message : 'Capture failed.'}`;
              return { issue: { side, reason }, missing };
            }
          }
          const beforeCapture = captureSide(leftURL, 'before', leftOptions);
          const [firstResult, secondResult] = await Promise.all([
            beforeCapture,
            sameSource ? beforeCapture.then(() => captureSide(rightURL, 'after', rightOptions))
              : captureSide(rightURL, 'after', rightOptions),
          ]);
          if ('issue' in firstResult || 'issue' in secondResult) {
            const issues = [firstResult, secondResult].flatMap(result => 'issue' in result ? [result.issue] : []);
            const added = 'issue' in firstResult && firstResult.missing && 'transcript' in secondResult;
            const removed = 'issue' in secondResult && secondResult.missing && 'transcript' in firstResult;
            const changes: Change[] = added || removed ? [{
              kind: added ? 'page added' : 'page removed', severity: added ? 'info' : 'high', sequence: 'reading',
              sentence: `${page} was ${added ? 'added' : 'removed'}.`,
            }] : [];
            reports.push({
              page, before: 'transcript' in firstResult ? firstResult.transcript : emptyTranscript(),
              after: 'transcript' in secondResult ? secondResult.transcript : emptyTranscript(),
              status: added ? 'added' : removed ? 'removed' : 'failed', issues, changes,
              durationMs: Math.round(performance.now() - started),
            });
            continue;
          }
          const first = firstResult.transcript;
          const second = secondResult.transcript;
          const { changes, warnings } = sameSource ? { changes: [] as Change[], warnings: [] as ComparisonWarning[] }
            : analyzeDiff(first, second);
          if (sameSource && captureSignature(first) !== captureSignature(second)) warnings.push('same-source-varies');
          if (!sameSource) {
            await Promise.all(([
              [leftURL, first, leftOptions], [rightURL, second, rightOptions],
            ] as const).map(async ([url, original, options]) => {
              const replay = await captureSource(browser, { url }, options?.maxTabs === undefined ? undefined
                : { maxTabs: options.maxTabs }).catch(() => undefined);
              if (!replay || captureSignature(original) !== captureSignature(replay)) {
                original.warnings = [...(original.warnings ?? []), 'replay-changed'];
              }
            }));
          }
          reports.push({ page, before: first, after: second, changes, ...(warnings.length && { warnings }),
            durationMs: Math.round(performance.now() - started) });
        }
        return reports;
      } finally {
        await browser.close();
      }
    } finally {
      await right.close();
    }
  } finally {
    await left.close();
  }
}

type AudioStatus = 'ready' | 'unavailable' | 'failed' | 'off';

export async function writeReport(directory: string, reports: PageReport[], audio: boolean): Promise<AudioStatus> {
  await mkdir(directory, { recursive: true });
  const sides = ['before', 'after'] as const;
  const scripts = sides.map(side => reports.flatMap(report => pageAudioScriptLines(report, side))
    .map(line => line.text).join('\n'));
  await Promise.all([
    writeFile(join(directory, 'report.json'), renderJSON(reports)),
    writeFile(join(directory, 'comment.md'), renderMarkdown(reports)),
    ...sides.map((side, i) => writeFile(join(directory, `${side}.txt`), scripts[i]!)),
  ]);
  await Promise.all(sides.flatMap(side => ['wav', 'aiff'].map(async extension => {
    const path = join(directory, `${side}.${extension}`);
    const entry = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    if (entry?.isFile()) await rm(path, { force: true });
  })));
  if (!audio) return 'off';
  const provider = await findSpeechProvider();
  if (!provider) return 'unavailable';
  const staging = await mkdtemp(join(directory, '.audio-'));
  try {
    const names = sides.map(side => `${side}.${provider.extension}`);
    const results = await Promise.allSettled(names.map((name, i) =>
      provider.synthesize(scripts[i]!, join(staging, name))));
    if (results.some(result => result.status === 'rejected')) return 'failed';
    for (const name of names) await rename(join(staging, name), join(directory, name));
    return 'ready';
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
