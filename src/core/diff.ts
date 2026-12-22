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

function indexBy(entries: Announcement[], matched: ReadonlySet<number>, key: Key): Map<string, number[]> {
  const index = new Map<string, number[]>();
  entries.forEach((entry, position) => {
    if (matched.has(position)) return;
    const value = key(entry);
    if (value === undefined) return;
    const group = index.get(value);
    if (group) group.push(position);
    else index.set(value, [position]);
  });
  return index;
}

export function align(before: Announcement[], after: Announcement[], onConflict?: () => void): Pair[] {
  const pairs: Pair[] = [];
  const usedBefore = new Set<number>();
  const usedAfter = new Set<number>();
  function match(key: Key, allow: (left: Announcement, right: Announcement) => boolean = () => true,
    repeated: boolean | 'same-role-per-side' = false): void {
    const left = indexBy(before, usedBefore, key);
    const right = indexBy(after, usedAfter, key);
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

  const exact = (entry: Announcement) => [
    entry.role, entry.name, entry.description, entry.level, entry.hint,
    ...location(entry.context), ...stateKeys.map(state => entry.states[state]),
  ];
  const semantic: Key = entry => entry.name ? JSON.stringify([entry.role, entry.name]) : undefined;
  const contextualName: Key = entry => entry.name && (entry.context.landmark || entry.context.table)
    ? JSON.stringify([entry.name, ...location(entry.context)]) : undefined;
  match(authorId);
  match(controlKey);
  match(entry => JSON.stringify(exact(entry)));
  const rolesBefore = indexBy(before, usedBefore, semantic);
  const rolesAfter = indexBy(after, usedAfter, semantic);
  const uniqueRoleMatch = (entry: Announcement) => {
    const key = semantic(entry);
    return key !== undefined && rolesBefore.get(key)?.length === 1 && rolesAfter.get(key)?.length === 1;
  };
  match(contextualName, (left, right) => {
    if (left.role === right.role || (!uniqueRoleMatch(left) && !uniqueRoleMatch(right))) return true;
    onConflict?.();
    return false;
  });
  match(entry => entry.identity.path && JSON.stringify([entry.identity.path, ...exact(entry)]));
  match(entry => JSON.stringify(exact(entry)), () => true, true);
  match(semantic);
  match(entry => entry.identity.path && JSON.stringify([entry.identity.path, entry.role, entry.name]));
  match(semantic, () => true, true);
  match(entry => entry.name || undefined);
  match(contextualName, () => true, 'same-role-per-side');
  match(entry => entry.name || undefined, () => true, 'same-role-per-side');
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
    context.landmark?.role, context.landmark?.name, context.list?.position, context.list?.size,
    context.table?.name, context.table?.row, context.table?.column, context.table?.rowHeader,
    context.table?.columnHeader,
  ];
}

function compareSequence(
  before: Announcement[], after: Announcement[], sequence: Change['sequence'], onConflict: () => void,
): Change[] {
  const changes: Change[] = [];
  const pairs = align(before, after, onConflict);
  const kept = unchangedOrder(orderBySpeech(pairs, before, after));
  const usedBefore = new Set(pairs.map(pair => pair.before));
  const usedAfter = new Set(pairs.map(pair => pair.after));
  const order = sequence === 'tab' ? 'Tab order' : 'reading order';

  pairs.forEach((pair, index) => {
    const left = before[pair.before]!;
    const right = after[pair.after]!;
    const add = (kind: Change['kind'], severity: Change['severity'], sentence: string) =>
      changes.push({ kind, severity, sequence, sentence, before: left, after: right });

    if (left.name && !right.name) {
      add('name lost', 'high', `${subject(left)} is now announced without a name.`);
    } else if (!left.name && right.name) {
      add('name gained', 'info', `${subject(left)} is now named ${subject(right)}.`);
    } else if (left.name !== right.name) {
      add('name changed', 'medium', `${subject(left)} is now announced as ${subject(right)}.`);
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
    if (!kept.has(index)) {
      add('order moved', 'medium', `${subject(right)} is heard in a different position relative to other entries in ${order}.`);
    }
    const states = stateKeys.filter(key => left.states[key] !== right.states[key]);
    if (states.length) {
      const descriptions = states.map(key =>
        `${phraseForState(key, left.states[key]) ?? `no ${key === 'readOnly' ? 'read-only' : key} announcement`} to ${phraseForState(key, right.states[key]) ?? `no ${key === 'readOnly' ? 'read-only' : key} announcement`}`
      );
      add('state changed', 'medium', `${subject(right)} changes from ${descriptions.join(' and from ')}.`);
    }
    const leftContext = contextKey(left.context);
    if (contextKey(right.context).some((value, i) => value !== leftContext[i])) {
      add('context changed', 'medium', `${subject(right)} is now heard with different landmark, list, or table context.`);
    }
  });

  before.forEach((entry, index) => {
    if (!usedBefore.has(index)) {
      changes.push({ kind: 'item vanished', severity: sequence === 'tab' ? 'high' : 'medium', sequence,
        before: entry, sentence: `${subject(entry)} is no longer heard in ${order}.` });
    }
  });
  after.forEach((entry, index) => {
    if (!usedAfter.has(index)) {
      changes.push({ kind: 'item new', severity: 'info', sequence,
        after: entry, sentence: `${subject(entry)} is now heard in ${order}.` });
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
  return (left: Announcement, right: Announcement) => indexes.some(index => {
    const key = index.key(left);
    return key !== undefined && key === index.key(right)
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
  const reading = compareSequence(before.reading, after.reading, 'reading', onConflict);
  const changes = [...reading];
  if (repeatedCountChanged(before.reading, after.reading)) warnings.add('repeated-announcement-count');

  if (before.tab.status !== 'limit' && after.tab.status !== 'limit') {
    if (repeatedCountChanged(before.tab.entries, after.tab.entries)) warnings.add('repeated-announcement-count');
    const candidates = [...after.tab.entries, ...after.tab.unreachable];
    const sameTarget = hasStableIdentity([...before.tab.entries, ...before.tab.unreachable], candidates);
    const speechKey = (entry: Announcement) => JSON.stringify([entry.phrase, entry.hint]);
    const reachedSpeech = new Set(after.tab.entries.map(speechKey));
    const lostFocus = new Set<string>();
    for (const pair of align(before.tab.entries, candidates, onConflict)) {
      if (pair.after < after.tab.entries.length) continue;
      const left = before.tab.entries[pair.before]!;
      const right = candidates[pair.after]!;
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
    changes.push(...compareSequence(before.tab.entries, after.tab.entries, 'tab', onConflict).filter(change =>
      !readingSignatures.has(signature(change))
      && !(change.kind === 'item vanished' && change.before && lostFocus.has(change.before.key)),
    ));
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
