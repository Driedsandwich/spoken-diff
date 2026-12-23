import { setTimeout as delay } from 'node:timers/promises';
import type { CDPSession, Page, Request } from 'playwright';
import { buildTranscript } from '../core/transcript.ts';
import type { CaptureWarning, Identity, ScreenshotRectangle, Snapshot, SnapshotNode, States, Transcript } from '../core/types.ts';

interface AXNode {
  nodeId: string;
  ignored: boolean;
  role?: { value?: unknown };
  name?: { value?: unknown; sources?: { nativeSource?: string; superseded?: boolean;
    nativeSourceValue?: { relatedNodes?: { backendDOMNodeId: number }[] } }[] };
  description?: { value?: unknown };
  ignoredReasons?: { name: string }[];
  properties?: { name: string; value: { value?: unknown } }[];
  childIds?: string[];
  backendDOMNodeId?: number;
}

interface DOMNode {
  backendNodeId: number;
  nodeType: number;
  localName: string;
  attributes?: string[];
  children?: DOMNode[];
  shadowRoots?: DOMNode[];
  shadowRootType?: string;
}

interface ElementInfo {
  identity: Identity;
  tag: string;
  attributes: Map<string, string>;
  hidden: boolean;
  scope: string;
  nodeType: number;
  closedShadow: boolean;
  nativeOption: boolean;
  rowGroup?: string;
}

const clickRoles = new Set([
  'button', 'togglebutton', 'link', 'checkbox', 'radio', 'switch', 'tab', 'option',
  'menuitem', 'menuitemcheckbox', 'menuitemradio', 'combobox', 'slider', 'spinbutton',
  'textbox', 'searchbox', 'DisclosureTriangle', 'colorwell', 'listbox', 'treeitem',
]);
const nonTargets = new Set(['html', 'body', 'label', 'iframe', 'frame']);
const booleanStates = ['expanded', 'disabled', 'required'] as const;
const nativeControls = new Set(['button', 'input', 'select', 'textarea']);
const minimumObservationMs = 700;
const quietMs = 200;
const settleLimitMs = 1_500;

export function watchNetwork(page: Page) {
  const pending = new Set<Request>();
  let lastActivity = performance.now();
  const begin = (request: Request) => { pending.add(request); lastActivity = performance.now(); };
  const finish = (request: Request) => { pending.delete(request); lastActivity = performance.now(); };
  page.on('request', begin).on('requestfinished', finish).on('requestfailed', finish);
  return {
    state: () => ({ pending: pending.size, lastActivity }),
    stop: () => { page.off('request', begin).off('requestfinished', finish).off('requestfailed', finish); },
  };
}

/** Optional upper bound for real Tab key presses. */
export interface CaptureOptions {
  maxTabs?: number;
  /** Enable viewport rectangles and capture a matching screenshot before the Tab probe. */
  onReadingSnapshot?: (page: Page) => Promise<void>;
}

function domIndex(root: DOMNode): Map<number, ElementInfo> {
  const byId = new Map<number, ElementInfo>();
  function visit(node: DOMNode, path: string, hidden: boolean, scope: string, inSelect = false, rowGroup?: string): void {
    const attributes = new Map<string, string>();
    const pairs = node.attributes ?? [];
    for (let i = 0; i + 1 < pairs.length; i += 2) attributes.set(pairs[i]!, pairs[i + 1]!);
    const id = attributes.get('id');
    const controlName = nativeControls.has(node.localName) && attributes.get('name');
    const hiddenHere = hidden || attributes.get('aria-hidden')?.trim().toLowerCase() === 'true';
    const group = /^(thead|tbody|tfoot)$/u.test(node.localName) ? path
      : node.localName === 'table' ? undefined : rowGroup;
    byId.set(node.backendNodeId, {
      identity: { path, ...(node.nodeType === 1 && { tag: node.localName }),
        ...(id && { id: scope ? `${scope}:${id}` : id }), ...(controlName && { controlName }) },
      tag: node.localName, attributes, hidden: hiddenHere, scope, nodeType: node.nodeType,
      closedShadow: node.shadowRoots?.some(shadow => shadow.shadowRootType === 'closed') ?? false,
      nativeOption: inSelect && node.localName === 'option',
      ...(group && { rowGroup: group }),
    });

    let element = 0;
    let text = 0;
    for (const child of node.children ?? []) {
      if (child.nodeType === 1) visit(child, `${path}/e${element++}`, hiddenHere, scope, inSelect || node.localName === 'select', group);
      if (child.nodeType === 3) visit(child, `${path}/t${text++}`, hiddenHere, scope);
    }
    (node.shadowRoots ?? []).filter(shadow => shadow.shadowRootType === 'open').forEach((shadow, i) => {
      const shadowPath = `${path}/s${i}`;
      visit(shadow, shadowPath, hiddenHere, shadowPath);
    });
  }
  visit(root, '', false, '');
  return byId;
}

function span(element: ElementInfo | undefined, name: 'rowspan' | 'colspan'): number | undefined {
  const native = element?.tag === 'td' || element?.tag === 'th';
  const value = element?.attributes.get(native ? name : `aria-${name}`);
  const digits = native ? value?.match(/^\s*\+?(\d+)/u)?.[1] : value?.trim();
  if (digits === undefined || !/^\d+$/u.test(digits)) return undefined;
  const number = Number(digits);
  if (number === 0 && !(native && name === 'rowspan')) return undefined;
  return Math.min(number, name === 'rowspan' ? 65_534 : 1_000);
}

function normalize(ax: AXNode, element: ElementInfo | undefined, parent?: string): SnapshotNode {
  const role = typeof ax.role?.value === 'string' ? ax.role.value : 'generic';
  const name = typeof ax.name?.value === 'string' ? ax.name.value : '';
  const description = ax.description?.value;
  const values = new Map(ax.properties?.map(property => [property.name, property.value.value]));
  const states: States = {};
  for (const key of booleanStates) {
    const value = values.get(key);
    if (typeof value === 'boolean') states[key] = value;
  }
  const required = element?.attributes.get('aria-required')?.trim().toLowerCase();
  if (states.required === undefined && (required === 'true' || required === 'false')) {
    states.required = required === 'true';
  }
  for (const key of ['checked', 'pressed'] as const) {
    const value = values.get(key);
    if (value === 'mixed') states[key] = value;
    else if (value === true || value === 'true') states[key] = true;
    else if (value === false || value === 'false') states[key] = false;
  }
  const selected = values.get('selected');
  if (typeof selected === 'boolean') states.selected = selected;
  const readOnly = values.get('readonly');
  if (typeof readOnly === 'boolean') states.readOnly = readOnly;
  const invalid = values.get('invalid');
  if (invalid === true || invalid === 'true') states.invalid = true;
  else if (typeof invalid === 'string' && invalid !== 'false') states.invalid = invalid;
  const ariaInvalid = element?.attributes.get('aria-invalid')?.trim().toLowerCase();
  if (states.invalid === undefined && ariaInvalid && ariaInvalid !== 'false') {
    states.invalid = ariaInvalid === 'spelling' || ariaInvalid === 'grammar' ? ariaInvalid : true;
  }
  const current = element?.attributes.get('aria-current')?.trim().toLowerCase();
  if (current && current !== 'false') {
    states.current = /^(page|step|location|date|time)$/.test(current) ? current : true;
  }
  const level = values.get('level');
  const row = Number(element?.attributes.get('aria-rowindex'));
  const column = Number(element?.attributes.get('aria-colindex'));
  const rowSpan = span(element, 'rowspan');
  const columnSpan = span(element, 'colspan');

  return {
    key: ax.nodeId, ...(parent !== undefined && { parent }),
    identity: element?.identity ?? {}, role, name, states,
    ...(typeof description === 'string' && description && { description }),
    ignored: ax.ignored, hidden: element?.hidden ?? false,
    focusable: values.get('focusable') === true,
    ...(role === 'heading' && typeof level === 'number' && { level }),
    ...(Number.isInteger(row) && row > 0 && { row }),
    ...(Number.isInteger(column) && column > 0 && { column }),
    ...(rowSpan !== undefined && { rowSpan }),
    ...(columnSpan !== undefined && { columnSpan }),
    ...(element?.rowGroup && { rowGroup: element.rowGroup }),
  };
}

function treeOrder(axNodes: AXNode[]): { ax: AXNode; parent?: string }[] {
  const byKey = new Map(axNodes.map(node => [node.nodeId, node]));
  const children = new Set(axNodes.flatMap(node => node.childIds ?? []));
  const result: { ax: AXNode; parent?: string }[] = [];
  const seen = new Set<string>();
  function walk(ax: AXNode, parent?: string): void {
    if (seen.has(ax.nodeId)) return;
    seen.add(ax.nodeId);
    result.push({ ax, ...(parent !== undefined && { parent }) });
    for (const key of ax.childIds ?? []) {
      const child = byKey.get(key);
      if (child) walk(child, ax.nodeId);
    }
  }
  for (const ax of axNodes) if (!children.has(ax.nodeId)) walk(ax);
  return result;
}

function readingFingerprint(nodes: AXNode[]): string {
  const significantProperties = new Set(['checked', 'pressed', 'selected', 'readonly', 'expanded', 'disabled',
    'required', 'invalid', 'level', 'live']);
  return JSON.stringify(treeOrder(nodes).flatMap(({ ax }) => {
    if (ax.ignored || ax.role?.value === 'InlineTextBox') return [];
    return [[ax.role?.value, ax.name?.value, ax.description?.value, ax.properties
      ?.filter(property => significantProperties.has(property.name)).map(property => [property.name, property.value.value])]];
  }));
}

function measureCandidates(this: Document, hasNativeModal: boolean, ...elements: Element[]) {
  const forms = Array.from(this.forms);
  return elements.map(element => {
    let ancestor: Element | null = element;
    let inert = false;
    let inModal = false;
    while (ancestor) {
      if (ancestor.hasAttribute('inert')) {
        inert = true;
        break;
      }
      if (ancestor.matches('dialog:modal')) {
        inModal = true;
        break;
      }
      const root = ancestor.getRootNode();
      ancestor = ancestor.assignedSlot ?? ancestor.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
    }
    const visible = element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      && element.getClientRects().length > 0;
    const enabled = !inert && (!hasNativeModal || inModal) && !element.matches(':disabled');
    const radio = element instanceof HTMLInputElement && element.type === 'radio' && element.name
      ? JSON.stringify([forms.indexOf(element.form!), element.name]) : undefined;
    return {
      clickable: visible && enabled && getComputedStyle(element).pointerEvents !== 'none',
      sequential: visible && enabled && (element as HTMLElement).tabIndex >= 0,
      radio,
      hint: (element instanceof HTMLElement ? element.innerText : element.textContent)?.slice(0, 200),
    };
  });
}

async function visibleRectangle(
  session: CDPSession, backendNodeId: number, viewport: { clientWidth: number; clientHeight: number },
): Promise<ScreenshotRectangle | undefined> {
  const box = await session.send('DOM.getBoxModel', { backendNodeId }).catch(() => undefined);
  if (!box) return undefined;
  const xs = box.model.border.filter((_, index) => index % 2 === 0);
  const ys = box.model.border.filter((_, index) => index % 2 === 1);
  const x = Math.max(0, Math.min(...xs));
  const y = Math.max(0, Math.min(...ys));
  const width = Math.min(viewport.clientWidth, Math.max(...xs)) - x;
  const height = Math.min(viewport.clientHeight, Math.max(...ys)) - y;
  if (width > 0 && height > 0) return { x, y, width, height };
  return undefined;
}

async function capture(
  page: Page, session: CDPSession, maxTabs: number, onReadingSnapshot: CaptureOptions['onReadingSnapshot'],
  warnings: Set<CaptureWarning>,
  network: () => { pending: number; lastActivity: number },
): Promise<Snapshot> {
  await session.send('Accessibility.enable');
  const { frameTree } = await session.send('Page.getFrameTree');
  const { executionContextId } = await session.send('Page.createIsolatedWorld', {
    frameId: frameTree.frame.id, worldName: 'spoken-diff',
  });
  const objectGroup = 'spoken-diff';
  async function evaluate(expression: string) {
    const result = await session.send('Runtime.evaluate', { expression, contextId: executionContextId, objectGroup });
    if (result.exceptionDetails) throw new Error('Chromium could not inspect the current document.');
    return result.result;
  }
  const documentId = (await evaluate('document')).objectId;
  if (!documentId) throw new Error('Chromium did not expose the document.');
  try {
    await evaluate(`(() => {
      let last = performance.now();
      let scanned = -Infinity;
      const observed = new WeakSet();
      const observer = new MutationObserver(() => { last = performance.now(); });
      globalThis.hearQuiet = () => {
        function observe(root) {
          if (!observed.has(root)) {
            observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
            observed.add(root);
            last = performance.now();
          }
          for (const element of root.querySelectorAll('*')) if (element.shadowRoot) observe(element.shadowRoot);
        }
        if (performance.now() - scanned >= 100) {
          observe(document);
          scanned = performance.now();
        }
        return performance.now() - last;
      };
      globalThis.hearStopObserving = () => observer.disconnect();
      return hearQuiet();
    })()`);
    const started = performance.now();
    const { nodes: initialAX } = await session.send('Accessibility.getFullAXTree');
    while (true) {
      const { value } = await evaluate('hearQuiet()');
      const now = performance.now();
      const { pending, lastActivity } = network();
      if (now - started >= settleLimitMs) {
        warnings.add('settle-limit');
        break;
      }
      if (now - started >= minimumObservationMs && Number(value) >= quietMs
        && pending === 0 && now - lastActivity >= quietMs) break;
      await delay(Math.min(50, settleLimitMs - (now - started)));
    }
    const [{ nodes: rawAX }, { root }, { listeners }] = await Promise.all([
      session.send('Accessibility.getFullAXTree'),
      session.send('DOM.getDocument', { depth: -1, pierce: true }),
      session.send('DOMDebugger.getEventListeners', { objectId: documentId, depth: -1, pierce: true }),
    ]);
    const elements = domIndex(root);
    if (readingFingerprint(initialAX) !== readingFingerprint(rawAX)) warnings.add('reading-changed');
    if (frameTree.childFrames?.length || [...elements.values()].some(element => /^(iframe|frame)$/u.test(element.tag))) {
      warnings.add('frames');
    }
    if ([...elements.values()].some(element => element.closedShadow)) warnings.add('closed-shadow');
    if (rawAX.some(ax => !ax.ignored && ax.properties?.some(property =>
      property.name === 'live' && /^(polite|assertive)$/u.test(String(property.value.value))))) warnings.add('live-regions');
    const hasNativeModal = rawAX.some(ax => ax.ignoredReasons?.some(reason => reason.name === 'activeModalDialog'));
    const clickListeners = new Set(listeners.filter(listener => listener.type === 'click').map(listener => listener.backendNodeId));
    const labelOwners = new Map(rawAX.flatMap(ax => ax.ignored || !ax.name?.value ? [] :
      (ax.name.sources ?? []).flatMap(source => !source.superseded && /^label(for|wrapped)?$/u.test(source.nativeSource ?? '')
        ? source.nativeSourceValue?.relatedNodes?.map(node => [node.backendDOMNodeId, ax.nodeId] as const) ?? [] : [])));
    const byBackend = new Map<number, SnapshotNode>();
    const nodes = treeOrder(rawAX).map(({ ax, parent }) => {
      const backend = ax.backendDOMNodeId;
      const element = backend === undefined ? undefined : elements.get(backend);
      const previous = backend === undefined ? undefined : byBackend.get(backend);
      const ownsBackend = backend !== undefined && (!previous || (previous.ignored && !ax.ignored));
      if (ownsBackend && previous) previous.identity = {};
      const node = normalize(ax, ownsBackend ? element : undefined, parent);
      const labelFor = element?.tag === 'label' && backend !== undefined ? labelOwners.get(backend) : undefined;
      if (labelFor) node.labelFor = labelFor;
      if (ownsBackend) byBackend.set(backend, node);
      return node;
    });

    const candidates = [...elements].filter(([id, element]) => {
      const node = byBackend.get(id);
      return element.tag && !element.hidden && !element.nativeOption && !nonTargets.has(element.tag) && (
        node?.focusable || (node && clickRoles.has(node.role))
        || element.attributes.has('onclick') || clickListeners.has(id)
      );
    });
    let expectedStop = false;
    for (let offset = 0; offset < candidates.length; offset += 64) {
      const batch = candidates.slice(offset, offset + 64);
      const objects = await Promise.all(batch.map(async ([backendNodeId]) =>
        (await session.send('DOM.resolveNode', { backendNodeId, executionContextId, objectGroup })).object.objectId
      ));
      const resolved = batch.flatMap((entry, i) => objects[i] ? [{ entry, objectId: objects[i]! }] : []);
      if (!resolved.length) continue;
      const measured = await session.send('Runtime.callFunctionOn', {
        objectId: documentId, functionDeclaration: measureCandidates.toString(),
        arguments: [{ value: hasNativeModal }, ...resolved.map(({ objectId }) => ({ objectId }))], returnByValue: true,
      });
      if (measured.exceptionDetails) throw new Error('Chromium could not inspect click targets.');
      const observations = measured.result.value as ReturnType<typeof measureCandidates>;
      resolved.forEach(({ entry: [id, element] }, i) => {
        const observation = observations[i]!;
        const node = byBackend.get(id);
        expectedStop ||= observation.sequential && (node?.focusable ?? false);
        const clickable = observation.clickable && node?.states?.disabled !== true && (
          clickListeners.has(id) || element.attributes.has('onclick') || (node && clickRoles.has(node.role))
        );
        if (!clickable) return;
        const target = node ?? {
          key: `dom:${id}`, identity: element.identity, role: 'generic', name: '', keyboardOnly: true, ignored: true,
        };
        if (!node) {
          byBackend.set(id, target);
          nodes.push(target);
        }
        target.clickable = true;
        if (!target.name && observation.hint) target.hint = observation.hint;
        if (observation.radio) target.radioGroup = `${element.scope}/${observation.radio}`;
      });
    }

    async function activeElement(): Promise<{ key: string; opaque: boolean } | null> {
      const active = await evaluate(`(() => {
        let element = document.activeElement;
        while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
        if ((element === document.body || element === document.documentElement) && !element.hasAttribute('tabindex')) return null;
        return element;
      })()`);
      if (!active.objectId) return null;
      const { node: dom } = await session.send('DOM.describeNode', { objectId: active.objectId });
      const id = dom.backendNodeId;
      let node = byBackend.get(id);
      if (!node) {
        const { nodes: partial } = await session.send('Accessibility.getPartialAXTree', {
          backendNodeId: id, fetchRelatives: false,
        });
        const ax = partial[0];
        const element = elements.get(id);
        node = ax ? { ...normalize(ax, element), keyboardOnly: true }
          : { key: `dom:${id}`, role: 'generic', name: '', identity: element?.identity ?? {}, ignored: true, keyboardOnly: true };
        nodes.push(node);
        byBackend.set(id, node);
      }
      return { key: node.key, opaque: dom.localName === 'iframe' || dom.localName === 'frame'
        || (elements.get(id)?.closedShadow ?? false) };
    }

    if (onReadingSnapshot) {
      const { cssVisualViewport } = await session.send('Page.getLayoutMetrics');
      const positioned = [...byBackend].filter(([id, node]) =>
        elements.get(id)?.nodeType === 1 && !node.hidden && (!node.ignored || node.clickable));
      for (let offset = 0; offset < positioned.length; offset += 64) {
        await Promise.all(positioned.slice(offset, offset + 64).map(async ([id, node]) => {
          const rectangle = await visibleRectangle(session, id, cssVisualViewport);
          if (rectangle) node.rectangle = rectangle;
        }));
      }
      await onReadingSnapshot(page);
    }

    return { nodes, tab: await probeTab(page, activeElement, maxTabs, expectedStop) };
  } finally {
    await evaluate('globalThis.hearStopObserving?.()').catch(() => undefined);
    await session.send('Runtime.releaseObjectGroup', { objectGroup }).catch(() => undefined);
  }
}

async function probeTab(
  page: Page, active: () => Promise<{ key: string; opaque: boolean } | null>,
  maxTabs: number, expectedStop: boolean,
): Promise<Snapshot['tab']> {
  const initial = await active();
  let trace = initial ? [initial.key] : [];
  let prefix: string[] | undefined;
  let opaqueStop = initial?.opaque ?? false;
  let idle = 0;
  const finish = (status: Snapshot['tab']['status'], presses: number, cycle: (string | null)[] = []) => ({
    status: opaqueStop ? 'limit' as const : status,
    order: [...new Set([...trace, ...(prefix ?? [])])],
    presses,
    cycle: opaqueStop ? [] : cycle,
  });

  for (let presses = 1; presses <= maxTabs; presses++) {
    await page.keyboard.press('Tab');
    const focused = await active();
    if (!focused) {
      if (trace.length && (!initial || prefix)) return finish('complete', presses);
      if (trace.length) {
        prefix = trace;
        trace = [];
      } else if (++idle >= 2) {
        return finish(expectedStop && !prefix ? 'trap' : 'complete', presses, expectedStop && !prefix ? [null] : []);
      }
      continue;
    }
    idle = 0;
    opaqueStop ||= focused.opaque;
    if (prefix?.includes(focused.key)) return finish('complete', presses);
    const previous = trace.lastIndexOf(focused.key);
    trace.push(focused.key);
    if (previous < 0) continue;
    const length = trace.length - 1 - previous;
    const start = previous - length;
    const cycle = trace.slice(previous, -1);
    if (start >= 0 && cycle.every((key, i) => trace[start + i] === key)) {
      return finish('trap', presses, cycle);
    }
  }
  return finish('limit', maxTabs);
}

/** Capture an existing Chromium page and leave it at the last observed focus stop. */
export async function capturePage(
  page: Page, options: CaptureOptions = {}, runningNetwork?: ReturnType<typeof watchNetwork>,
): Promise<Transcript> {
  const started = performance.now();
  const maxTabs = options.maxTabs ?? 200;
  if (!Number.isSafeInteger(maxTabs) || maxTabs < 1) throw new RangeError('maxTabs must be a positive integer.');
  const session = await page.context().newCDPSession(page);
  const network = runningNetwork ?? watchNetwork(page);
  try {
    const warnings = new Set<CaptureWarning>();
    const result = buildTranscript(await capture(page, session, maxTabs, options.onReadingSnapshot, warnings, network.state));
    if (warnings.size) result.warnings = [...warnings, ...(result.warnings ?? [])];
    result.durationMs = Math.round(performance.now() - started);
    return result;
  } finally {
    if (!runningNetwork) network.stop();
    await session.detach().catch(() => undefined);
  }
}
