import { createBrowserController } from './browser.ts';
import { makeComparison } from './comparison.ts';
import { byId, element, sides, updateText } from './dom.ts';
import { examples } from './index.ts';
import { comparisonNotices, hasCaptureLimit, pageSideAvailable, transcriptNotices } from '../core/notices.ts';
import type { AppState, PageView } from './index.ts';
import type { AnnouncementComparison, Progress, ReportView } from './types.ts';

const app = createBrowserController();
const status = byId('status');
const report = byId('report');
const pageChoice = byId('page-choice');
const pageSelect = byId<HTMLSelectElement>('page');
const pageContent = byId('page-content');
const cancel = byId<HTMLButtonElement>('cancel');
const fileInput = byId<HTMLInputElement>('report-file');
const stop = byId<HTMLButtonElement>('stop');
const playbackStatus = byId('playback');

const playChange = byId<HTMLButtonElement>('play-change');
const inputSettings = document.querySelector<HTMLDetailsElement>('.report-input')!;
let comparison: ReturnType<typeof makeComparison> | undefined;
let stopTarget: HTMLButtonElement = playChange;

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
  const heading = byId('page-heading');
  heading.textContent = raw.page;
  heading.hidden = raw.page === '/';
  const visual = byId('visual-result');
  visual.hidden = !page.pixels;
  if (page.pixels) {
    const { matching, different } = page.pixels;
    const match = `${matching.toLocaleString('en-US')} ${matching === 1 ? 'pixel matches' : 'pixels match'}`;
    visual.textContent = different
      ? `${different.toLocaleString('en-US')} ${different === 1 ? 'pixel differs' : 'pixels differ'}. ${match}.`
      : match;
  }
  const spoken = page.findings.filter(finding => finding.parts.some(change => change.sequence === 'reading'
    && (change.kind === 'order moved' || change.before?.phrase !== change.after?.phrase))).length;
  byId('page-result').hidden = raw.status === 'failed';
  byId('finding-count').textContent = String(spoken);
  byId('finding-unit').textContent = spoken === 1 ? 'spoken change' : 'spoken changes';

  comparison = makeComparison(page, () => {
    const state = app.getState();
    if (!('result' in state)) return;
    if ('scope' in state.playback && state.playback.scope === 'change') app.dispatch({ type: 'stop' });
    else updateAudio(state, page);
  });
  const notes = element('div');
  for (const note of comparisonNotices(raw)) notes.append(element('p', note));
  for (const side of sides) {
    if (!pageSideAvailable(raw, side)) continue;
    for (const note of transcriptNotices(raw[side])) {
      notes.append(element('p', `${side === 'before' ? 'Before' : 'After'} · ${note}`));
    }
  }
  if (!page.findings.length && raw.status !== 'failed' && !raw.warnings?.includes('same-source-varies')) {
    notes.append(element('p', hasCaptureLimit(raw) ? 'No findings in the captured data for this page.' : 'No findings for this page.'));
  }
  const pageNotes = disclosure('Page notes', notes);
  pageNotes.open = !page.findings.length;
  pageNotes.className = 'report-detail';

  const content = element('div');
  content.append(element('p', status.textContent));
  const reportDetails = disclosure('Report details', content);
  reportDetails.className = 'report-detail';
  if (page.findings.length) {
    const findings = lazyList(`Grouped findings (${page.findings.length})`, page.findings, finding => {
      const item = element('div');
      item.append(element('p', `${finding.severity} severity`));
      const parts = element('ul');
      for (const part of finding.parts) parts.append(element('li', `${part.kind}. ${part.sentence}`));
      item.append(parts);
      return item;
    });
    content.append(findings, lazyList(`Raw findings (${raw.changes.length})`, raw.changes,
      change => element('pre', JSON.stringify(change, null, 2))));
  }
  const details = (pair: AnnouncementComparison) => announcementDetails(pair, page);
  content.append(
    lazyList('Reading order', page.announcements.reading, details),
    lazyList('Tab order', page.announcements.tab, details),
    lazyList('Click targets skipped by Tab', page.announcements.skipped, details),
    lazyList('Focus cycle', page.announcements.cycle, details),
  );
  for (const side of sides) content.append(disclosure(`Text transcript (${side})`, element('pre', page.speech[side])));
  pageContent.replaceChildren(...comparison.content, pageNotes, reportDetails);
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
  const active = playback.kind === 'starting' || playback.kind === 'playing';
  const segment = active && playback.scope === 'change';
  const returnFocus = !active && document.activeElement === stop;
  if (active) stopTarget = segment ? playChange : byId<HTMLButtonElement>(`play-${playback.side}`);
  stop.disabled = !active;
  playChange.disabled = !comparison?.canPlay();
  comparison?.setPlaying(segment && playback.kind === 'playing' ? playback.side : undefined);
  byId('line-audio-note').hidden = !page.findings.length || !playChange.disabled;
  byId('audio-settings').hidden = sides.every(side => byId(`audio-${side}-choice`).hidden);
  if (returnFocus) {
    if (stopTarget.disabled) byId<HTMLDetailsElement>('audio-settings').querySelector('summary')?.focus();
    else stopTarget.focus();
  }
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
  playbackStatus.classList.toggle('sr-only', segment || (playback.kind === 'stopped' && available && timed));
  playbackStatus.classList.toggle('playing-page', playback.kind === 'playing' && !segment);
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
  status.classList.toggle('sr-only', 'result' in state);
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
  comparison = undefined;
  pageSelect.replaceChildren();
  pageContent.replaceChildren();
});

function openFiles(files: FileList | null): void {
  if (!files?.length) return;
  closeInputs();
  if (files.length === 1 && files[0]) app.dispatch({ type: 'open-file', file: files[0] });
  else app.dispatch({ type: 'reject-multiple' });
}

function closeInputs(): void {
  const returnFocus = inputSettings.contains(document.activeElement);
  inputSettings.open = false;
  if (returnFocus) inputSettings.querySelector('summary')?.focus();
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
  inputSettings.open = true;
  fileInput.focus();
});
playChange.addEventListener('click', () => {
  if (comparison?.canPlay()) app.dispatch({ type: 'play-change', lines: comparison.selectedLines() });
});
stop.addEventListener('click', () => app.dispatch({ type: 'stop' }));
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
  button.addEventListener('click', () => {
    closeInputs();
    app.dispatch({ type: 'open-example', id: example.id });
  });
  byId('examples').append(button, document.createTextNode(' '));
}
app.dispatch({ type: 'open-example', id: examples[0].id });
