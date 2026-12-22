import InlineWorker from './report.worker.ts?worker&inline';
import { startBrowserAudio } from './browser-audio.ts';
import { createController } from './controller.ts';

export function createBrowserController() {
  return createController(() => new InlineWorker(), startBrowserAudio);
}
