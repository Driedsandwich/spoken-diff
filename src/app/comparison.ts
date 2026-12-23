import { changeSegments } from './controller.ts';
import { element, sideLabels, sides } from './dom.ts';
import type { Finding } from '../core/group.ts';
import { pageSideAvailable } from '../core/notices.ts';
import { comparisonPhrase, roleLabel } from '../core/transcript.ts';
import type { Announcement, ChangeKind, ScreenshotRectangle } from '../core/types.ts';
import type { ChangeLines, PageView, Side } from './types.ts';

const changeLabels: Partial<Record<ChangeKind, string>> = {
  'item vanished': 'announcement lost',
  'item new': 'announcement added',
  'now unreachable by keyboard': 'Tab reach lost',
  'focus trap': 'focus cycle changed',
};

function findingTitle(finding: Finding) {
  const part = finding.parts[0]!;
  const name = part.before?.name || part.after?.name || part.before?.hint || part.after?.hint;
  let kind = changeLabels[part.kind] ?? part.kind;
  if (part.kind === 'role changed' && part.before && part.after) {
    kind = `${roleLabel(part.before.role)} to ${roleLabel(part.after.role)}`;
  } else if (part.kind === 'heading level changed' && part.before?.level !== undefined && part.after?.level !== undefined) {
    kind = `heading level ${part.before.level} to ${part.after.level}`;
  } else if (part.kind === 'name lost' && ['image', 'img'].includes(part.before?.role ?? '')) {
    kind = 'description lost';
  }
  return {
    name: name || part.before?.phrase || part.after?.phrase || kind,
    kind,
  };
}

function makeCapture(page: PageView, side: Side, refresh: () => void) {
  const figure = element('figure');
  figure.className = 'capture';
  const screenshot = page.media[side]?.screenshot;
  if (!pageSideAvailable(page.report, side) || !screenshot) {
    figure.append(element('p', pageSideAvailable(page.report, side)
      ? `No ${side} screenshot is included in this report.` : `${sideLabels[side]} page unavailable.`));
    return { figure, frame: undefined, place: (_bounds?: ScreenshotRectangle, _crop?: ScreenshotRectangle) => {} };
  }
  const image = element('img');
  image.alt = `Screenshot of the ${side} page`;
  const marker = element('span');
  marker.className = 'capture-outline';
  marker.setAttribute('aria-hidden', 'true');
  marker.hidden = true;
  const origin = screenshot.origin ?? { x: 0, y: 0 };
  const frame = () => image.naturalWidth
    ? { ...origin, width: image.naturalWidth, height: image.naturalHeight } : undefined;
  function place(bounds?: ScreenshotRectangle, crop = frame()): void {
    const full = frame();
    marker.hidden = true;
    if (!full || !crop) return;
    const { width, height } = crop;
    figure.style.aspectRatio = `${width} / ${height}`;
    image.style.width = `${full.width / width * 100}%`;
    image.style.left = `${(full.x - crop.x) / width * 100}%`;
    image.style.top = `${(full.y - crop.y) / height * 100}%`;
    if (!bounds) return;
    const x = bounds.x - crop.x;
    const y = bounds.y - crop.y;
    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const right = Math.min(width, x + bounds.width);
    const bottom = Math.min(height, y + bounds.height);
    if (right <= left || bottom <= top) return;
    marker.style.left = `${left / width * 100}%`;
    marker.style.top = `${top / height * 100}%`;
    marker.style.width = `${(right - left) / width * 100}%`;
    marker.style.height = `${(bottom - top) / height * 100}%`;
    marker.hidden = false;
  }
  image.addEventListener('load', refresh);
  image.addEventListener('error', () => {
    figure.replaceChildren(element('p', 'This screenshot could not be displayed. Download the report again or open another report.'));
    refresh();
  }, { once: true });
  image.src = `data:image/png;base64,${screenshot.png}`;
  figure.append(image, marker);
  return { figure, frame, place };
}

function makeSide(page: PageView, side: Side, refresh: () => void) {
  const article = element('section');
  article.className = 'comparison-side';
  const lead = element('div');
  lead.className = 'speech-preview';
  const heading = element('h4', sideLabels[side]);
  heading.id = `${side}-comparison-heading`;
  article.setAttribute('aria-labelledby', heading.id);
  const playing = element('span', 'Speaking');
  playing.className = 'playing-marker';
  playing.setAttribute('aria-hidden', 'true');
  playing.hidden = true;
  const line = element('p');
  line.className = 'preview-line';
  lead.append(heading, playing, line);
  const capture = makeCapture(page, side, refresh);
  const transcript = element('div');
  transcript.className = 'line-transcript';
  article.append(lead, capture.figure, transcript);
  return { article, playing, line, transcript, capture };
}

function sharedCrop(before?: ScreenshotRectangle, after?: ScreenshotRectangle,
  ...targets: (ScreenshotRectangle | undefined)[]): ScreenshotRectangle | undefined {
  const boxes = targets.filter(box => box !== undefined);
  if (!before || !after || !boxes.length || before.width !== after.width || before.height !== after.height
    || before.x !== after.x || before.y !== after.y) return;
  const left = Math.min(...boxes.map(box => box.x));
  const top = Math.min(...boxes.map(box => box.y));
  const right = Math.max(...boxes.map(box => box.x + box.width));
  const bottom = Math.max(...boxes.map(box => box.y + box.height));
  const aspect = 2.95;
  const width = Math.min(before.width, Math.max(536, right - left + 96, (bottom - top + 48) * aspect));
  const height = Math.min(before.height, width / aspect);
  if (width === before.width && height === before.height) return;
  const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(value, maximum));
  // Leave more of the surrounding content visible above and to the left of the mark.
  const x = clamp(clamp((left + right) / 2 - width * .62, right - width + 12, left - 12),
    before.x, before.x + before.width - width);
  const y = clamp(clamp((top + bottom) / 2 - height * .77, bottom - height + 12, top - 12),
    before.y, before.y + before.height - height);
  return { x, y, width, height };
}

function wordKey(token: string): string {
  return token.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, '');
}

function showBefore(container: HTMLElement, before: string, after: string): void {
  const remaining = new Map<string, number>();
  for (const token of after.split(/\s+/u)) {
    const key = wordKey(token);
    if (key) remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  const line = element('p');
  let hasLoss = false;
  for (const token of before.split(/(\s+)/u)) {
    const key = wordKey(token);
    const count = remaining.get(key) ?? 0;
    if (key && count === 0) {
      line.append(element('del', token));
      hasLoss = true;
    } else {
      if (key) remaining.set(key, count - 1);
      line.append(token);
    }
  }
  if (hasLoss) {
    const label = element('span', 'No longer announced');
    label.className = 'loss-label';
    label.setAttribute('aria-hidden', 'true');
    const words = Array.from(line.querySelectorAll('del'), token => token.textContent).join(' ');
    const spokenLabel = element('span', `No longer announced: ${words}.`);
    spokenLabel.className = 'sr-only';
    container.replaceChildren(label, line, spokenLabel);
  } else {
    container.replaceChildren(line);
  }
}

export function makeComparison(page: PageView, onSelect: () => void) {
  const comparison = element('div');
  comparison.className = 'comparison';
  const strip = element('section');
  strip.className = 'change-strip';
  strip.setAttribute('aria-label', 'Changes');
  const list = element('ul');
  strip.append(list);
  const selectionStatus = element('p');
  selectionStatus.className = 'sr-only';
  selectionStatus.setAttribute('role', 'status');
  selectionStatus.setAttribute('aria-atomic', 'true');

  const view = element('div');
  view.className = 'capture-controls';
  const zoom = element('button', 'Show whole screenshots');
  zoom.type = 'button';
  view.append(zoom);
  view.hidden = true;
  const bounds: Partial<Record<Side, ScreenshotRectangle | undefined>> = {};
  let whole = false;
  const panels = { before: makeSide(page, 'before', refresh), after: makeSide(page, 'after', refresh) };
  comparison.append(panels.before.article, panels.after.article);
  const empty = 'nothing announced';
  let selected: HTMLButtonElement | undefined;
  let lines: ChangeLines = { before: null, after: null };
  let playable = false;

  function refresh(): void {
    const crop = sharedCrop(panels.before.capture.frame?.(), panels.after.capture.frame?.(), bounds.before, bounds.after);
    view.hidden = !crop;
    zoom.textContent = whole ? 'Show selected area' : 'Show whole screenshots';
    for (const side of sides) panels[side].capture.place(bounds[side], whole ? undefined : crop);
  }
  zoom.addEventListener('click', () => {
    whole = !whole;
    refresh();
  });

  function select(finding: Finding, button: HTMLButtonElement, name: string): void {
    selected?.setAttribute('aria-pressed', 'false');
    selected = button;
    selected.setAttribute('aria-pressed', 'true');
    const change = finding.parts.find(part => part.sequence === 'reading') ?? finding.parts[0]!;
    function entry(side: Side): Announcement | undefined {
      const node = change[side];
      return change.sequence === 'tab' && node
        ? page.report[side].reading.find(candidate => candidate.key === node.key) ?? node
        : node;
    }
    const entries = { before: entry('before'), after: entry('after') };
    const { before: left, after: right } = entries;
    lines = {
      before: left ? { key: left.key, phrase: comparisonPhrase(left, right) } : null,
      after: right ? { key: right.key, phrase: comparisonPhrase(right, left) } : null,
    };
    playable = changeSegments(page, lines).length > 0;
    const before = lines.before?.phrase || empty;
    const after = lines.after?.phrase || empty;
    for (const side of sides) {
      const panel = panels[side];
      const phrase = side === 'before' ? before : after;
      panel.line.textContent = phrase;
      bounds[side] = entries[side]?.rectangle ?? change[side]?.rectangle;
      if (side === 'before' && lines.before?.phrase) showBefore(panel.transcript, before, lines.after?.phrase ?? '');
      else panel.transcript.replaceChildren(element('p', phrase));
    }
    refresh();
    selectionStatus.textContent = `${name}. Before: ${before}. After: ${after}.`;
  }

  // Lead with a finding that demonstrates both speech and keyboard differences, when one exists.
  const featured = page.findings.find(finding => finding.parts.some(part => part.kind === 'role changed')
    && finding.parts.some(part => part.kind === 'now unreachable by keyboard'));
  const findings = featured ? [featured, ...page.findings.filter(finding => finding !== featured)] : page.findings;
  for (const finding of findings) {
    const { name, kind } = findingTitle(finding);
    const button = element('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    button.append(element('strong', name));
    if (name !== kind) button.append(element('span', kind));
    button.addEventListener('click', () => {
      if (selected === button) return;
      select(finding, button, name);
      onSelect();
    });
    const item = element('li');
    item.append(button);
    list.append(item);
    if (!selected) select(finding, button, name);
  }
  comparison.classList.toggle('captures-only', !selected);
  strip.hidden = !selected;
  return {
    content: [comparison, view, strip, selectionStatus],
    selectedLines: () => lines,
    canPlay: () => playable,
    setPlaying: (side: Side | undefined) => {
      for (const key of sides) {
        panels[key].playing.hidden = key !== side;
        panels[key].article.classList.toggle('is-playing', key === side);
      }
    },
  };
}
