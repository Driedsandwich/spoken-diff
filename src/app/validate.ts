import type { Announcement, Change, Identity, PageIssue, PageReport, ReadingContext, ScreenshotRectangle, States, Transcript } from '../core/types.ts';
import { captureWarnings, comparisonWarnings } from '../core/notices.ts';
import type { AudioClip, Cue, PageMedia, SideMedia, WorkerIssue } from './types.ts';

type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === 'string';
const bool = (value: unknown): value is boolean => typeof value === 'boolean';
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;

function optional<T>(value: unknown, accepts: (value: unknown) => value is T): value is T | undefined {
  return value === undefined || accepts(value);
}

function array<T>(value: unknown, accepts: (value: unknown) => value is T): value is T[] {
  return Array.isArray(value) && value.every(accepts);
}

function identity(value: unknown): value is Identity {
  return record(value) && optional(value.id, string) && optional(value.path, string)
    && optional(value.tag, string) && optional(value.controlName, string);
}

function states(value: unknown): value is States {
  if (!record(value)) return false;
  const booleanOrString = (part: unknown): part is boolean | string => bool(part) || string(part);
  return (value.checked === 'mixed' || optional(value.checked, bool))
    && (value.pressed === 'mixed' || optional(value.pressed, bool))
    && optional(value.selected, bool) && optional(value.readOnly, bool)
    && optional(value.expanded, bool) && optional(value.disabled, bool) && optional(value.required, bool)
    && optional(value.invalid, booleanOrString) && optional(value.current, booleanOrString);
}

function context(value: unknown): value is ReadingContext {
  return record(value)
    && (value.landmark === undefined || (record(value.landmark) && string(value.landmark.role) && string(value.landmark.name)))
    && (value.list === undefined || (record(value.list) && nonNegative(value.list.size) && optional(value.list.position, positive)))
    && (value.table === undefined || (record(value.table) && string(value.table.name)
      && optional(value.table.row, positive) && optional(value.table.column, positive)
      && optional(value.table.rowHeader, string) && optional(value.table.columnHeader, string)));
}

function rectangle(value: unknown): value is ScreenshotRectangle {
  return record(value) && nonNegative(value.x) && nonNegative(value.y) && positive(value.width) && positive(value.height);
}

function announcement(value: unknown): value is Announcement {
  return record(value) && string(value.key) && identity(value.identity) && string(value.role)
    && string(value.name) && states(value.states) && context(value.context) && string(value.phrase)
    && optional(value.hint, string) && optional(value.description, string) && optional(value.labelFor, string)
    && optional(value.level, finite) && optional(value.rectangle, rectangle)
    && (value.collection === undefined || (record(value.collection)
      && optional(value.collection.list, string) && optional(value.collection.item, string)
      && optional(value.collection.table, string) && optional(value.collection.row, string)
      && optional(value.collection.explicitRow, bool)));
}

function validWarnings<T extends string>(value: unknown, messages: Record<T, string>): value is T[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every(item => string(item) && Object.hasOwn(messages, item)));
}

function transcript(value: unknown): value is Transcript {
  if (!record(value) || !record(value.tab)) return false;
  const { tab } = value;
  return array(value.reading, announcement)
    && validWarnings(value.warnings, captureWarnings)
    && optional(value.durationMs, nonNegative)
    && (value.resourceFailures === undefined || (record(value.resourceFailures)
      && positive(value.resourceFailures.count) && bool(value.resourceFailures.crossOriginScript)
      && array(value.resourceFailures.addresses, string) && value.resourceFailures.addresses.length <= 5))
    && (tab.status === 'complete' || tab.status === 'trap' || tab.status === 'limit')
    && nonNegative(tab.presses) && array(tab.entries, announcement)
    && array(tab.unreachable, announcement) && array(tab.cycle, announcement)
    && (tab.widgetMembers === undefined || array(tab.widgetMembers, announcement));
}

const changeKinds = new Set<unknown>([
  'name lost', 'name gained', 'name changed', 'role changed', 'heading level changed', 'order moved',
  'description lost', 'description gained', 'description changed',
  'item vanished', 'item new', 'state changed', 'context changed', 'now unreachable by keyboard', 'focus trap',
  'page added', 'page removed',
]);

function change(value: unknown): value is Change {
  return record(value) && changeKinds.has(value.kind)
    && (value.severity === 'high' || value.severity === 'medium' || value.severity === 'info')
    && (value.sequence === 'reading' || value.sequence === 'tab')
    && string(value.sentence) && optional(value.before, announcement) && optional(value.after, announcement);
}

// This linear-time check also avoids constructing a URL from report-controlled text.
function base64(value: unknown): value is string {
  return string(value) && value.length > 0 && value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/u.test(value);
}

function cue(value: unknown): value is Cue {
  return record(value) && nonNegative(value.start) && positive(value.end) && value.end > value.start
    && string(value.text) && optional(value.announcementKey, string);
}

function audio(value: unknown): value is AudioClip {
  return record(value) && base64(value.mp3) && string(value.transcript)
    && (value.cues === undefined || (array(value.cues, cue)
      && value.cues.every((entry, index, cues) => index === 0 || entry.start >= cues[index - 1]!.end)));
}

function screenshot(value: unknown): value is NonNullable<SideMedia['screenshot']> {
  return record(value) && base64(value.png) && value.png.startsWith('iVBORw0KGgo')
    && (value.origin === undefined
      || (record(value.origin) && nonNegative(value.origin.x) && nonNegative(value.origin.y)));
}

function sideMedia(value: unknown): value is SideMedia {
  return record(value) && optional(value.screenshot, screenshot) && optional(value.audio, audio);
}

function media(value: unknown): value is PageMedia {
  return record(value) && optional(value.before, sideMedia) && optional(value.after, sideMedia);
}

type InputPage = PageReport & { media?: PageMedia; screenshotsMatch?: true };

function issue(value: unknown): value is PageIssue {
  return record(value) && (value.side === 'before' || value.side === 'after') && string(value.reason);
}

function page(value: unknown): value is InputPage {
  return record(value) && string(value.page) && transcript(value.before) && transcript(value.after)
    && array(value.changes, change) && optional(value.media, media) && validWarnings(value.warnings, comparisonWarnings)
    && (value.screenshotsMatch === undefined || value.screenshotsMatch === true)
    && optional(value.durationMs, nonNegative)
    && (value.status === undefined || value.status === 'added' || value.status === 'removed' || value.status === 'failed')
    && (value.issues === undefined || array(value.issues, issue));
}

export function validate(value: unknown): { pages: InputPage[] } | WorkerIssue {
  if (!record(value) || (!('schemaVersion' in value) && !('pages' in value))) {
    return { kind: 'unsupported', code: 'kind' };
  }
  if (value.schemaVersion !== 1) return { kind: 'unsupported', code: 'version' };
  if ('transcript' in value && !('pages' in value)) return { kind: 'unsupported', code: 'kind' };
  if (!array(value.pages, page) || !value.pages.length) return { kind: 'error', code: 'structure' };
  return { pages: value.pages };
}
