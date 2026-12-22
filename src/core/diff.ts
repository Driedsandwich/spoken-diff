import { phraseForState, roleLabel, stateKeys } from './transcript.ts';
import type { Announcement, Change, ComparisonWarning, ReadingContext, Transcript } from './types.ts';

interface Pair {
  before: number;
  after: number;
}

type Key = (entry: Announcement) => string | undefined;
const location = ({ landmark, table }: ReadingContext) => [landmark?.role, landmark?.name, table?.name];
const controlKey: Key = entry => entry.identity.controlName
  && JSON.stringify([entry.role, entry.identity.controlName, ...location(entry.context)]);
const authorId: Key = entry => entry.identity.id;
const nameKey: Key = entry => entry.name || undefined;
const semantic: Key = entry => entry.name ? JSON.stringify([entry.role, entry.name]) : undefined;
const tagAndName: Key = entry => entry.name && entry.identity.tag
  ? JSON.stringify([entry.identity.tag, entry.name]) : undefined;
const exact: Key = entry => JSON.stringify([
  entry.role, entry.name, entry.description, entry.level, entry.hint,
  ...location(entry.context), ...stateKeys.map(state => entry.states[state]),
]);
const contextualName: Key = entry => entry.name && (entry.context.landmark || entry.context.table)
  ? JSON.stringify([entry.name, ...location(entry.context)]) : undefined;

function collectionOwner(entry: Announcement): string | undefined {
  return entry.collection?.item ?? entry.collection?.row;
}

function collectionContents(entries: Announcement[]): Map<string, string[]> {
  const contents = new Map<string, string[]>();
  for (const entry of entries) {
    const owner = collectionOwner(entry);
    if (!owner || owner === entry.key || !entry.name) continue;
    const names = contents.get(owner) ?? [];
    names.push(entry.name);
    contents.set(owner, names);
  }
  return contents;
}

function indexBy(entries: Announcement[], matched: ReadonlySet<number>, key: Key): Map<string, number[]> {
  const index = new Map<string, number[]>();
  entries.forEach((entry, position) => {
    if (matched.has(position)) return;
    const value = key(entry);
    if (!value) return;
    const group = index.get(value);
    if (group) group.push(position);
    else index.set(value, [position]);
  });
  return index;
}

/** An ID supports a match only when corroborated and neither entry has a stronger match elsewhere. */
function supportedIds(before: Announcement[], after: Announcement[]) {
  const none = new Set<number>();
  const contextualRoleName: Key = entry => entry.name && JSON.stringify([entry.role, entry.name, ...location(entry.context)]);
  const hints = [tagAndName, semantic, contextualRoleName, exact, controlKey];
  const keys = hints.map(key => ({ key, left: indexBy(before, none, key), right: indexBy(after, none, key) }));
  function stronger(entry: Announcement, other: Announcement, side: 'left' | 'right'): boolean {
    let best = -1;
    let paired = -1;
    keys.forEach(({ key, left, right }, index) => {
      const value = key(entry);
      if (!value) return;
      if (value === key(other)) paired = index;
      const candidates = side === 'left' ? right : left;
      if (candidates.get(value)?.length === 1) best = index;
    });
    return best > paired;
  }
  return (left: Announcement, right: Announcement) =>
    (left.role === right.role || Boolean(left.name && left.name === right.name))
    && !stronger(left, right, 'left') && !stronger(right, left, 'right');
}

export function align(before: Announcement[], after: Announcement[], onConflict?: () => void): Pair[] {
  const pairs: Pair[] = [];
  const usedBefore = new Set<number>();
  const usedAfter = new Set<number>();
  function match(key: Key, allow: (left: Announcement, right: Announcement) => boolean = () => true,
    repeated: boolean | 'same-role-per-side' = false, afterKey = key): void {
    const left = indexBy(before, usedBefore, key);
    const right = indexBy(after, usedAfter, afterKey);
    for (const [value, from] of left) {
      const to = right.get(value);
      if (!to || (!repeated && (from.length !== 1 || to.length !== 1))) continue;
      if (repeated === 'same-role-per-side'
        && (!from.every(position => before[position]!.role === before[from[0]!]!.role)
          || !to.every(position => after[position]!.role === after[to[0]!]!.role))) continue;
      for (let i = 0; i < Math.min(from.length, to.length); i++) {
        const a = from[i]!;
        const b = to[i]!;
        if (!allow(before[a]!, after[b]!)) continue;
        pairs.push({ before: a, after: b });
        usedBefore.add(a);
        usedAfter.add(b);
      }
    }
  }

  const contentKey = (contents: Map<string, string[]>): Key => entry => {
    const names = contents.get(entry.key);
    return names && JSON.stringify([entry.role, ...location(entry.context), names]);
  };
  const rowHeader: Key = entry => entry.role === 'row' && entry.context.table?.rowHeader
    ? JSON.stringify([...location(entry.context), entry.context.table.rowHeader]) : undefined;
  match(controlKey);
  match(rowHeader);
  match(contentKey(collectionContents(before)), undefined, false, contentKey(collectionContents(after)));
  match(authorId, supportedIds(before, after));
  match(exact);
  const matchedOwners = new Map(pairs.flatMap(pair => {
    const left = before[pair.before]!;
    const right = after[pair.after]!;
    return collectionOwner(left) === left.key && collectionOwner(right) === right.key
      ? [[right.key, left.key] as const] : [];
  }));
  if (matchedOwners.size) {
    const withinOwner = (entry: Announcement, owner: string | undefined) =>
      owner && JSON.stringify([owner, exact(entry)]);
    match(entry => withinOwner(entry, collectionOwner(entry)), undefined, true, entry =>
      withinOwner(entry, matchedOwners.get(collectionOwner(entry) ?? '')));
  }
  const rolesBefore = indexBy(before, usedBefore, semantic);
  const rolesAfter = indexBy(after, usedAfter, semantic);
  const uniqueRoleMatch = (entry: Announcement) => {
    const key = semantic(entry);
    return key !== undefined && rolesBefore.get(key)?.length === 1 && rolesAfter.get(key)?.length === 1;
  };
  const hintKey: Key = entry => entry.hint || undefined;
  const complementaryHint = (left: Announcement, right: Announcement) => !uniqueRoleMatch(left) && !uniqueRoleMatch(right);
  match(nameKey, complementaryHint, false, hintKey);
  match(hintKey, complementaryHint, false, nameKey);
  match(contextualName, (left, right) => {
    if (left.role === right.role || (!uniqueRoleMatch(left) && !uniqueRoleMatch(right))) return true;
    onConflict?.();
    return false;
  });
  match(entry => entry.identity.path && JSON.stringify([entry.identity.path, exact(entry)]));
  match(exact, () => true, true);
  match(semantic);
  match(entry => entry.identity.path && JSON.stringify([entry.identity.path, entry.role, entry.name]));
  match(semantic, () => true, true);
  match(tagAndName);
  match(nameKey);
  match(contextualName, () => true, 'same-role-per-side');
  match(nameKey, () => true, 'same-role-per-side');
  match(entry => entry.identity.path, (left, right) =>
    left.role === right.role || left.name === right.name || !left.name || !right.name);
  // AX-only nodes lack DOM coordinates. Match indistinguishable entries in order.
  match(entry => JSON.stringify([entry.role, entry.name, entry.level]), () => true, true);
  return pairs.sort((a, b) => a.before - b.before);
}

/** Find one longest increasing subsequence of unique after-indices in O(n log n). */
function unchangedOrder(pairs: Pair[]): Set<number> {
  const tails: number[] = [];
  const previous: number[] = [];
  pairs.forEach((pair, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (pairs[tails[middle]!]!.after < pair.after) low = middle + 1;
      else high = middle;
    }
    previous[index] = low > 0 ? tails[low - 1]! : -1;
    tails[low] = index;
  });
  const kept = new Set<number>();
  for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index]!) kept.add(index);
  return kept;
}

function orderBySpeech(pairs: Pair[], before: Announcement[], after: Announcement[]): Pair[] {
  const destinations = new Map<string, number[]>();
  for (const pair of pairs) {
    const phrase = before[pair.before]!.phrase;
    if (phrase !== after[pair.after]!.phrase) continue;
    const positions = destinations.get(phrase);
    if (positions) positions.push(pair.after);
    else destinations.set(phrase, [pair.after]);
  }
  for (const positions of destinations.values()) positions.sort((a, b) => b - a);
  // Exchanging equivalent utterances preserves what is heard even when their element IDs change places.
  return pairs.map(pair => {
    const phrase = before[pair.before]!.phrase;
    if (phrase !== after[pair.after]!.phrase) return pair;
    return { before: pair.before, after: destinations.get(phrase)!.pop()! };
  });
}

function subject(entry: Announcement): string {
  return entry.name ? `“${entry.name}”` : `the unnamed ${roleLabel(entry.role)}`;
}

function contextKey(context: ReadingContext): (string | number | undefined)[] {
  return [
    context.landmark?.role, context.landmark?.name, context.table?.name, context.table?.column, context.table?.rowHeader,
    context.table?.columnHeader,
  ];
}

function pairedKeys(before: Announcement[], after: Announcement[], pairs: Pair[]): Map<string, string> {
  return new Map(pairs.map(pair => [before[pair.before]!.key, after[pair.after]!.key]));
}

function readingMoves(pairs: Pair[], before: Announcement[], after: Announcement[], keys: Map<string, string>): Set<number> {
  const groups = new Map<string, { indices: number[]; pairs: Pair[] }>();
  pairs.forEach((pair, index) => {
    const left = before[pair.before]!;
    const right = after[pair.after]!;
    const owner = collectionOwner(left);
    const container = left.collection?.item ? left.collection.list : left.collection?.table;
    const rightContainer = right.collection?.item ? right.collection.list : right.collection?.table;
    const groupKey = owner && keys.get(owner) === collectionOwner(right)
      ? owner !== left.key ? owner : container && keys.get(container) === rightContainer ? container : ''
      : '';
    const group = groups.get(groupKey) ?? { indices: [], pairs: [] };
    group.indices.push(index);
    group.pairs.push(pair);
    groups.set(groupKey, group);
  });
  const moved = new Set<number>();
  for (const { indices, pairs } of groups.values()) {
    const kept = unchangedOrder(orderBySpeech(pairs, before, after));
    indices.forEach((index, i) => { if (!kept.has(i)) moved.add(index); });
  }
  return moved;
}

function compareSequence(
  before: Announcement[], after: Announcement[], sequence: Change['sequence'], pairs: Pair[],
  readingKeys: Map<string, string>, beforeStops: ReadonlySet<string>, afterStops: ReadonlySet<string>,
): Change[] {
  const changes: Change[] = [];
  const moves = sequence === 'reading' ? readingMoves(pairs, before, after, readingKeys) : undefined;
  const kept = moves ? undefined : unchangedOrder(orderBySpeech(pairs, before, after));
  const usedBefore = new Set(pairs.map(pair => pair.before));
  const usedAfter = new Set(pairs.map(pair => pair.after));
  const order = sequence === 'tab' ? 'Tab order' : 'reading order';
  const usedKeys = (entries: Announcement[], used: Set<number>) => new Set([...used].map(index => entries[index]!.key));
  const matchedLeft = usedKeys(before, usedBefore);
  const matchedRight = usedKeys(after, usedAfter);
  const leftContents = collectionContents(before);
  const rightContents = collectionContents(after);
  const beforeByKey = new Map(before.map(entry => [entry.key, entry]));
  const afterByKey = new Map(after.map(entry => [entry.key, entry]));
  const renamedBefore = new Set<string>();
  const renamedAfter = new Set<string>();
  for (const [left, right] of readingKeys) {
    if (beforeByKey.get(left)?.name !== afterByKey.get(right)?.name) {
      renamedBefore.add(left);
      renamedAfter.add(right);
    }
  }
  const label = (entry: Announcement, contents: Map<string, string[]>) => {
    const text = contents.get(entry.key)?.[0];
    return !entry.name && text ? `The ${roleLabel(entry.role)} “${text}”` : subject(entry);
  };
  const coveredByOwner = (entry: Announcement, matched: Set<string>, stops: ReadonlySet<string>) => {
    const owner = collectionOwner(entry);
    return sequence === 'reading' && owner && owner !== entry.key && !matched.has(owner) && !stops.has(entry.key);
  };
  const coveredByLabel = (entry: Announcement, matched: Set<string>, renamed: Set<string>) =>
    entry.labelFor && (!matched.has(entry.labelFor) || renamed.has(entry.labelFor));

  // A control replaced by a generic wrapper is still heard as the text directly inside it.
  const wrapperText = (pair: Pair): number | undefined => {
    const left = before[pair.before]!;
    const right = after[pair.after]!;
    const next = after[pair.after + 1];
    return sequence === 'reading' && left.name && !right.name && right.role === 'generic'
      && next?.role === 'StaticText' && next.name === left.name && !usedAfter.has(pair.after + 1) ? pair.after + 1 : undefined;
  };
  const stillHeard = new Set(pairs.map(wrapperText).filter(index => index !== undefined));

  pairs.forEach((pair, index) => {
    const left = before[pair.before]!;
    const right = after[pair.after]!;
    const add = (kind: Change['kind'], severity: Change['severity'], sentence: string) =>
      changes.push({ kind, severity, sequence, sentence, before: left, after: right });

    const duplicatesRename = left.labelFor && right.labelFor && readingKeys.get(left.labelFor) === right.labelFor
      && renamedBefore.has(left.labelFor);
    if (left.name !== right.name && !duplicatesRename) {
      if (wrapperText(pair) !== undefined) { /* The role change below reports it. */ }
      else if (!right.name) add('name lost', 'high', `${subject(left)} is now announced without a name.`);
      else if (!left.name) add('name gained', 'info', `${subject(left)} is now named ${subject(right)}.`);
      else add('name changed', 'medium', `${subject(left)} is now announced as ${subject(right)}.`);
    }
    if (left.description && !right.description) {
      add('description lost', 'medium', `${subject(left)} loses its description “${left.description}”.`);
    } else if (right.description && !left.description) {
      add('description gained', 'info', `${subject(right)} gains the description “${right.description}”.`);
    } else if (left.description !== right.description) {
      add('description changed', 'medium', `${subject(right)} has a different description.`);
    }
    if (left.role !== right.role) {
      add('role changed', 'high', `${subject(left)} is now announced as ${roleLabel(right.role)} instead of ${roleLabel(left.role)}.`);
    }
    if (left.role === 'heading' && right.role === 'heading' && left.level !== right.level) {
      add('heading level changed', 'medium',
        `${subject(right)} changes from ${left.level ? `heading level ${left.level}` : 'an unspecified heading level'} to ${right.level ? `heading level ${right.level}` : 'an unspecified heading level'}.`);
    }
    if (moves?.has(index) ?? !kept?.has(index)) {
      add('order moved', 'medium', `${label(right, rightContents)} is heard in a different position relative to other entries in ${order}.`);
    }
    const states = stateKeys.filter(key => left.states[key] !== right.states[key]);
    if (states.length) {
      const descriptions = states.map(key =>
        `${phraseForState(key, left.states[key]) ?? `no ${key === 'readOnly' ? 'read-only' : key} announcement`} to ${phraseForState(key, right.states[key]) ?? `no ${key === 'readOnly' ? 'read-only' : key} announcement`}`
      );
      add('state changed', 'medium', `${subject(right)} changes from ${descriptions.join(' and from ')}.`);
    }
    const leftContext = contextKey(left.context);
    const sameList = left.collection?.list !== undefined && readingKeys.get(left.collection.list) === right.collection?.list;
    const sameItem = sameList && left.collection?.item !== undefined && readingKeys.get(left.collection.item) === right.collection?.item;
    const sameRow = left.collection?.row !== undefined && readingKeys.get(left.collection.row) === right.collection?.row;
    const sizeBefore = left.context.list?.size;
    const sizeAfter = right.context.list?.size;
    if (sameList && left.collection?.list === left.key && sizeBefore !== sizeAfter) {
      add('context changed', 'medium', `The ${roleLabel(right.role)} size changes from ${sizeBefore} to ${sizeAfter} items.`);
    }
    if (contextKey(right.context).some((value, i) => value !== leftContext[i])
      || (!sameList && (sizeBefore !== sizeAfter || Boolean(left.context.list) !== Boolean(right.context.list)))
      || (!sameItem && left.context.list?.position !== right.context.list?.position)
      || ((!sameRow || left.collection?.explicitRow || right.collection?.explicitRow)
        && left.context.table?.row !== right.context.table?.row)) {
      add('context changed', 'medium', `${subject(right)} is now heard with different landmark, list, or table context.`);
    }
  });

  before.forEach((entry, index) => {
    if (!usedBefore.has(index) && !coveredByOwner(entry, matchedLeft, beforeStops)
      && !coveredByLabel(entry, matchedLeft, renamedBefore)) {
      changes.push({ kind: 'item vanished', severity: sequence === 'tab' ? 'high' : 'medium', sequence,
        before: entry, sentence: `${label(entry, leftContents)} is no longer heard in ${order}.` });
    }
  });
  after.forEach((entry, index) => {
    if (!usedAfter.has(index) && !stillHeard.has(index) && !coveredByOwner(entry, matchedRight, afterStops)
      && !coveredByLabel(entry, matchedRight, renamedAfter)) {
      changes.push({ kind: 'item new', severity: 'info', sequence,
        after: entry, sentence: `${label(entry, rightContents)} is now heard in ${order}.` });
    }
  });
  return changes;
}

function hasAmbiguousReplacement(changes: Change[]): boolean {
  const vanished = new Set(changes.flatMap(change => {
    const entry = change.before;
    return change.kind === 'item vanished' && entry?.identity.path && !entry.identity.id
      ? [JSON.stringify([change.sequence, entry.identity.path])] : [];
  }));
  return changes.some(change => change.kind === 'item new' && change.after?.identity.path && !change.after.identity.id
    && vanished.has(JSON.stringify([change.sequence, change.after.identity.path])));
}

function hasStableIdentity(before: Announcement[], after: Announcement[]) {
  const unpaired = new Set<number>();
  const indexes = [authorId, controlKey].map(key => ({
    key, before: indexBy(before, unpaired, key), after: indexBy(after, unpaired, key),
  }));
  const allowId = supportedIds(before, after);
  return (left: Announcement, right: Announcement) => indexes.some(index => {
    const key = index.key(left);
    return key !== undefined && key === index.key(right)
      && (index.key !== authorId || allowId(left, right))
      && index.before.get(key)?.length === 1 && index.after.get(key)?.length === 1;
  });
}

function repeatedCountChanged(before: Announcement[], after: Announcement[]): boolean {
  const unpaired = new Set<number>();
  const unkeyedSpeech: Key = entry => authorId(entry) || controlKey(entry) ? undefined : entry.phrase;
  const left = indexBy(before, unpaired, unkeyedSpeech);
  const right = indexBy(after, unpaired, unkeyedSpeech);
  for (const [phrase, entries] of left) {
    const other = right.get(phrase);
    if (other && entries.length !== other.length) return true;
  }
  return false;
}

/** Report changes in speech, relative reading and Tab order, and observed keyboard access. */
export function diff(before: Transcript, after: Transcript): Change[] {
  return analyzeDiff(before, after).changes;
}

/** Include alignment warnings alongside the same findings returned by diff. */
export function analyzeDiff(before: Transcript, after: Transcript): { changes: Change[]; warnings: ComparisonWarning[] } {
  const warnings = new Set<ComparisonWarning>();
  const onConflict = () => warnings.add('competing-matches');
  const readingPairs = align(before.reading, after.reading, onConflict);
  const readingKeys = pairedKeys(before.reading, after.reading, readingPairs);
  const beforeStops = new Set(before.tab.entries.map(entry => entry.key));
  const afterStops = new Set(after.tab.entries.map(entry => entry.key));
  const reading = compareSequence(before.reading, after.reading, 'reading', readingPairs, readingKeys, beforeStops, afterStops);
  const changes = [...reading];
  if (repeatedCountChanged(before.reading, after.reading)) warnings.add('repeated-announcement-count');

  if (before.tab.status !== 'limit' && after.tab.status !== 'limit') {
    if (repeatedCountChanged(before.tab.entries, after.tab.entries)) warnings.add('repeated-announcement-count');
    const reachable = [...after.tab.entries, ...(after.tab.widgetMembers ?? [])];
    const candidates = [...reachable, ...after.tab.unreachable];
    const sameTarget = hasStableIdentity([...before.tab.entries, ...before.tab.unreachable], candidates);
    const speechKey = (entry: Announcement) => JSON.stringify([entry.phrase, entry.hint]);
    const reachedSpeech = new Set(reachable.map(speechKey));
    const lostFocus = new Set<string>();
    const widgetFocus = new Set<string>();
    for (const pair of align(before.tab.entries, candidates, onConflict)) {
      if (pair.after < after.tab.entries.length) continue;
      const left = before.tab.entries[pair.before]!;
      const right = candidates[pair.after]!;
      if (pair.after < reachable.length) {
        widgetFocus.add(left.key);
        continue;
      }
      if (reachedSpeech.has(speechKey(right)) && !sameTarget(left, right)) {
        warnings.add('ambiguous-focus');
        continue;
      }
      lostFocus.add(left.key);
      changes.push({ kind: 'now unreachable by keyboard', severity: 'high', sequence: 'tab',
        before: left, after: right, sentence: `Tab used to reach ${subject(left)}, but no longer reaches this click target.` });
    }
    const signature = (change: Change) =>
      JSON.stringify([change.kind, change.before?.key, change.after?.key]);
    const readingSignatures = new Set(reading.map(signature));
    const lostReading = new Map(reading.flatMap(change =>
      change.kind === 'item vanished' && change.before ? [[change.before.key, change] as const] : []));
    const tabPairs = align(before.tab.entries, after.tab.entries, onConflict);
    for (const change of compareSequence(before.tab.entries, after.tab.entries, 'tab', tabPairs, readingKeys, beforeStops, afterStops)) {
      if (change.kind === 'item vanished' && change.before) {
        const key = change.before.key;
        if (lostFocus.has(key) || widgetFocus.has(key)) continue;
        const removed = lostReading.get(key);
        if (removed) {
          removed.severity = 'high';
          removed.sentence = removed.sentence.replace(/reading order\.$/u, 'reading order and Tab order.');
          continue;
        }
      }
      if (!readingSignatures.has(signature(change))) changes.push(change);
    }
  }

  if (after.tab.status === 'trap' && before.tab.status === 'complete') {
    const stop = after.tab.cycle[0];
    changes.push({ kind: 'focus trap', severity: 'high', sequence: 'tab', ...(stop && { after: stop }),
      sentence: stop && stop.role !== 'document'
        ? `Tab repeats a focus cycle starting at ${subject(stop)} without reaching the document boundary.`
        : 'Tab repeatedly fails to move focus from the document to any control.' });
  }
  if (before.tab.status === 'trap' && after.tab.status === 'complete') {
    changes.push({ kind: 'focus trap', severity: 'info', sequence: 'tab',
      sentence: 'Tab now leaves the previously detected focus cycle.' });
  }
  if (hasAmbiguousReplacement(changes)) warnings.add('ambiguous-replacement');
  return { changes, warnings: [...warnings] };
}
