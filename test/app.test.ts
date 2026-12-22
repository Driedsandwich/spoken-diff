import { describe, expect, it } from 'vitest';
import { createController } from '../src/app/index.ts';
import type { AudioEvents, ReportWorker, StartAudio } from '../src/app/index.ts';
import { loadReport, maxReportBytes } from '../src/app/prepare.ts';
import { problemMessages } from '../src/app/types.ts';
import type { AppState, Cue, ReportView, WorkerMessage } from '../src/app/types.ts';
import { buildTranscript, diff, renderJSON, renderMarkdown } from '../src/core/index.ts';
import type { PageReport, SnapshotNode } from '../src/core/types.ts';

class FakeWorker implements ReportWorker {
  onmessage: ReportWorker['onmessage'] = null;
  onmessageerror: ReportWorker['onmessageerror'] = null;
  onerror: ReportWorker['onerror'] = null;
  terminated = false;
  posted: unknown;

  postMessage(message: unknown) {
    this.posted = message;
  }

  terminate() {
    this.terminated = true;
  }

  send(message: WorkerMessage) {
    this.onmessage?.call(this as unknown as Worker, new MessageEvent('message', { data: message }));
  }
}

const noAudio: StartAudio = () => () => {};
const empty = buildTranscript({ nodes: [], tab: { order: [], status: 'complete', cycle: [], presses: 0 } });
const reportJSON = renderJSON([{ page: '/', before: empty, after: empty, changes: [] }]);

async function processFile(file: Blob): Promise<WorkerMessage[]> {
  const messages: WorkerMessage[] = [];
  await loadReport({ kind: 'file', file }, message => messages.push(message), () => '');
  return messages;
}

async function resultFor(text: string): Promise<ReportView> {
  const message = (await processFile(new Blob([text]))).at(-1);
  if (message?.kind !== 'success') throw new Error('Fixture did not produce a report.');
  return message.result;
}

function controller(startAudio: StartAudio = noAudio) {
  const workers: FakeWorker[] = [];
  const app = createController(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  }, startAudio);
  return { app, workers };
}

describe('report controller', () => {
  it('publishes serialisable state and progress and supports unsubscribing', async () => {
    const { app, workers } = controller();
    const observed: AppState[] = [];
    const unsubscribe = app.subscribe(state => observed.push(state));
    const file = new File([reportJSON], 'report.json');
    app.dispatch({ type: 'open-file', file });
    expect(workers[0]!.posted).toEqual({ kind: 'file', file });
    workers[0]!.send({ kind: 'progress', progress: 'checking' });
    for (const state of observed) expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    expect(observed.map(state => state.kind)).toEqual(['empty', 'working', 'working']);
    expect(observed.at(-1)).toMatchObject({ progress: 'checking' });
    unsubscribe();
    workers[0]!.send({ kind: 'success', result: await resultFor(reportJSON) });
    expect(app.getState()).toMatchObject({ kind: 'no-finding' });
    expect(workers[0]!.terminated).toBe(true);
    expect(observed).toHaveLength(3);
  });

  it('cancels the active worker and ignores subsequent messages after cancellation', async () => {
    const { app, workers } = controller();
    app.dispatch({ type: 'open-example', id: 'shop' });
    app.dispatch({ type: 'cancel' });
    expect(workers[0]!.terminated).toBe(true);
    workers[0]!.send({ kind: 'success', result: await resultFor(reportJSON) });
    workers[0]!.send({ kind: 'error', code: 'worker' });
    expect(app.getState()).toEqual({ kind: 'empty' });
  });

  it('only shows the newest request even if the previous worker sends a late result', async () => {
    const { app, workers } = controller();
    const result = await resultFor(reportJSON);
    app.dispatch({ type: 'open-example', id: 'shop' });
    app.dispatch({ type: 'open-file', file: new File([reportJSON], 'new.json') });
    expect(workers[0]!.terminated).toBe(true);
    workers[0]!.send({ kind: 'progress', progress: 'preparing' });
    workers[0]!.send({ kind: 'success', result });
    expect(app.getState()).toMatchObject({ kind: 'working', label: 'new.json', progress: 'opening' });
    workers[1]!.send({ kind: 'success', result });
    workers[0]!.send({ kind: 'error', code: 'read' });
    expect(app.getState()).toMatchObject({ kind: 'no-finding', label: 'new.json' });
  });

  it.each([
    { kind: 'unsupported', code: 'size' },
    { kind: 'unsupported', code: 'kind' },
    { kind: 'unsupported', code: 'version' },
    { kind: 'error', code: 'json' },
    { kind: 'error', code: 'structure' },
    { kind: 'error', code: 'read' },
    { kind: 'error', code: 'worker' },
    { kind: 'error', code: 'example' },
  ] as const)('shows the next action for $code', problem => {
    const { app, workers } = controller();
    app.dispatch({ type: 'open-example', id: 'shop' });
    workers[0]!.send(problem);
    expect(app.getState()).toEqual({ ...problem, message: problemMessages[problem.code] });
    expect(workers[0]!.terminated).toBe(true);
  });

  it('rejects multiple files and invalidates the previous request', () => {
    const { app, workers } = controller();
    app.dispatch({ type: 'open-example', id: 'shop' });
    app.dispatch({ type: 'reject-multiple' });
    expect(workers[0]!.terminated).toBe(true);
    expect(app.getState()).toEqual({ kind: 'unsupported', code: 'multiple', message: problemMessages.multiple });
  });

  it('reports a worker startup failure', () => {
    const app = createController(() => { throw new Error('startup'); }, noAudio);
    app.dispatch({ type: 'open-example', id: 'shop' });
    expect(app.getState()).toEqual({ kind: 'error', code: 'worker', message: problemMessages.worker });
  });

  it('reports a running worker failure', () => {
    const { app, workers } = controller();
    app.dispatch({ type: 'open-example', id: 'shop' });
    const worker = workers[0]!;
    worker.onerror?.call(worker as unknown as AbstractWorker, new Event('error') as ErrorEvent);
    expect(worker.terminated).toBe(true);
    expect(app.getState()).toEqual({ kind: 'error', code: 'worker', message: problemMessages.worker });
  });

  it('shows playback cues from the media clock and ignores late playback errors after stopping', async () => {
    let audio: AudioEvents | undefined;
    let stops = 0;
    const { app, workers } = controller((_source, events) => {
      audio = events;
      return () => { stops++; };
    });
    const cue = { start: 1, end: 2, text: 'Reading order.' };
    const result = await resultFor(JSON.stringify({
      schemaVersion: 1,
      pages: [{ page: '/', before: empty, after: empty, changes: [],
        media: { before: { audio: { mp3: 'YQ==', transcript: cue.text, cues: [cue] } } } }],
    }));
    app.dispatch({ type: 'open-example', id: 'shop' });
    workers[0]!.send({ kind: 'success', result });
    app.dispatch({ type: 'play', side: 'before' });
    audio!.playing();
    audio!.time(1.5);
    expect(app.getState()).toMatchObject({ playback: { kind: 'playing', timed: true, cue } });
    audio!.time(2);
    expect(app.getState()).toMatchObject({ playback: { kind: 'playing', timed: true } });
    expect(app.getState()).not.toMatchObject({ playback: { cue } });
    app.dispatch({ type: 'stop' });
    audio!.error();
    expect(stops).toBe(1);
    expect(app.getState()).toMatchObject({ playback: { kind: 'stopped' } });
  });

  it('plays only the matching announcement ranges in order and cancels the sequence on Stop', async () => {
    const calls: { events: AudioEvents; segment: Cue | undefined }[] = [];
    const { app, workers } = controller((_source, events, segment) => {
      calls.push({ events, segment });
      return () => {};
    });
    const before = { key: '7', phrase: 'button, Save' };
    const after = { key: '8', phrase: 'text, Save' };
    const cue = (line: typeof before, start: number) => ({
      announcementKey: line.key, text: `${line.phrase}.`, start, end: start + 1,
    });
    const wrong = cue({ ...after, phrase: 'hidden, Save' }, 2);
    const result = await resultFor(JSON.stringify({ schemaVersion: 1, pages: [{
      page: '/', before: empty, after: empty, changes: [], media: {
        before: { audio: { mp3: 'YQ==', transcript: before.phrase, cues: [cue(before, 10)] } },
        after: { audio: { mp3: 'YQ==', transcript: after.phrase, cues: [wrong, cue(after, 20)] } },
      },
    }] }));
    app.dispatch({ type: 'open-example', id: 'shop' });
    workers[0]!.send({ kind: 'success', result });
    const play = { type: 'play-change', lines: { before, after } } as const;
    app.dispatch(play);
    expect(calls.map(call => call.segment)).toEqual([cue(before, 10)]);
    calls[0]!.events.playing();
    expect(app.getState()).toMatchObject({ playback: { kind: 'playing', side: 'before', scope: 'change' } });
    calls[0]!.events.ended();
    expect(calls.map(call => call.segment)).toEqual([cue(before, 10), cue(after, 20)]);
    calls[1]!.events.playing();
    expect(app.getState()).toMatchObject({ playback: { kind: 'playing', side: 'after', cue: cue(after, 20) } });
    calls[1]!.events.ended();
    expect(app.getState()).toMatchObject({ playback: { kind: 'stopped' } });

    app.dispatch(play);
    app.dispatch({ type: 'stop' });
    calls[2]!.events.ended();
    expect(calls).toHaveLength(3);
    app.dispatch({ type: 'play-change', lines: { before, after: { ...after, phrase: 'No timed cue' } } });
    expect(calls).toHaveLength(3);
    app.dispatch({ type: 'play-change', lines: { before: null, after } });
    expect(calls[3]?.segment).toEqual(cue(after, 20));
  });

  it('provides recovery text for rejected or failed audio files', async () => {
    let audio: AudioEvents | undefined;
    const { app, workers } = controller((_source, events) => {
      audio = events;
      return () => {};
    });
    app.dispatch({ type: 'open-example', id: 'shop' });
    workers[0]!.send({ kind: 'success', result: await resultFor(reportJSON) });
    app.dispatch({ type: 'attach-audio', side: 'before', file: new File([], 'before.txt') });
    expect(app.getState()).toMatchObject({ playback: { kind: 'error', message: problemMessages.audioFile } });
    app.dispatch({ type: 'attach-audio', side: 'before', file: new File([], 'before.wav') });
    app.dispatch({ type: 'play', side: 'before' });
    audio!.playing();
    expect(app.getState()).toMatchObject({ playback: { kind: 'playing', timed: false } });
    audio!.error();
    expect(app.getState()).toMatchObject({ playback: { kind: 'error', message: problemMessages.playback } });
  });
});

describe('report preparation', () => {
  it('only exposes a screenshot match when the report supplies it with matching captures', async () => {
    const screenshot = { png: 'iVBORw0KGgo=' };
    const media = { before: { screenshot }, after: { screenshot } };
    const report = { page: '/', before: empty, after: empty, changes: [], media };
    const load = (page: unknown) => resultFor(JSON.stringify({ schemaVersion: 1, pages: [page] }));
    expect((await load(report)).pages[0]?.screenshotsMatch).toBe(false);
    expect((await load({ ...report, screenshotsMatch: true })).pages[0]?.screenshotsMatch).toBe(true);
    expect((await load({ ...report, media: { before: media.before }, screenshotsMatch: true })).pages[0]?.screenshotsMatch).toBe(false);
  });

  it.each([
    ['{', 'json'],
    ['[]', 'kind'],
    ['{"schemaVersion":2,"pages":[]}', 'version'],
    ['{"schemaVersion":1,"pages":[{"page":"/"}]}', 'structure'],
    [JSON.stringify({ schemaVersion: 1, transcript: empty }), 'kind'],
  ])('classifies invalid input %s', async (text, code) => {
    expect((await processFile(new Blob([text]))).at(-1)).toMatchObject({ code });
  });

  it('rejects oversized input before reading', async () => {
    const file = new class extends Blob {
      override get size() { return maxReportBytes + 1; }
      override text(): Promise<string> { throw new Error('Must not read it'); }
    }();
    expect(await processFile(file)).toEqual([{ kind: 'unsupported', code: 'size' }]);
  });

  it('handles local read failures', async () => {
    const file = new class extends Blob {
      override text() { return Promise.reject(new Error('Unreadable')); }
    }();
    expect((await processFile(file)).at(-1)).toEqual({ kind: 'error', code: 'read' });
  });

  it('shares grouping with the Action comment and exposes individual parts and announcement losses', async () => {
    const rectangle = { x: 10, y: 12, width: 65, height: 25 };
    const button: SnapshotNode = {
      key: '1', identity: { id: 'buy' }, role: 'button', name: 'Buy', states: { disabled: false },
      clickable: true, rectangle,
    };
    const before = buildTranscript({ nodes: [button], tab: { order: ['1'], status: 'complete', cycle: [], presses: 2 } });
    const after = buildTranscript({
      nodes: [{ ...button, key: '2', role: 'generic', states: {} }],
      tab: { order: [], status: 'complete', cycle: [], presses: 2 },
    });
    const changes = diff(before, after);
    const report: PageReport = { page: '/', before, after, changes };
    const result = await resultFor(renderJSON([report]));
    const page = result.pages[0]!;
    expect(result).toMatchObject({ findingCount: 1, highCount: 1, rawCount: 3 });
    expect(page.findings).toEqual([{ severity: 'high', parts: changes }]);
    expect(page.report.changes).toEqual(changes);
    expect(page.announcements.reading[0]).toMatchObject({
      before: { phrase: 'button, Buy', rectangle },
      after: { phrase: 'generic element, Buy', rectangle },
      lost: ['Previous role: button'],
    });
    const markdown = renderMarkdown([report]);
    expect(markdown).toContain('1 change (1 high severity)');
    expect(markdown.split('\n').filter(line => line.startsWith('| high'))).toHaveLength(1);
    for (const change of changes) expect(markdown).toContain(change.kind);
  });
});
