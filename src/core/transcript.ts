import type { Announcement, ReadingContext, Snapshot, SnapshotNode, States, Transcript } from './types.ts';

const landmarks = new Set([
  'banner', 'complementary', 'contentinfo', 'form', 'main', 'navigation', 'region', 'search',
]);
const tables = new Set(['table', 'grid', 'treegrid']);
const cells = new Set(['cell', 'gridcell', 'rowheader', 'columnheader']);
const lists = new Set(['list', 'listbox', 'directory', 'menu', 'menubar']);
const items = new Set(['listitem', 'option', 'menuitem', 'menuitemcheckbox', 'menuitemradio']);
const composites = new Set(['tablist', 'menu', 'menubar', 'radiogroup', 'listbox', 'tree', 'grid', 'treegrid', 'toolbar']);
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

export function spokenState(
  role: string, key: keyof States, value: States[keyof States], hasSelectedOption = false,
): string | undefined {
  if (value === false && (key === 'readOnly' || key === 'required' || key === 'disabled'
    || key === 'invalid' || key === 'current' || (key === 'selected' && role === 'option' && !hasSelectedOption))) return undefined;
  return phraseForState(key, value);
}

/** Collapse whitespace and discard control and bidirectional formatting characters. */
export function cleanText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ')
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '').replace(/\s+/gu, ' ').trim();
}

export function roleLabel(role: string): string {
  return Object.hasOwn(labels, role) ? labels[role]! : role;
}

function landmarkPhrase({ role, name }: NonNullable<ReadingContext['landmark']>): string {
  return `in ${[name, roleLabel(role)].filter(Boolean).join(' ')} landmark`;
}

/** Keep the recorded speech, apart from a landmark both entries share. */
export function comparisonPhrase(entry: Announcement, other?: Announcement): string {
  const landmark = entry.context.landmark;
  if (!landmark || landmarks.has(entry.role) || landmark.role !== other?.context.landmark?.role
    || landmark.name !== other.context.landmark.name) return entry.phrase;
  const suffix = entry.description ? `, description ${entry.description}` : '';
  const context = `, ${landmarkPhrase(landmark)}`;
  return entry.phrase.endsWith(context + suffix)
    ? entry.phrase.slice(0, -(context.length + suffix.length)) + suffix : entry.phrase;
}

/** Render the speech approximation without Markdown or browser dependencies. */
export function formatAnnouncement(entry: Omit<Announcement, 'phrase'>, hasSelectedOption = false): string {
  const { role, name, description, states, level, context } = entry;
  const parts = [role === 'row' && context.table?.row ? `row ${context.table.row}` : roleLabel(role)];
  if (level !== undefined) parts.push(`level ${level}`);
  if (name) parts.push(name);
  else if (role === 'image' || role === 'img') parts.push('no description');
  else if (textOwners.has(role) || /^(textbox|searchbox|combobox|spinbutton|slider)$/.test(role)) parts.push('no name');

  for (const key of stateKeys) {
    const phrase = spokenState(role, key, states[key], hasSelectedOption);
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
    parts.push(landmarkPhrase(landmark));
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
  widget?: SnapshotNode;
  optionGroup?: SnapshotNode;
  labelFor?: string;
  ownsText?: boolean;
  hidden?: boolean;
}

interface Position {
  index: number;
}

interface TableColumns {
  occupied: Map<number, { until: number; group?: string }>;
  next: number;
}

function placeCell(node: SnapshotNode, row: SnapshotNode, rowIndex: number, columns: TableColumns): number {
  const span = node.columnSpan ?? 1;
  let column = node.column ?? columns.next;
  if (node.column === undefined) {
    for (let offset = 0; offset < span;) {
      const occupied = columns.occupied.get(column + offset);
      if (occupied && occupied.until > rowIndex && (!occupied.group || occupied.group === row.rowGroup)) {
        column += offset + 1;
        offset = 0;
      } else {
        offset++;
      }
    }
  }
  const until = node.rowSpan === 0 ? Infinity : rowIndex + (node.rowSpan ?? 1);
  for (let offset = 0; offset < span; offset++) {
    columns.occupied.set(column + offset, { until, ...(node.rowGroup && { group: node.rowGroup }) });
  }
  columns.next = column + span;
  return column;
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
  const tableColumns = new Map<string, TableColumns>();
  const itemPositions = new Map<string, Position>();
  const rowPositions = new Map<string, Position>();
  const cellPositions = new Map<string, number>();
  const columnHeaders = new Map<string, string>();
  const rowHeaders = new Map<string, string>();
  const selectedOptionGroups = new Set<string>();
  const widgetParents = new Map<string, string>();

  for (const node of snapshot.nodes) {
    const parent = node.parent === undefined ? undefined : scopes.get(node.parent);
    const scope: Scope = { ...parent };
    scopes.set(node.key, scope);
    if (node.hidden) scope.hidden = true;
    if (node.ignored || scope.hidden) continue;

    if (landmarks.has(node.role)) scope.landmark = node;
    if (composites.has(node.role)) {
      if (scope.widget) widgetParents.set(node.key, scope.widget.key);
      scope.widget = node;
    }
    if (node.role === 'listbox' || node.role === 'MenuListPopup') scope.optionGroup = node;
    if (node.role === 'option' && node.states?.selected && scope.optionGroup) selectedOptionGroups.add(scope.optionGroup.key);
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
      tableColumns.set(node.key, { occupied: new Map(), next: 1 });
      delete scope.row;
      delete scope.cell;
    }
    if (node.role === 'row' && scope.table) {
      scope.row = node;
      delete scope.cell;
      rowPositions.set(node.key, nextPosition(rowCounts, scope.table.key));
      tableColumns.get(scope.table.key)!.next = node.column ?? 1;
    }
    if (cells.has(node.role) && scope.row && scope.table) {
      scope.cell = node;
      const row = scope.row.row ?? rowPositions.get(scope.row.key)!.index;
      const column = placeCell(node, scope.row, row, tableColumns.get(scope.table.key)!);
      cellPositions.set(node.key, column);
      if (node.role === 'columnheader' && node.name) {
        for (let offset = 0; offset < (node.columnSpan ?? 1); offset++) {
          const key = `${scope.table.key}/${column + offset}`;
          if (!columnHeaders.has(key)) columnHeaders.set(key, node.name);
        }
      }
      if (node.role === 'rowheader' && node.name && !rowHeaders.has(scope.row.key)) {
        rowHeaders.set(scope.row.key, node.name);
      }
    }
    if (node.labelFor) scope.labelFor = node.labelFor;
    else if (node.key === scope.labelFor) delete scope.labelFor;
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
      const column = scope.cell && cellPositions.get(scope.cell.key);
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
      ...(exposed && node.role === 'StaticText' && scope.labelFor && { labelFor: scope.labelFor }),
      ...(exposed && (scope.list || scope.table) && { collection: {
        ...(scope.list && { list: scope.list.key }),
        ...(scope.item && { item: scope.item.key }),
        ...(scope.table && { table: scope.table.key }),
        ...(scope.row && { row: scope.row.key, ...(scope.row.row !== undefined && { explicitRow: true }) }),
      } }),
      ...(node.rectangle && { rectangle: node.rectangle }),
      ...(exposed && node.hint && { hint: cleanText(node.hint) }),
      ...(exposed && node.level !== undefined && { level: node.level }),
    };
    const entry = { ...value, phrase: formatAnnouncement(value,
      Boolean(scope.optionGroup && selectedOptionGroups.has(scope.optionGroup.key))) };
    entries.set(node.key, entry);
    return entry;
  }

  const readingNodes = new Set<string>();
  const firstChildEntry = new Map<string, SnapshotNode>();
  const textTargets = new Map<string, SnapshotNode>();
  for (let index = snapshot.nodes.length - 1; index >= 0; index--) {
    const node = snapshot.nodes[index]!;
    const scope = scopes.get(node.key);
    if (node.keyboardOnly || scope?.hidden) continue;
    const child = firstChildEntry.get(node.key);
    const plainGeneric = node.role === 'generic' && !cleanText(node.name) && !node.focusable
      && !node.description && !Object.keys(node.states ?? {}).length;
    const childSpeaks = child?.role === 'StaticText' || ((child?.role === 'image' || child?.role === 'img')
      && Boolean(child.name || child.description));
    const speaks = !node.ignored && !wrappers.has(node.role)
      && (!plainGeneric || (node.clickable && !childSpeaks))
      && (node.role !== 'group' || node.name || node.focusable)
      && (node.role !== 'StaticText' || (cleanText(node.name) && !scope?.ownsText));
    if (speaks) readingNodes.add(node.key);
    if (plainGeneric && !node.ignored && node.clickable && child?.role === 'StaticText') textTargets.set(child.key, node);
    const first = speaks ? node : child;
    if (node.parent !== undefined && first) firstChildEntry.set(node.parent, first);
  }
  const targetEntries = new Map<string, Announcement>();
  const reading = snapshot.nodes.filter(node => readingNodes.has(node.key)).map(node => {
    const entry = announcement(node);
    const target = textTargets.get(node.key);
    if (!target) return entry;
    // The text also identifies the click target for the separate Tab observation.
    const targetEntry = { ...entry, key: target.key, identity: target.identity,
      ...(target.rectangle && { rectangle: target.rectangle }), ...(target.hint && { hint: cleanText(target.hint) }) };
    targetEntries.set(target.key, targetEntry);
    return targetEntry;
  });

  const reached = new Set(snapshot.tab.order);
  const reachedRadios = new Set(snapshot.tab.order.map(key => nodes.get(key)?.radioGroup));
  const reachedWidgets = new Set<string>();
  for (const stop of reached) {
    let widget = scopes.get(stop)?.widget?.key;
    while (widget !== undefined && !reachedWidgets.has(widget)) {
      reachedWidgets.add(widget);
      widget = widgetParents.get(widget);
    }
  }
  const skipped = snapshot.tab.status === 'limit' ? [] : snapshot.nodes.filter(node =>
    node.clickable && !reached.has(node.key) && !scopes.get(node.key)?.hidden
    && (!node.radioGroup || !reachedRadios.has(node.radioGroup)));
  const widgetMembers = snapshot.tab.status === 'limit' ? [] : snapshot.nodes.filter(node => {
    const scope = scopes.get(node.key);
    return scope?.widget && reachedWidgets.has(scope.widget.key) && !scope.hidden && !reached.has(node.key)
      && (node.clickable || node.focusable || node.role === 'gridcell' || node.role === 'row');
  });
  const reachable = new Set(widgetMembers);
  const blocked: SnapshotNode = { key: 'document-boundary', identity: {}, role: 'document', name: '' };
  const fromKeys = (keys: (string | null)[]) => keys.flatMap(key => {
    const node = key === null ? blocked : nodes.get(key);
    return node ? [announcement(node)] : [];
  });
  return {
    reading,
    tab: {
      entries: fromKeys(snapshot.tab.order),
      unreachable: skipped.filter(node => !reachable.has(node)).map(node => targetEntries.get(node.key) ?? announcement(node)),
      ...(widgetMembers.length > 0 && { widgetMembers: widgetMembers.map(announcement) }),
      status: snapshot.tab.status,
      cycle: fromKeys(snapshot.tab.cycle),
      presses: snapshot.tab.presses,
    },
    ...(snapshot.nodes.some(node => !node.hidden && !node.ignored && composites.has(node.role))
      && { warnings: ['composite-keyboard'] }),
  };
}
