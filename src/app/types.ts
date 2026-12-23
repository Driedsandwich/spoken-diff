import type { Finding } from '../core/group.ts';
import type { Announcement, PageReport } from '../core/types.ts';
import type { PixelCounts } from './pixels.ts';

export type Side = 'before' | 'after';

export const examples = [
  { id: 'shop', label: 'Shop refactor' },
  { id: 'visual', label: 'Visual-only shop change' },
] as const;

export type ExampleId = typeof examples[number]['id'];

export interface Cue {
  start: number;
  end: number;
  text: string;
  announcementKey?: string;
}

export interface AudioClip {
  mp3: string;
  transcript: string;
  cues?: Cue[];
}

export interface SideMedia {
  screenshot?: { png: string; origin?: { x: number; y: number } };
  audio?: AudioClip;
}

export type PageMedia = Partial<Record<Side, SideMedia>>;

export interface AnnouncementComparison {
  before?: Announcement;
  after?: Announcement;
  positions: Partial<Record<Side, number>>;
  lost: string[];
}

export interface PageView {
  report: PageReport;
  screenshotsMatch: boolean;
  pixels?: PixelCounts;
  findings: Finding[];
  announcements: {
    reading: AnnouncementComparison[];
    tab: AnnouncementComparison[];
    skipped: AnnouncementComparison[];
    cycle: AnnouncementComparison[];
  };
  media: PageMedia;
  speech: Record<Side, string>;
}

export interface ReportView {
  pages: PageView[];
  findingCount: number;
  rawCount: number;
  highCount: number;
}

export type Progress = 'opening' | 'reading' | 'checking' | 'preparing';

export const problemMessages = {
  multiple: 'Choose or drop one report.json file at a time.',
  size: 'This report exceeds 16 MB. Generate a comparison for fewer pages and open that report.',
  version: 'This report uses an unsupported version. Generate a version 1 comparison with the command line or Action.',
  kind: 'This file is not a comparison report. Open report.json from a comparison made by the command line or Action.',
  json: 'This file is not valid JSON. Download the report again or generate a fresh comparison.',
  structure: 'Some report data is missing or invalid. Download the full artifact or generate a fresh comparison.',
  read: 'The file could not be read. Choose it again or download a fresh copy.',
  worker: 'The report viewer could not process this request. Reload the page and try again.',
  example: 'The bundled example could not be opened. Reload the page or choose a comparison report.',
  playback: 'The clip could not be played. Try again or read the text transcript.',
  audioFile: 'Choose an MP3, WAV, or AIFF clip from the report artifact.',
} as const;

export type Unsupported = 'multiple' | 'size' | 'kind' | 'version';
export type LoadError = 'json' | 'structure' | 'read' | 'worker' | 'example';
export type WorkerIssue =
  | { kind: 'unsupported'; code: Unsupported }
  | { kind: 'error'; code: LoadError };

export type Playback =
  | { kind: 'stopped' }
  | { kind: 'starting' | 'playing'; side: Side; timed: boolean; cue?: Cue; scope?: 'change' }
  | { kind: 'error'; side: Side; message: string };

export type AppState =
  | { kind: 'empty' }
  | { kind: 'working'; label: string; progress: Progress }
  | { kind: 'unsupported'; code: Unsupported; message: string }
  | { kind: 'error'; code: LoadError; message: string }
  | {
    kind: 'result' | 'no-finding';
    label: string;
    result: ReportView;
    pageIndex: number;
    playback: Playback;
    localAudio: Partial<Record<Side, string>>;
  };

export type Action =
  | { type: 'open-file'; file: File }
  | { type: 'open-example'; id: ExampleId }
  | { type: 'reject-multiple' }
  | { type: 'cancel' }
  | { type: 'select-page'; index: number }
  | { type: 'attach-audio'; side: Side; file: File }
  | { type: 'play'; side: Side }
  | { type: 'play-change'; lines: ChangeLines }
  | { type: 'stop' };

/** A null line represents a side that has no announcement for this change. */
export type ChangeLines = Record<Side, { key: string; phrase: string } | null>;

export type LoadInput = { kind: 'file'; file: Blob } | { kind: 'example'; id: ExampleId };

export type WorkerMessage =
  | { kind: 'progress'; progress: Progress }
  | { kind: 'success'; result: ReportView }
  | WorkerIssue;
