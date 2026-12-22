import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const exec = promisify(execFile);

it('publishes the job summary and artifact link when a pull request token cannot comment', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hear-test-'));
  const methods: string[] = [];
  const server = createServer(async (request, response) => {
    methods.push(request.method ?? '');
    if (request.method === 'GET') {
      response.writeHead(200, { 'content-type': 'application/json' })
        .end(request.url === '/user' ? '{"login":"review-bot"}' : '[]');
    } else {
      for await (const _ of request) { /* Drain the attempted comment. */ }
      response.writeHead(403).end();
    }
  });
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not start.');
    const origin = `http://127.0.0.1:${address.port}`;
    const artifact = `${origin}/example/shop/actions/runs/1/artifacts/2`;
    const event = join(directory, 'event.json');
    const summary = join(directory, 'summary.md');
    await Promise.all([
      writeFile(event, JSON.stringify({ pull_request: { number: 25 } })),
      writeFile(join(directory, 'comment.md'), '**Screen-reader comparison** · no changes detected.\n'),
    ]);

    const action = fileURLToPath(new URL('../src/action.ts', import.meta.url));
    await exec(process.execPath, [action, 'publish'], {
      env: { ...process.env, HEAR_TOKEN: 'test-token', HEAR_ARTIFACT_URL: artifact, HEAR_AUDIO_STATUS: 'ready',
        HEAR_REPORT_DIRECTORY: directory, GITHUB_STEP_SUMMARY: summary, GITHUB_EVENT_PATH: event,
        GITHUB_EVENT_NAME: 'pull_request', GITHUB_API_URL: origin,
        GITHUB_REPOSITORY: 'example/shop', GITHUB_SERVER_URL: origin },
    });
    expect(methods).toEqual(['GET', 'GET', 'POST']);
    const markdown = await readFile(summary, 'utf8');
    expect(markdown).toContain('no changes detected');
    expect(markdown).toContain('before and after audio clips');
    expect(markdown).toContain('Sticky comment unavailable with this workflow token.');
  } finally {
    await Promise.all([
      new Promise<void>(resolve => server.close(() => resolve())),
      rm(directory, { recursive: true, force: true }),
    ]);
  }
});
