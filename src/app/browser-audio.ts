import type { StartAudio } from './controller.ts';

export const startBrowserAudio: StartAudio = (source, events) => {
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
