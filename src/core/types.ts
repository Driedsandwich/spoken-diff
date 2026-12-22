/** Values exposed by Chromium, with current supplemented from aria-current. */
export interface States {
  checked?: boolean | 'mixed';
  pressed?: boolean | 'mixed';
  selected?: boolean;
  readOnly?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean | string;
  current?: boolean | string;
}

/** Stable author ID where available, with a structural fallback across captures. */
export interface Identity {
  id?: string;
  path?: string;
  /** Native form-control name, used as a hint when it distinguishes similar controls. */
  controlName?: string;
}

export interface Landmark {
  role: string;
  name: string;
}

export interface ReadingContext {
  landmark?: Landmark;
  list?: { position?: number; size: number };
  table?: {
    name: string;
    row?: number;
    column?: number;
    rowHeader?: string;
    columnHeader?: string;
  };
}

/** Visible bounds in CSS pixels relative to a captured viewport screenshot. */
export interface ScreenshotRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One spoken entry. Keys are unique within a capture, never across captures. */
export interface Announcement {
  key: string;
  identity: Identity;
  role: string;
  name: string;
  description?: string;
  states: States;
  level?: number;
  context: ReadingContext;
  phrase: string;
  rectangle?: ScreenshotRectangle;
  /** Visible text used to identify a click target in diagnostics. */
  hint?: string;
}

export interface TabOrder {
  entries: Announcement[];
  /** Candidate click targets with no observed keyboard route in a completed probe. */
  unreachable: Announcement[];
  status: 'complete' | 'trap' | 'limit';
  /** One observed cycle, without repeating the closing stop. */
  cycle: Announcement[];
  presses: number;
}

export interface Transcript {
  reading: Announcement[];
  tab: TabOrder;
  warnings?: CaptureWarning[];
}

export type CaptureWarning = 'frames' | 'closed-shadow' | 'live-regions' | 'reading-changed'
  | 'replay-changed' | 'resource-failed' | 'script-error';

export type ComparisonWarning = 'same-source-varies' | 'ambiguous-replacement' | 'competing-matches'
  | 'ambiguous-focus' | 'repeated-announcement-count';

/** Normalized Chromium node or browser-observed element. Parents precede children. */
export interface SnapshotNode {
  key: string;
  parent?: string;
  identity: Identity;
  role: string;
  name: string;
  description?: string;
  states?: States;
  level?: number;
  row?: number;
  column?: number;
  ignored?: boolean;
  hidden?: boolean;
  focusable?: boolean;
  clickable?: boolean;
  hint?: string;
  radioGroup?: string;
  keyboardOnly?: boolean;
  rectangle?: ScreenshotRectangle;
}

/** Ordered input to the pure transcript builder. A null cycle marks blocked initial focus. */
export interface Snapshot {
  nodes: SnapshotNode[];
  tab: {
    order: string[];
    status: TabOrder['status'];
    cycle: (string | null)[];
    presses: number;
  };
}

export type ChangeKind =
  | 'name lost' | 'name gained' | 'name changed' | 'role changed'
  | 'description lost' | 'description gained' | 'description changed'
  | 'heading level changed' | 'order moved' | 'item vanished' | 'item new'
  | 'state changed' | 'context changed' | 'now unreachable by keyboard' | 'focus trap';

export interface Change {
  kind: ChangeKind;
  severity: 'high' | 'medium' | 'info';
  sequence: 'reading' | 'tab';
  sentence: string;
  before?: Announcement;
  after?: Announcement;
}

export interface PageReport {
  page: string;
  before: Transcript;
  after: Transcript;
  changes: Change[];
  warnings?: ComparisonWarning[];
}
