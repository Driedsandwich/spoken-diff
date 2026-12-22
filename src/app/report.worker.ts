import shop from './generated/shop.json?raw';
import visual from './generated/visual.json?raw';
import { loadReport } from './prepare.ts';
import type { LoadInput, WorkerMessage } from './types.ts';

const bundled: Record<string, string> = { shop, visual };

self.addEventListener('message', (event: MessageEvent<LoadInput>) => {
  const send = (message: WorkerMessage) => {
    if (event.data.kind === 'example' && (message.kind === 'error' || message.kind === 'unsupported')) {
      self.postMessage({ kind: 'error', code: 'example' } satisfies WorkerMessage);
    } else {
      self.postMessage(message);
    }
  };
  void loadReport(event.data, send, id => bundled[id]!).catch(() => {
    send({ kind: 'error', code: 'worker' });
  });
});
