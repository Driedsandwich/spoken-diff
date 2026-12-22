import type { AudioEvents, StartAudio } from './controller.ts';
import type { AudioClip, Cue } from './types.ts';

let audioContext: AudioContext | undefined;

function playSegment(clip: AudioClip, cue: Cue, events: AudioEvents): () => void {
  const context = audioContext ??= new AudioContext();
  let active = true;
  let node: AudioBufferSourceNode | undefined;
  const bytes = Uint8Array.from(atob(clip.mp3), character => character.charCodeAt(0));
  void Promise.all([context.resume(), context.decodeAudioData(bytes.buffer)]).then(([, buffer]) => {
    if (!active) return;
    if (cue.end > buffer.duration) throw new Error('Announcement timing exceeds the audio track.');
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => {
      source.disconnect();
      node = undefined;
      events.ended();
    };
    source.start(0, cue.start, cue.end - cue.start);
    node = source;
    events.playing();
  }).catch(() => {
    if (active) events.error();
  });
  return () => {
    active = false;
    if (!node) return;
    node.onended = null;
    node.stop();
    node.disconnect();
    node = undefined;
  };
}

export const startBrowserAudio: StartAudio = (source, events, segment) => {
  if (segment && source.kind === 'bundled') return playSegment(source.clip, segment, events);
  const audio = new Audio();
  const localURL = source.kind === 'local' ? URL.createObjectURL(new Blob([source.file], { type: source.mime })) : undefined;
  const url = source.kind === 'bundled' ? `data:audio/mpeg;base64,${source.clip.mp3}` : localURL!;
  audio.addEventListener('playing', events.playing);
  audio.addEventListener('timeupdate', () => events.time(audio.currentTime));
  audio.addEventListener('ended', events.ended);
  audio.addEventListener('error', events.error);
  audio.src = url;
  void audio.play().catch(events.error);

  return () => {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (localURL) URL.revokeObjectURL(localURL);
  };
};
