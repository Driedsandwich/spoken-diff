import { createBrowserController } from './browser.ts';
import { examples } from './index.ts';
import { comparisonNotices, hasCaptureLimit, pageSideAvailable, transcriptNotices } from '../core/notices.ts';
import type { AppState, PageView } from './index.ts';
import type { AnnouncementComparison, Progress, ReportView } from './types.ts';

const app = createBrowserController();
const sides = ['before', 'after'] as const;
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = byId('status');
const report = byId('report');
const pageChoice = byId('page-choice');
const pageSelect = byId<HTMLSelectElement>('page');
const pageContent = byId('page-content');
const cancel = byId<HTMLButtonElement>('cancel');
const fileInput = byId<HTMLInputElement>('report-file');
const stop = byId<HTMLButtonElement>('stop');
const playbackStatus = byId('playback');

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function updateText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function disclosure(label: string, contents: Node): HTMLDetailsElement {
  const details = element('details');
  details.append(element('summary', label), contents);
  return details;
}

/** Defer long lists until opened and give the browser a frame between batches. */
function lazyList<T>(label: string, values: readonly T[], render: (value: T) => Node): HTMLDetailsElement {
  const list = element('ol');
  const details = disclosure(label, values.length ? list : element('p', 'None recorded.'));
  let offset = 0;
  let scheduled = false;
  function appendBatch(): void {
    scheduled = false;
    if (!details.open || !details.isConnected) return;
    const batch = document.createDocumentFragment();
    const end = Math.min(offset + 30, values.length);
    while (offset < end) {
      const item = element('li');
      item.append(render(values[offset++]!));
      batch.append(item);
    }
    list.append(batch);
    if (offset < values.length) schedule();
  }
  function schedule(): void {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(appendBatch);
  }
  details.addEventListener('toggle', () => {
    if (details.open && offset < values.length) schedule();
  });
  return details;
}

function announcementDetails(pair: AnnouncementComparison, page: PageView): Node {
  const content = element('dl');
  for (const side of sides) {
    const entry = pair[side];
    content.append(element('dt', side === 'before' ? 'Before' : 'After'));
    const position = pair.positions[side];
    const entryText = element('dd', entry ? `${position}. ${entry.phrase}`
      : pageSideAvailable(page.report, side) ? 'No matching entry.' : 'Page unavailable.');
    const box = entry?.rectangle;
    if (box) {
      entryText.append(element('p', `Screenshot rectangle in CSS pixels: x ${box.x}, y ${box.y}, width ${box.width}, height ${box.height}.`));
    }
    content.append(entryText);
  }
  if (pair.lost.length) {
    const losses = element('dd');
    const list = element('ul');
    for (const loss of pair.lost) list.append(element('li', loss));
    losses.append(list);
    content.append(element('dt', 'What was lost'), losses);
  }
  return content;
}

function showPage(page: PageView): void {
  const raw = page.report;
  byId('page-heading').textContent = raw.page;
  const content = document.createDocumentFragment();
  for (const note of comparisonNotices(raw)) content.append(element('p', note));
  for (const side of sides) {
    if (!pageSideAvailable(raw, side)) continue;
    for (const note of transcriptNotices(raw[side])) {
      content.append(element('p', `${side === 'before' ? 'Before' : 'After'} · ${note}`));
    }
  }
  content.append(element('h4', 'Findings'));
  if (page.findings.length) {
    const findings = lazyList(`Grouped findings (${page.findings.length})`, page.findings, finding => {
      const item = element('div');
      item.append(element('p', `${finding.severity} severity`));
      const parts = element('ul');
      for (const part of finding.parts) parts.append(element('li', `${part.kind} — ${part.sentence}`));
      item.append(parts);
      return item;
    });
    findings.open = true;
    content.append(findings, lazyList(`Raw findings (${raw.changes.length})`, raw.changes,
      change => element('pre', JSON.stringify(change, null, 2))));
  } else if (raw.status !== 'failed' && !raw.warnings?.includes('same-source-varies')) {
    content.append(element('p', hasCaptureLimit(raw) ? 'No findings in the captured data for this page.' : 'No findings for this page.'));
  }

  content.append(element('h4', 'Announcements'));
  const details = (pair: AnnouncementComparison) => announcementDetails(pair, page);
  content.append(
    lazyList('Reading order', page.announcements.reading, details),
    lazyList('Tab order', page.announcements.tab, details),
    lazyList('Click targets skipped by Tab', page.announcements.skipped, details),
    lazyList('Focus cycle', page.announcements.cycle, details),
  );
  content.append(element('h4', 'Speech transcripts'));
  for (const side of sides) content.append(disclosure(`Text transcript (${side})`, element('pre', page.speech[side])));

  content.append(element('h4', 'Screenshots'));
  for (const side of sides) {
    if (!pageSideAvailable(raw, side)) continue;
    const screenshot = page.media[side]?.screenshot;
    if (!screenshot) {
      content.append(element('p', `No ${side} screenshot is included in this report.`));
      continue;
    }
    const figure = element('figure');
    const image = element('img');
    image.alt = `Screenshot of the ${side} page`;
    image.addEventListener('error', () => {
      image.replaceWith(element('p', 'This screenshot could not be displayed. Download the report again or open another report.'));
    }, { once: true });
    image.src = `data:image/png;base64,${screenshot.png}`;
    figure.append(image, element('figcaption', side === 'before' ? 'Before' : 'After'));
    content.append(figure);
  }
  pageContent.replaceChildren(content);
}

function updateAudio(state: Extract<AppState, { result: unknown }>, page: PageView): void {
  let available = false;
  let timed = false;
  for (const side of sides) {
    const embedded = page.media[side]?.audio;
    const local = state.localAudio[side];
    const canPlay = Boolean(embedded || local);
    available ||= canPlay;
    timed ||= Boolean(!local && embedded?.cues?.length);
    byId<HTMLButtonElement>(`play-${side}`).disabled = !canPlay;
    byId(`audio-${side}-choice`).hidden = Boolean(embedded && !local);
    updateText(byId(`audio-${side}-name`), local ? `Attached: ${local}` : '');
  }
  const playback = state.playback;
  stop.disabled = playback.kind !== 'starting' && playback.kind !== 'playing';
  let message: string;
  switch (playback.kind) {
    case 'error':
      message = playback.message;
      break;
    case 'starting':
      message = `Starting ${playback.side} audio.`;
      break;
    case 'playing':
      message = playback.cue ? `Playing ${playback.side}: ${playback.cue.text}`
        : playback.timed ? `Playing ${playback.side} audio.`
          : `Playing ${playback.side} audio. Announcement timing is unavailable.`;
      break;
    case 'stopped':
      message = available ? (timed ? 'Audio ready.' : 'Audio ready. Announcement timing is unavailable.')
        : 'No audio is included. Attach the clips from the report artifact if available.';
      break;
  }
  updateText(playbackStatus, message);
}

const progressLabels: Record<Progress, string> = {
  opening: 'Opening report…',
  reading: 'Reading report file…',
  checking: 'Checking report format…',
  preparing: 'Preparing findings and announcements…',
};

let renderedReport: ReportView | undefined;
let renderedPage: PageView | undefined;
app.subscribe(state => {
  cancel.hidden = state.kind !== 'working';
  report.hidden = !('result' in state);
  switch (state.kind) {
    case 'empty':
      updateText(status, 'Choose a report or open an example.');
      break;
    case 'working':
      updateText(status, progressLabels[state.progress]);
      break;
    case 'unsupported':
    case 'error':
      updateText(status, state.message);
      break;
    default: {
      const { result } = state;
      const page = result.pages[state.pageIndex]!;
      if (renderedReport !== result) {
        renderedReport = result;
        byId('report-heading').textContent = state.label;
        pageChoice.hidden = result.pages.length === 1;
        pageSelect.replaceChildren(...result.pages.map((entry, index) => {
          const option = element('option', entry.report.page);
          option.value = String(index);
          return option;
        }));
        const limited = result.pages.some(entry => hasCaptureLimit(entry.report));
        const withheld = result.pages.every(entry => entry.report.warnings?.includes('same-source-varies'));
        const failed = result.pages.filter(entry => entry.report.status === 'failed').length;
        updateText(status, state.kind === 'no-finding' ? (failed === result.pages.length ? 'Comparison unavailable.'
          : withheld ? 'Comparison withheld.'
          : limited ? 'No findings in the captured data. See page notes.' : 'No findings in this report.')
          : `${result.findingCount} grouped findings, ${result.highCount} high severity, from ${result.rawCount} raw findings.`
            + (failed ? ` Comparison unavailable on ${failed} of ${result.pages.length} pages.` : ''));
      }
      if (renderedPage !== page) {
        renderedPage = page;
        pageSelect.value = String(state.pageIndex);
        showPage(page);
      }
      updateAudio(state, page);
      return;
    }
  }
  renderedReport = undefined;
  renderedPage = undefined;
  pageSelect.replaceChildren();
  pageContent.replaceChildren();
});

function openFiles(files: FileList | null): void {
  if (files?.length === 1 && files[0]) app.dispatch({ type: 'open-file', file: files[0] });
  else if (files && files.length > 1) app.dispatch({ type: 'reject-multiple' });
}

fileInput.addEventListener('change', () => {
  openFiles(fileInput.files);
  fileInput.value = '';
});
document.addEventListener('dragover', event => {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
});
document.addEventListener('drop', event => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  openFiles(event.dataTransfer.files);
});
pageSelect.addEventListener('change', () => app.dispatch({ type: 'select-page', index: Number(pageSelect.value) }));
cancel.addEventListener('click', () => {
  app.dispatch({ type: 'cancel' });
  fileInput.focus();
});
stop.addEventListener('click', () => {
  const state = app.getState();
  app.dispatch({ type: 'stop' });
  if ('playback' in state && 'side' in state.playback) byId(`play-${state.playback.side}`).focus();
});
for (const side of sides) {
  byId(`play-${side}`).addEventListener('click', () => app.dispatch({ type: 'play', side }));
  const input = byId<HTMLInputElement>(`audio-${side}`);
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) app.dispatch({ type: 'attach-audio', side, file });
    input.value = '';
  });
}
for (const example of examples) {
  const button = element('button', example.label);
  button.type = 'button';
  button.addEventListener('click', () => app.dispatch({ type: 'open-example', id: example.id }));
  byId('examples').append(button, document.createTextNode(' '));
}
app.dispatch({ type: 'open-example', id: examples[0].id });
