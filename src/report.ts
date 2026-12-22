import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { captureSource, launchBrowser } from './browser/index.ts';
import type { CaptureOptions } from './browser/index.ts';
import { diff, renderAudioScript, renderJSON, renderMarkdown } from './core/index.ts';
import { cleanText } from './core/transcript.ts';
import type { PageReport } from './core/index.ts';
import { findSpeechProvider } from './audio.ts';
import { openSite, pageURL } from './sources.ts';
import type { Site } from './sources.ts';

export async function comparePages(
  before: Site, after: Site, pages: string[],
  captureOptions?: (page: string, side: 'before' | 'after') => CaptureOptions,
): Promise<PageReport[]> {
  const left = await openSite(before);
  try {
    const right = await openSite(after);
    try {
      const browser = await launchBrowser();
      try {
        const reports: PageReport[] = [];
        for (const page of pages) {
          const first = await captureSource(browser, { url: pageURL(left.url, page) }, captureOptions?.(page, 'before'));
          const second = await captureSource(browser, { url: pageURL(right.url, page) }, captureOptions?.(page, 'after'));
          reports.push({ page, before: first, after: second, changes: diff(first, second) });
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
  const scripts = sides.map(side => reports.map(report =>
    `Page ${cleanText(report.page)}.\n${renderAudioScript(report[side])}`
  ).join('\n'));
  await Promise.all([
    writeFile(join(directory, 'report.json'), renderJSON(reports)),
    writeFile(join(directory, 'comment.md'), renderMarkdown(reports)),
    ...sides.map((side, i) => writeFile(join(directory, `${side}.txt`), scripts[i]!)),
  ]);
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
