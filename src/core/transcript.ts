import type { Announcement, ReadingContext, Snapshot, SnapshotNode, States, Transcript } from './types.ts';

const landmarks = new Set([
  'banner', 'complementary', 'contentinfo', 'form', 'main', 'navigation', 'region', 'search',
]);
const tables = new Set(['table', 'grid', 'treegrid']);
const cells = new Set(['cell', 'gridcell', 'rowheader', 'columnheader']);
const lists = new Set(['list', 'listbox', 'directory', 'menu', 'menubar']);
const items = new Set(['listitem', 'option', 'menuitem', 'menuitemcheckbox', 'menuitemradio']);
const wrappers = new Set([
  'RootWebArea', 'WebArea', 'none', 'presentation', 'InlineTextBox', 'LineBreak', 'ListMarker',
  'paragraph', 'LabelText', 'strong', 'emphasis', 'mark', 'contentDeletion', 'contentInsertion',
  'LayoutTable', 'LayoutTableRow', 'LayoutTableCell', 'rowgroup',
]);
const textOwners = new Set([
  'button', 'togglebutton', 'link', 'heading', 'checkbox', 'radio', 'switch', 'option',
  'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'columnheader', 'rowheader',
]);
const labels: Record<string, string> = {
  StaticText: 'text', image: 'image', img: 'image', textbox: 'text box',
  searchbox: 'search box', listitem: 'list item', columnheader: 'column header',
  rowheader: 'row header', contentinfo: 'content information', generic: 'generic element',
  checkbox: 'check box', combobox: 'combo box', togglebutton: 'toggle button',
  spinbutton: 'spin button', Iframe: 'frame', unannounced: 'unannounced focus stop',
};
export const stateKeys = ['checked', 'pressed', 'selected', 'readOnly', 'expanded', 'disabled',
  'required', 'invalid', 'current'] as const satisfies readonly (keyof States)[];

export function phraseForState(key: keyof States, value: States[keyof States]): string | undefined {
  if (value === undefined) return undefined;
  if (key === 'checked') return value === 'mixed' ? 'partly checked' : value ? 'checked' : 'not checked';
  if (key === 'pressed') return value === 'mixed' ? 'partly pressed' : value ? 'pressed' : 'not pressed';
  if (key === 'selected') return value ? 'selected' : 'not selected';
  if (key === 'readOnly') return value ? 'read only' : 'editable';
  if (key === 'expanded') return value ? 'expanded' : 'collapsed';
  if (key === 'disabled') return value ? 'disabled' : 'enabled';
  if (key === 'required') return value ? 'required' : 'optional';
  if (key === 'invalid') return typeof value === 'string' ? `invalid, ${value}` : value ? 'invalid' : 'valid';
  return typeof value === 'string' ? `current ${value}` : value ? 'current' : 'not current';
}

/** Collapse whitespace and discard control and bidirectional formatting characters. */
export function cleanText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ')
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '').replace(/\s+/gu, ' ').trim();
}

export function roleLabel(role: string): string {
  return Object.hasOwn(labels, role) ? labels[role]! : role;
}

/** Render the speech approximation without Markdown or browser dependencies. */
export function formatAnnouncement(entry: Omit<Announcement, 'phrase'>): string {
  const { role, name, description, states, level, context } = entry;
  const parts = [role === 'row' && context.table?.row ? `row ${context.table.row}` : roleLabel(role)];
  if (level !== undefined) parts.push(`level ${level}`);
  if (name) parts.push(name);
  else if (role === 'image' || role === 'img') parts.push('no description');
  else if (textOwners.has(role) || /^(textbox|searchbox|combobox|spinbutton|slider)$/.test(role)) parts.push('no name');

  for (const key of stateKeys) {
    const phrase = phraseForState(key, states[key]);
    if (phrase) parts.push(phrase);
  }
  const list = context.list;
  if (list) {
    const size = `${list.size} ${list.size === 1 ? 'item' : 'items'}`;
    parts.push(list.position === undefined ? size : `item ${list.position} of ${list.size}`);
  }
  const table = context.table;
  if (table) {
    if (table.row !== undefined && role !== 'row') parts.push(`row ${table.row}`);
    if (table.column !== undefined) parts.push(`column ${table.column}`);
    if (table.columnHeader) parts.push(`column heading ${table.columnHeader}`);
    if (table.rowHeader) parts.push(`row heading ${table.rowHeader}`);
    if (table.name && !tables.has(role)) parts.push(`in table ${table.name}`);
  }
  const landmark = context.landmark;
  if (landmark && !landmarks.has(role)) {
    parts.push(`in ${[landmark.name, roleLabel(landmark.role)].filter(Boolean).join(' ')} landmark`);
  }
  if (description) parts.push(`description ${description}`);
  return parts.join(', ');
}

interface Scope {
  landmark?: SnapshotNode;
  list?: SnapshotNode;
  item?: SnapshotNode;
  table?: SnapshotNode;
  row?: SnapshotNode;
  cell?: SnapshotNode;
  ownsText?: boolean;
  hidden?: boolean;
}

interface Position {
  index: number;
}

function nextPosition(counts: Map<string, number>, key: string): Position {
  const index = (counts.get(key) ?? 0) + 1;
  counts.set(key, index);
  return { index };
}

/** Convert a normalized accessibility tree and real Tab observations to speech entries. */
export function buildTranscript(snapshot: Snapshot): Transcript {
  const nodes = new Map(snapshot.nodes.map(node => [node.key, node]));
  const scopes = new Map<string, Scope>();
  const listSizes = new Map<string, number>();
  const rowCounts = new Map<string, number>();
  const columnCounts = new Map<string, number>();
  const itemPositions = new Map<string, Position>();
  const rowPositions = new Map<string, Position>();
  const cellPositions = new Map<string, Position>();
  const columnHeaders = new Map<string, string>();
  const rowHeaders = new Map<string, string>();

  for (const node of snapshot.nodes) {
    const parent = node.parent === undefined ? undefined : scopes.get(node.parent);
    const scope: Scope = { ...parent };
    scopes.set(node.key, scope);
    if (node.hidden) scope.hidden = true;
    if (node.ignored || scope.hidden) continue;

    if (landmarks.has(node.role)) scope.landmark = node;
    if (lists.has(node.role)) {
      scope.list = node;
      delete scope.item;
    }
    if (items.has(node.role) && scope.list) {
      scope.item = node;
      itemPositions.set(node.key, nextPosition(listSizes, scope.list.key));
    }
    if (tables.has(node.role)) {
      scope.table = node;
      delete scope.row;
      delete scope.cell;
    }
    if (node.role === 'row' && scope.table) {
      scope.row = node;
      delete scope.cell;
      rowPositions.set(node.key, nextPosition(rowCounts, scope.table.key));
    }
    if (cells.has(node.role) && scope.row && scope.table) {
      scope.cell = node;
      const position = nextPosition(columnCounts, scope.row.key);
      cellPositions.set(node.key, position);
      if (node.role === 'columnheader' && node.name) {
        const key = `${scope.table.key}/${node.column ?? position.index}`;
        if (!columnHeaders.has(key)) columnHeaders.set(key, node.name);
      }
      if (node.role === 'rowheader' && node.name && !rowHeaders.has(scope.row.key)) {
        rowHeaders.set(scope.row.key, node.name);
      }
    }
    if (textOwners.has(node.role) && node.name) scope.ownsText = true;
  }

  const entries = new Map<string, Announcement>();
  function announcement(node: SnapshotNode): Announcement {
    const cached = entries.get(node.key);
    if (cached) return cached;
    const scope = scopes.get(node.key) ?? {};
    const context: ReadingContext = {};
    if (scope.landmark) {
      context.landmark = { role: scope.landmark.role, name: scope.landmark.name };
    }
    if (scope.list) {
      const position = scope.item && itemPositions.get(scope.item.key)?.index;
      context.list = { size: listSizes.get(scope.list.key) ?? 0, ...(position && { position }) };
    }
    if (scope.table) {
      const row = scope.row && (scope.row.row ?? rowPositions.get(scope.row.key)?.index);
      const column = scope.cell && (scope.cell.column ?? cellPositions.get(scope.cell.key)?.index);
      const rowHeader = scope.row && rowHeaders.get(scope.row.key);
      const columnHeader = column && columnHeaders.get(`${scope.table.key}/${column}`);
      context.table = {
        name: scope.table.name, ...(row && { row }), ...(column && { column }),
        ...(rowHeader && scope.cell?.role !== 'rowheader' && { rowHeader }),
        ...(columnHeader && scope.cell?.role !== 'columnheader' && { columnHeader }),
      };
    }
    const exposed = !scope.hidden && !node.ignored;
    const description = exposed && node.description ? cleanText(node.description) : '';
    const value: Omit<Announcement, 'phrase'> = {
      key: node.key, identity: node.identity,
      role: exposed ? node.role : 'unannounced',
      name: exposed ? cleanText(node.name) : '',
      ...(description && { description }),
      states: exposed ? node.states ?? {} : {}, context: exposed ? context : {},
      ...(node.rectangle && { rectangle: node.rectangle }),
      ...(exposed && node.hint && { hint: cleanText(node.hint) }),
      ...(exposed && node.level !== undefined && { level: node.level }),
    };
    const entry = { ...value, phrase: formatAnnouncement(value) };
    entries.set(node.key, entry);
    return entry;
  }

  const reading = snapshot.nodes.filter(node => {
    const scope = scopes.get(node.key);
    return !node.keyboardOnly && !node.ignored && !scope?.hidden && !wrappers.has(node.role)
      && (node.role !== 'generic' || node.name || node.focusable || node.clickable)
      && (node.role !== 'group' || node.name || node.focusable)
      && (node.role !== 'StaticText' || (node.name && !scope?.ownsText));
  }).map(announcement);

  const reached = new Set(snapshot.tab.order);
  const reachedRadios = new Set(snapshot.tab.order.map(key => nodes.get(key)?.radioGroup));
  const blocked: SnapshotNode = { key: 'document-boundary', identity: {}, role: 'document', name: '' };
  const fromKeys = (keys: (string | null)[]) => keys.flatMap(key => {
    const node = key === null ? blocked : nodes.get(key);
    return node ? [announcement(node)] : [];
  });
  return {
    reading,
    tab: {
      entries: fromKeys(snapshot.tab.order),
      unreachable: snapshot.tab.status === 'limit' ? [] : snapshot.nodes.filter(node =>
        node.clickable && !reached.has(node.key) && !scopes.get(node.key)?.hidden
        && (!node.radioGroup || !reachedRadios.has(node.radioGroup)),
      ).map(announcement),
      status: snapshot.tab.status,
      cycle: fromKeys(snapshot.tab.cycle),
      presses: snapshot.tab.presses,
    },
  };
}
