import type { Change } from './types.ts';

export interface Finding {
  severity: Change['severity'];
  parts: Change[];
}

const rank = { high: 0, medium: 1, info: 2 };
const lossKinds = new Set<Change['kind']>(['name lost', 'role changed', 'item vanished', 'page removed',
  'now unreachable by keyboard', 'focus trap']);

export function compareFindings(a: Finding, b: Finding): number {
  const lossRank = (finding: Finding) =>
    finding.parts.some(part => part.severity !== 'info' && lossKinds.has(part.kind)) ? 0 : 1;
  return lossRank(a) - lossRank(b) || rank[a.severity] - rank[b.severity];
}

/** Group one page's changes using capture-local keys. Keep ambiguous matches separate. */
export function groupFindings(changes: readonly Change[]): Finding[] {
  const pairs = new Map<string, Finding>();
  const before = new Map<string, Finding | null>();
  const after = new Map<string, Finding | null>();
  const paired = (change: Change) => change.before && change.after && change.kind !== 'focus trap'
    ? JSON.stringify([change.before.key, change.after.key]) : undefined;

  function index(side: Map<string, Finding | null>, key: string, group: Finding) {
    const previous = side.get(key);
    side.set(key, previous === undefined || previous === group ? group : null);
  }

  for (const change of changes) {
    const key = paired(change);
    if (key === undefined || pairs.has(key)) continue;
    const group = { severity: change.severity, parts: [] };
    pairs.set(key, group);
    index(before, change.before!.key, group);
    index(after, change.after!.key, group);
  }

  const groups: Finding[] = [];
  const singles = new Map<string, Finding>();
  for (const change of changes) {
    const key = paired(change);
    const entry = change.before ?? change.after;
    let group = key === undefined ? undefined : pairs.get(key);
    if (!group && entry && change.kind !== 'focus trap') {
      const side = change.before ? before : after;
      const singleKey = JSON.stringify([Boolean(change.before), entry.key]);
      group = side.get(entry.key) ?? singles.get(singleKey) ?? { severity: change.severity, parts: [] };
      singles.set(singleKey, group);
    }
    group ??= { severity: change.severity, parts: [] };
    if (!group.parts.length) groups.push(group);
    group.parts.push(change);
    if (rank[change.severity] < rank[group.severity]) group.severity = change.severity;
  }
  return groups.sort(compareFindings);
}
