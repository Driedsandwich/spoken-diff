import { examples, problemMessages } from './types.ts';
import type { Action, AppState, AudioClip, ChangeLines, Cue, LoadInput, PageView, Side, WorkerIssue, WorkerMessage } from './types.ts';
import { cleanText } from '../core/transcript.ts';

export type ReportWorker = Pick<Worker, 'onmessage' | 'onmessageerror' | 'onerror' | 'postMessage' | 'terminate'>;
export type AudioSource = { kind: 'bundled'; clip: AudioClip } | { kind: 'local'; file: File; mime: string };
export interface AudioEvents {
  playing(): void;
  time(seconds: number): void;
  ended(): void;
  error(): void;
}
export type StartAudio = (source: AudioSource, events: AudioEvents, segment?: Cue) => () => void;

export function changeSegments(page: PageView, lines: ChangeLines) {
  const segments: { side: Side; source: Extract<AudioSource, { kind: 'bundled' }>; cue: Cue }[] = [];
  for (const side of ['before', 'after'] as const) {
    const line = lines[side];
    if (!line) continue;
    const clip = page.media[side]?.audio;
    const phrase = cleanText(line.phrase);
    const cue = clip?.cues?.find(entry => entry.announcementKey === line.key
      && (entry.text === phrase || entry.text === `${phrase}.`));
    // An untimed track can still be played using the full-page controls.
    if (!clip || !cue) return [];
    segments.push({ side, source: { kind: 'bundled', clip }, cue });
  }
  return segments;
}

type Listener = (state: AppState) => void;
type OpenReport = Extract<AppState, { result: unknown }>;
const isOpen = (state: AppState): state is OpenReport => 'result' in state;

function cueAt(cues: readonly Cue[], seconds: number): Cue | undefined {
  let low = 0;
  let high = cues.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (cues[mid]!.start <= seconds) low = mid + 1;
    else high = mid;
  }
  const cue = cues[low - 1];
  return cue && seconds < cue.end ? cue : undefined;
}

const audioTypes = new Map([['mp3', 'audio/mpeg'], ['wav', 'audio/wav'], ['aif', 'audio/aiff'], ['aiff', 'audio/aiff']]);

export function createController(createWorker: () => ReportWorker, startAudio: StartAudio) {
  let state: AppState = { kind: 'empty' };
  let request: { worker?: ReportWorker } | undefined;
  let player: { stop?: () => void } | undefined;
  let localAudio: Partial<Record<Side, Extract<AudioSource, { kind: 'local' }>>> = {};
  const listeners = new Set<Listener>();

  function publish(next: AppState): void {
    state = next;
    for (const listener of listeners) {
      if (state !== next) break;
      listener(next);
    }
  }

  function cancelLoad(): void {
    const previous = request;
    request = undefined;
    previous?.worker?.terminate();
  }

  function stopAudio(): void {
    const previous = player;
    player = undefined;
    previous?.stop?.();
  }

  function issue(problem: WorkerIssue): void {
    publish({ ...problem, message: problemMessages[problem.code] });
  }

  function load(input: LoadInput, label: string): void {
    cancelLoad();
    stopAudio();
    localAudio = {};
    const current: NonNullable<typeof request> = {};
    request = current;
    publish({ kind: 'working', label, progress: 'opening' });
    if (request !== current) return;

    function failed(): void {
      if (request !== current) return;
      cancelLoad();
      issue({ kind: 'error', code: 'worker' });
    }

    try {
      const worker = createWorker();
      current.worker = worker;
      worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
        if (request !== current) return;
        const message = event.data;
        if (message.kind === 'progress') {
          publish({ kind: 'working', label, progress: message.progress });
          return;
        }
        cancelLoad();
        if (message.kind === 'success') {
          publish({
            kind: message.result.findingCount ? 'result' : 'no-finding',
            label, result: message.result, pageIndex: 0, playback: { kind: 'stopped' }, localAudio: {},
          });
        } else issue(message);
      };
      worker.onerror = failed;
      worker.onmessageerror = failed;
      worker.postMessage(input);
    } catch {
      failed();
    }
  }

  function play(reportState: OpenReport, side: Side): void {
    const clip = reportState.result.pages[reportState.pageIndex]?.media[side]?.audio;
    const source = localAudio[side] ?? (clip && { kind: 'bundled' as const, clip });
    if (source) playClip(reportState, side, source);
  }

  function playChange(reportState: OpenReport, lines: ChangeLines): void {
    const segments = changeSegments(reportState.result.pages[reportState.pageIndex]!, lines);
    function next(report: OpenReport): void {
      const segment = segments.shift();
      if (segment) playClip(report, segment.side, segment.source, segment.cue, next);
      else publish({ ...report, playback: { kind: 'stopped' } });
    }
    if (segments.length) next(reportState);
  }

  function playClip(
    reportState: OpenReport, side: Side, source: AudioSource, segment?: Cue, next?: (report: OpenReport) => void,
  ): void {
    const cues = source.kind === 'bundled' ? source.clip.cues : undefined;
    const timed = Boolean(cues?.length);
    const scope = segment ? { scope: 'change' as const } : {};
    stopAudio();
    const current: NonNullable<typeof player> = {};
    player = current;
    publish({ ...reportState, playback: { kind: 'starting', side, timed, ...scope } });
    if (player !== current) return;

    function update(playback: OpenReport['playback']): void {
      if (player === current && isOpen(state)) publish({ ...state, playback });
    }

    function finish(playback: OpenReport['playback']): void {
      if (player !== current || !isOpen(state)) return;
      stopAudio();
      publish({ ...state, playback });
    }

    const failed = () => finish({ kind: 'error', side, message: problemMessages.playback });
    try {
      const stop = startAudio(source, {
        playing: () => update({ kind: 'playing', side, timed, ...scope, ...(segment && { cue: segment }) }),
        time: seconds => {
          if (!isOpen(state) || state.playback.kind !== 'playing' || !cues) return;
          const cue = cueAt(cues, seconds);
          if (cue !== state.playback.cue) update({ kind: 'playing', side, timed, ...(cue && { cue }) });
        },
        ended: () => {
          if (!next) finish({ kind: 'stopped' });
          else if (player === current && isOpen(state)) {
            stopAudio();
            next(state);
          }
        },
        error: failed,
      }, segment);
      if (player === current) current.stop = stop;
      else stop();
    } catch {
      failed();
    }
  }

  function dispatch(action: Action): void {
    switch (action.type) {
      case 'open-file':
        load({ kind: 'file', file: action.file }, action.file.name);
        break;
      case 'open-example':
        load({ kind: 'example', id: action.id }, examples.find(entry => entry.id === action.id)!.label);
        break;
      case 'reject-multiple':
      case 'cancel':
        cancelLoad();
        stopAudio();
        localAudio = {};
        if (action.type === 'cancel') publish({ kind: 'empty' });
        else issue({ kind: 'unsupported', code: 'multiple' });
        break;
      case 'select-page':
        if (isOpen(state) && state.pageIndex !== action.index && Number.isInteger(action.index) && state.result.pages[action.index]) {
          stopAudio();
          publish({ ...state, pageIndex: action.index, playback: { kind: 'stopped' } });
        }
        break;
      case 'attach-audio':
        if (isOpen(state)) {
          stopAudio();
          const mime = audioTypes.get(action.file.name.split('.').at(-1)?.toLowerCase() ?? '');
          if (mime) {
            localAudio[action.side] = { kind: 'local', file: action.file, mime };
            publish({ ...state, playback: { kind: 'stopped' }, localAudio: { ...state.localAudio, [action.side]: action.file.name } });
          } else {
            publish({ ...state, playback: { kind: 'error', side: action.side, message: problemMessages.audioFile } });
          }
        }
        break;
      case 'play':
        if (isOpen(state)) play(state, action.side);
        break;
      case 'play-change':
        if (isOpen(state)) playChange(state, action.lines);
        break;
      case 'stop':
        stopAudio();
        if (isOpen(state)) publish({ ...state, playback: { kind: 'stopped' } });
    }
  }

  return {
    dispatch,
    getState: () => state,
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      listener(state);
      return () => { listeners.delete(listener); };
    },
  };
}
