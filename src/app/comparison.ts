import { changeSegments } from './controller.ts';
import { element, sideLabels, sides } from './dom.ts';
import type { Finding } from '../core/group.ts';
import { pageSideAvailable } from '../core/notices.ts';
import type { Announcement, ChangeKind, ScreenshotRectangle } from '../core/types.ts';
import type { ChangeLines, PageView, Side } from './types.ts';

const changeLabels: Record<ChangeKind, string> = {
  'name lost': 'Name differs',
  'name gained': 'Name differs',
  'name changed': 'Name differs',
  'role changed': 'Role differs',
  'description lost': 'Description differs',
  'description gained': 'Description differs',
  'description changed': 'Description differs',
  'heading level changed': 'Heading level differs',
  'order moved': 'Order differs',
  'item vanished': 'Entry differs',
  'item new': 'Entry differs',
  'state changed': 'State differs',
  'context changed': 'Context differs',
  'now unreachable by keyboard': 'Tab reach differs',
  'focus trap': 'Focus cycle differs',
  'page added': 'Page presence differs',
  'page removed': 'Page presence differs',
};

function findingTitle(finding: Finding) {
  const part = finding.parts[0]!;
  const name = part.before?.name || part.after?.name || part.before?.hint || part.after?.hint;
  const kind = part.kind === 'role changed' && part.before?.role === 'button' ? 'Button role differs'
    : part.kind === 'name lost' && part.before?.role === 'image' ? 'Image description differs' : changeLabels[part.kind];
  return {
    name: name || part.before?.phrase || part.after?.phrase || changeLabels[part.kind],
    kind,
  };
}

function makeCapture(page: PageView, side: Side) {
  const figure = element('figure');
  figure.className = 'capture';
  const screenshot = page.media[side]?.screenshot;
  if (!pageSideAvailable(page.report, side) || !screenshot) {
    figure.append(element('p', pageSideAvailable(page.report, side)
      ? `No ${side} screenshot is included in this report.` : `${sideLabels[side]} page unavailable.`));
    return { figure, outline: (_rectangle?: ScreenshotRectangle) => {} };
  }
  const image = element('img');
  image.alt = `Screenshot of the ${side} page`;
  const marker = element('span');
  marker.className = 'capture-outline';
  marker.setAttribute('aria-hidden', 'true');
  marker.hidden = true;
  let bounds: ScreenshotRectangle | undefined;
  function place(): void {
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    marker.hidden = true;
    if (!bounds || !width || !height) return;
    const x = bounds.x - (screenshot?.origin?.x ?? 0);
    const y = bounds.y - (screenshot?.origin?.y ?? 0);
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
  image.addEventListener('load', place);
  image.addEventListener('error', () => {
    figure.replaceChildren(element('p', 'This screenshot could not be displayed. Download the report again or open another report.'));
  }, { once: true });
  image.src = `data:image/png;base64,${screenshot.png}`;
  figure.append(image, marker);
  return { figure, outline: (rectangle?: ScreenshotRectangle) => { bounds = rectangle; place(); } };
}

function makeSide(page: PageView, side: Side) {
  const article = element('section');
  article.className = 'comparison-side';
  const lead = element('div');
  lead.className = 'speech-preview';
  const heading = element('h4', sideLabels[side]);
  heading.id = `${side}-comparison-heading`;
  article.setAttribute('aria-labelledby', heading.id);
  const playing = element('span', 'Playing');
  playing.className = 'playing-marker';
  playing.setAttribute('aria-hidden', 'true');
  playing.hidden = true;
  const line = element('p');
  line.className = 'preview-line';
  lead.append(heading, playing, line);
  const { figure, outline } = makeCapture(page, side);
  const transcript = element('div');
  transcript.className = 'line-transcript';
  article.append(lead, figure, transcript);
  return { article, playing, line, transcript, outline };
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
    const label = element('span', 'Lost words');
    label.className = 'loss-label';
    label.setAttribute('aria-hidden', 'true');
    const words = Array.from(line.querySelectorAll('del'), token => token.textContent).join(' ');
    const spokenLabel = element('span', `Lost words: ${words}.`);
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

  const panels = { before: makeSide(page, 'before'), after: makeSide(page, 'after') };
  comparison.append(panels.before.article, panels.after.article);
  const empty = 'nothing announced';
  let selected: HTMLButtonElement | undefined;
  let lines: ChangeLines = { before: null, after: null };
  let playable = false;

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
    lines = { before: entries.before ?? null, after: entries.after ?? null };
    playable = changeSegments(page, lines).length > 0;
    const before = lines.before?.phrase || empty;
    const after = lines.after?.phrase || empty;
    for (const side of sides) {
      const panel = panels[side];
      const phrase = side === 'before' ? before : after;
      panel.line.textContent = phrase;
      panel.outline(entries[side]?.rectangle ?? change[side]?.rectangle);
      if (side === 'before' && lines.before?.phrase) showBefore(panel.transcript, before, lines.after?.phrase ?? '');
      else panel.transcript.replaceChildren(element('p', phrase));
    }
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
    content: [comparison, strip, selectionStatus],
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
