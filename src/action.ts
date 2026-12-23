import { appendFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { comparePages, writeReport } from './report.ts';
import { baseURL, pageURL } from './sources.ts';
import type { Site } from './sources.ts';
import { updateSticky } from './sticky.ts';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing.`);
  return value;
}

function inputSite(side: 'BEFORE' | 'AFTER'): Site {
  const folder = process.env[`HEAR_${side}_FOLDER`];
  const url = process.env[`HEAR_${side}_URL`];
  if (Boolean(folder) === Boolean(url)) throw new Error(`Supply exactly one ${side.toLowerCase()} folder or URL.`);
  return folder ? { folder } : { url: baseURL(url!) };
}

async function capture(): Promise<void> {
  const pages = [...new Set(required('HEAR_PAGES').split(/\r?\n/u).map(line => line.trim()).filter(Boolean))];
  if (!pages.length) throw new Error('Supply at least one page path.');
  for (const page of pages) pageURL(new URL('http://127.0.0.1/'), page);
  const reports = await comparePages(inputSite('BEFORE'), inputSite('AFTER'), pages);
  const directory = await mkdtemp(join(process.env.RUNNER_TEMP ?? tmpdir(), 'spoken-diff-'));
  const audio = await writeReport(directory, reports, true);
  const failed = reports.some(report => report.status === 'failed');
  await appendFile(required('GITHUB_OUTPUT'), `directory=${directory}\nname=${basename(directory)}\naudio=${audio}\nfailed=${failed}\n`);
}

function artifactLink(): string | undefined {
  const value = process.env.HEAR_ARTIFACT_URL;
  if (!value) return undefined;
  const url = new URL(value);
  const server = new URL(required('GITHUB_SERVER_URL'));
  const prefix = `/${required('GITHUB_REPOSITORY')}/actions/runs/`;
  if (url.origin !== server.origin || url.username || url.password || url.search || url.hash
    || !url.pathname.startsWith(prefix) || !/^\d+\/artifacts\/\d+$/u.test(url.pathname.slice(prefix.length))) {
    throw new Error('The artifact URL is outside the expected workflow run.');
  }
  return url.href;
}

async function publish(): Promise<void> {
  const markdown = await readFile(join(required('HEAR_REPORT_DIRECTORY'), 'comment.md'), 'utf8');
  const audio = process.env.HEAR_AUDIO_STATUS;
  const artifact = artifactLink();
  const download = artifact
    ? `\n[Download JSON, speech scripts${audio === 'ready' ? ', and before and after audio clips' : ''}](<${artifact}>).\n`
    : '\nThe report artifact could not be uploaded.\n';
  const audioNote = audio === 'failed' ? '\nLocal speech synthesis failed.\n'
    : audio === 'unavailable' ? '\nAudio skipped because a local speech provider was unavailable.\n' : '';
  const body = markdown + download + audioNote;
  const summary = required('GITHUB_STEP_SUMMARY');
  await appendFile(summary, body);

  const event = JSON.parse(await readFile(required('GITHUB_EVENT_PATH'), 'utf8')) as { pull_request?: { number?: number } };
  const pull = event.pull_request?.number;
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request' || !pull) {
    await appendFile(summary, '\nSticky comment skipped outside a pull request run.\n');
    return;
  }
  const result = await updateSticky({
    apiURL: required('GITHUB_API_URL'), repository: required('GITHUB_REPOSITORY'),
    pull, token: process.env.HEAR_TOKEN ?? '', body,
    builtinToken: process.env.HEAR_BUILTIN_TOKEN === 'true',
  });
  if (result === 'unavailable') await appendFile(summary, '\nSticky comment unavailable with this workflow token.\n');
}

try {
  if (process.argv[2] === 'capture') await capture();
  else if (process.argv[2] === 'publish') {
    await publish();
    if (process.env.HEAR_PAGE_FAILURES === 'true') process.exitCode = 3;
  }
  else throw new Error('Select capture or publish.');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
