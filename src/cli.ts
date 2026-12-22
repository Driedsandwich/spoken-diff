import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { captureSource, launchBrowser, transcript } from './browser/index.ts';
import { comparisonNotices, renderJSON, transcriptNotices } from './core/index.ts';
import { hasCaptureLimit } from './core/notices.ts';
import { comparePages, writeReport } from './report.ts';
import { baseURL, httpURL, openSite, pageURL } from './sources.ts';
import type { Site } from './sources.ts';

const usage = `Usage
  npm run --silent hear -- transcript (--html FILE | --url URL | --folder DIR) [--page PATH] [--json]
  npm run --silent hear -- compare (--before-folder DIR | --before-url URL)
    (--after-folder DIR | --after-url URL) [--page PATH ...] [--json] [--output DIR [--audio]]
`;

class UsageError extends Error {}

function site(folder: string | undefined, url: string | undefined): Site {
  if (Boolean(folder) === Boolean(url)) throw new UsageError('Supply exactly one folder or base URL per version.');
  if (folder) return { folder };
  try {
    return { url: baseURL(url!) };
  } catch {
    throw new UsageError('Supply an HTTP(S) base URL without credentials, query, or fragment.');
  }
}

function argumentsFor(argv: string[]) {
  try {
    return parseArgs({
      args: argv, allowPositionals: true, options: {
        json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
        'before-folder': { type: 'string' }, 'before-url': { type: 'string' },
        'after-folder': { type: 'string' }, 'after-url': { type: 'string' },
        page: { type: 'string', multiple: true }, audio: { type: 'boolean' }, output: { type: 'string' },
        html: { type: 'string' }, url: { type: 'string' }, folder: { type: 'string' },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : 'Invalid arguments.');
  }
}

async function main(argv: string[]): Promise<void> {
  const { values, positionals } = argumentsFor(argv);
  if (values.help || !argv.length) {
    process.stdout.write(values.json ? JSON.stringify({ usage }) + '\n' : usage);
    return;
  }
  const [command] = positionals;
  if (positionals.length !== 1 || (command !== 'compare' && command !== 'transcript')) {
    throw new UsageError('Choose compare or transcript.');
  }
  const pages = [...new Set(values.page ?? ['/'])];
  try {
    for (const page of pages) {
      if (!page) throw new Error();
      pageURL(new URL('http://127.0.0.1/'), page);
    }
  } catch {
    throw new UsageError('Supply relative, non-empty page paths.');
  }

  if (command === 'transcript') {
    if (pages.length !== 1 || values['before-folder'] || values['before-url'] || values['after-folder']
      || values['after-url'] || values.output || values.audio) throw new UsageError('Invalid transcript options.');
    const choices = [values.html, values.folder, values.url].filter(Boolean);
    if (choices.length !== 1 || (values.html && values.page)) {
      throw new UsageError('Supply exactly one HTML file, folder, or URL. Use --page with a folder or URL.');
    }
    let result;
    if (values.html) {
      result = await transcript(await readFile(values.html, 'utf8'));
    } else {
      let target: Site;
      try {
        target = values.url && !values.page ? { url: httpURL(values.url) } : site(values.folder, values.url);
      } catch (error) {
        throw new UsageError(error instanceof Error ? error.message : 'Invalid URL.');
      }
      const source = await openSite(target);
      try {
        const browser = await launchBrowser();
        try {
          const url = values.url && !values.page ? source.url : pageURL(source.url, pages[0]!);
          result = await captureSource(browser, { url });
        } finally {
          await browser.close();
        }
      } finally {
        await source.close();
      }
    }
    if (values.json) process.stdout.write(JSON.stringify({ schemaVersion: 1, transcript: result }, null, 2) + '\n');
    else {
      process.stdout.write([`Page capture took ${result.durationMs} ms.`, ...transcriptNotices(result), 'Reading order', ...result.reading.map(item => item.phrase), '',
        `Tab order (${result.tab.status})`, ...result.tab.entries.map(item => item.phrase), '',
        'Click targets skipped by Tab', ...result.tab.unreachable.map(item => item.hint ? `${item.phrase} (${item.hint})` : item.phrase), ''].join('\n'));
    }
    return;
  }

  if (values.html || values.folder || values.url) throw new UsageError('Use before and after sources with compare.');
  if (values.audio && !values.output) throw new UsageError('--audio requires --output.');
  const reports = await comparePages(site(values['before-folder'], values['before-url']),
    site(values['after-folder'], values['after-url']), pages);
  const audio = values.output ? await writeReport(values.output, reports, values.audio ?? false) : 'off';
  if (values.json) process.stdout.write(renderJSON(reports));
  else {
    const reportsWithChanges = reports.filter(report => report.changes.length > 0).length;
    const limited = reports.some(hasCaptureLimit);
    const withheld = reports.filter(report => report.warnings?.includes('same-source-varies')).length;
    const summary = withheld === reports.length ? 'Comparison withheld.'
      : reports.every(report => report.status === 'failed') ? 'Comparison unavailable.'
        : !reportsWithChanges && limited ? 'No changes detected in the captured data. See page notes.'
          : `${reportsWithChanges} of ${reports.length} pages have ${limited ? 'observed ' : ''}changes.`;
    const notes = reports.flatMap(report => [
      ...comparisonNotices(report).map(note => `${report.page} · ${note}`),
      ...report.changes.filter(change => change.kind === 'page added' || change.kind === 'page removed').map(change => change.sentence),
      ...(['before', 'after'] as const).flatMap(side =>
        transcriptNotices(report[side]).map(note => `${report.page} (${side}) · ${note}`)),
    ]);
    process.stdout.write([summary, ...notes, ''].join('\n'));
  }
  if (audio === 'unavailable') process.stderr.write('Audio skipped. No local speech provider was found.\n');
  if (audio === 'failed') throw new Error('Audio synthesis failed. The text report is available.');
  if (reports.some(report => report.status === 'failed')) process.exitCode = 3;
}

const argv = process.argv.slice(2);
try {
  await main(argv);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.exitCode = error instanceof UsageError ? 2 : 1;
  if (argv.includes('--json')) process.stderr.write(JSON.stringify({ error: message, exitCode: process.exitCode }) + '\n');
  else process.stderr.write(message + '\n');
}
