/**
 * The first-run wizard (#509, #673, ADR 0096): a floating window over the
 * Dashboard that opens when bare `macup` starts at a terminal and the default
 * applist does not exist. A `--applist` that names a missing file stays an
 * error (ADR 0044), so {@link opensWizard} reads the path's `explicit` flag.
 *
 * Five steps, `enter` on and `esc` back. Welcome names the applist. Backends
 * lists each plugin that tracks packages, with its availability, an
 * unavailable one greyed with its reason and the rest ticked, and `space`
 * toggles a row. Scan runs the init detection (ADR 0047) for the ticked
 * plugins only, and a plugin whose scan fails says why and stops no other.
 * The person accepts or rejects each plugin's found list whole, and an
 * accepted list that leaves dependencies out says how to track one. Bundles
 * lists the starter bundles (ADR 0095), and the detail line is the preview
 * of the one at the cursor (ADR 0057). Review says what will be written, by
 * key, and which bundles install, then the commands to run next, and
 * `enter` finishes. `q` asks whether to
 * skip setup, which writes an empty applist so the wizard does not open
 * again.
 *
 * The steps, the keys and the lines each step draws are plain data here,
 * and the hook in `wizard-view.tsx` runs the effects a key asks for through
 * the session, its scans through {@link scanEach}. The Scan step's state,
 * cursor moves and scan loop serve the Refresh menu's rescan (`rescan.ts`)
 * too. Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { parseStarterBundle, targetEntries } from '../bundles/resolve';
import { STARTER_BUNDLES } from '../bundles/starter';
import { disabledNotice } from '../commands/disabled-notice';
import type { PathResolution } from '../config/paths';
import type { DetectedGroup } from '../plugins/detect';
import type { PackageOutcomeEntry } from '../plugins/mutation-report';
import { ARROW_KEYS, type KeyHint } from '../ui/hints';
import { GLYPHS, type Role } from '../ui/theme';
import { clipToWidth, visualWidth, wrapAnsiToWidth } from '../ui/width';
import { LABEL_GAP, spaces } from './layout';
import { scrollKey } from './scroll';
// A type import, erased at run time, so OpenTUI stays out of this module.
import type { LineRun, ViewLine } from './window-lines';

/**
 * Whether the Dashboard opens with the wizard on top: always for `macup
 * setup` (#674), and for bare `macup` when the applist it would read is not
 * on disk and the person did not name it. A named applist that is missing is
 * a typo, which the store refuses (ADR 0044).
 */
export function opensWizard(
  paths: Pick<PathResolution, 'applistPath' | 'explicit'>,
  exists: (path: string) => boolean,
  setup = false,
): boolean {
  return setup || (!paths.explicit && !exists(paths.applistPath));
}

/** The wizard's steps, in order. */
export const WIZARD_STEPS = ['welcome', 'backends', 'scan', 'bundles', 'review'] as const;

/** One of {@link WIZARD_STEPS}. */
export type WizardStep = (typeof WIZARD_STEPS)[number];

/** What a step is called in the window's title. */
const STEP_TITLE: Readonly<Record<WizardStep, string>> = {
  welcome: 'Welcome',
  backends: 'Plugins',
  scan: 'Scan',
  bundles: 'Bundles',
  review: 'Review',
};

/** The window's title at `step`: where the person is, of how many. */
export const wizardTitle = (step: WizardStep): string =>
  `Set up macup ${WIZARD_STEPS.indexOf(step) + 1} / ${WIZARD_STEPS.length}  ${STEP_TITLE[step]}`;

/** Whether a plugin can run on this machine, as its `check()` answered, or that it has not yet. */
export type Availability =
  | { readonly kind: 'checking' }
  | { readonly kind: 'available' }
  | { readonly kind: 'unavailable'; readonly reason: string };

/** What one plugin's scan found: its lists by applist key, or why it found none. */
export type ScanOutcome =
  | { readonly kind: 'found'; readonly groups: readonly DetectedGroup[] }
  | { readonly kind: 'failed'; readonly reason: string };

/** Where one plugin's scan stands. */
export type ScanState = { readonly kind: 'scanning' } | ScanOutcome;

/** A starter bundle as the Bundles step lists it. */
export interface StarterEntry {
  readonly name: string;
  readonly description?: string;
  /** How many packages it names. */
  readonly count: number;
}

/** What a bundle's preview says for the detail line (ADR 0057). */
export type BundleGlance =
  | { readonly kind: 'planning' }
  | {
      readonly kind: 'ready';
      /** What the install would place. */
      readonly install: readonly string[];
      /** What is installed already. */
      readonly present: readonly string[];
      /** What a missing plugin leaves out. */
      readonly unavailable: readonly string[];
    }
  | { readonly kind: 'failed'; readonly reason: string };

/**
 * What the Scan step reads: each plugin's scan, the lists rejected, and the
 * cursor. The Dashboard's rescan (#677, `rescan.ts`) shares the step through it.
 */
export interface ScanPick {
  /** Each scanned plugin's scan, in the order the scan started them. */
  readonly scans: ReadonlyMap<string, ScanState>;
  /** The plugins whose found list the person rejected. */
  readonly rejected: ReadonlySet<string>;
  /** The cursor in the step's list. */
  readonly cursor: number;
}

/** The wizard's state. Every field is data, so a key's effect is a pure function of it. */
export interface Wizard extends ScanPick {
  readonly step: WizardStep;
  /** The plugins that track packages, by id, in registry order. */
  readonly backends: readonly string[];
  /** The plugins the applist disables, left out of `backends` and named once (ADR 0099). */
  readonly disabled?: readonly string[];
  readonly availability: ReadonlyMap<string, Availability>;
  /** The plugins a person unticked. Every other plugin that is not unavailable is ticked. */
  readonly unticked: ReadonlySet<string>;
  readonly bundles: readonly StarterEntry[];
  /** The starter bundles ticked to install. */
  readonly picked: ReadonlySet<string>;
  /** The skip question while it is open, and its focused button: 0 for yes. */
  readonly asking?: { readonly focus: 0 | 1 };
}

/**
 * How many packages a target's entry names: a name list, brew's subtype map
 * of name lists, or the App Store's `id` to `name` map, one package an entry.
 */
const countEntry = (value: unknown): number =>
  Array.isArray(value)
    ? value.length
    : Object.values(value ?? {}).reduce<number>(
        (n, inner) => n + (Array.isArray(inner) ? inner.length : 1),
        0,
      );

/** `n` packages, as a count reads. */
const packages = (n: number): string => `${n} ${n === 1 ? 'package' : 'packages'}`;

/** The starter bundles, each with its description and how many packages it names. */
export function starterEntries(): StarterEntry[] {
  return Object.keys(STARTER_BUNDLES).map((name) => {
    const body = parseStarterBundle(name);
    return {
      name,
      ...(body.description === undefined ? {} : { description: body.description }),
      count: targetEntries(body).reduce((n, [, value]) => n + countEntry(value), 0),
    };
  });
}

/**
 * A new wizard on its Welcome step, over `backends` and `bundles`. The
 * `disabled` plugins are not among `backends`, and the Plugins step names them.
 */
export function newWizard(
  backends: readonly string[],
  bundles: readonly StarterEntry[],
  disabled: readonly string[] = [],
): Wizard {
  return {
    step: 'welcome',
    backends,
    ...(disabled.length > 0 ? { disabled } : {}),
    availability: new Map(),
    unticked: new Set(),
    scans: new Map(),
    rejected: new Set(),
    bundles,
    picked: new Set(),
    cursor: 0,
  };
}

/**
 * Whether plugin `id` is ticked: its check answered that it is available,
 * and the person did not untick it. A plugin still being checked is neither
 * ticked nor unticked until it answers.
 */
const isTicked = (w: Wizard, id: string): boolean =>
  w.availability.get(id)?.kind === 'available' && !w.unticked.has(id);

/** Whether any plugin's availability check still runs. */
const checking = (w: Wizard): boolean =>
  w.backends.some((id) => (w.availability.get(id)?.kind ?? 'checking') === 'checking');

/** The ticked plugins, in registry order. */
export const tickedBackends = (w: Wizard): string[] => w.backends.filter((id) => isTicked(w, id));

/** Whether a scan's found list holds a package, so there is something to accept or reject. */
const foundAny = (scan: ScanState | undefined): boolean =>
  scan?.kind === 'found' && scan.groups.some((g) => g.names.length > 0);

/** The lists the person accepted: each scanned plugin's found groups, unless rejected. */
export function acceptedGroups(w: Pick<ScanPick, 'scans' | 'rejected'>): DetectedGroup[] {
  return [...w.scans].flatMap(([id, scan]) =>
    scan.kind === 'found' && !w.rejected.has(id) ? scan.groups.filter((g) => g.names.length) : [],
  );
}

/** The starter bundles ticked, in the order the step lists them. */
export const pickedBundles = (w: Wizard): string[] =>
  w.bundles.filter((b) => w.picked.has(b.name)).map((b) => b.name);

/** Whether any scan still runs. */
export const scanning = (w: Pick<ScanPick, 'scans'>): boolean =>
  [...w.scans.values()].some((s) => s.kind === 'scanning');

/** Whether the wizard waits on a check or a scan, so the spinner turns. */
export const wizardBusy = (w: Wizard): boolean => checking(w) || scanning(w);

/** What a key asks the hook to run, beyond the new state. */
export type WizardEffect =
  /** Scan these plugins, each on its own, and land each with {@link landScan}. */
  | { readonly kind: 'scan'; readonly backends: readonly string[] }
  /** Write the accepted lists through the store, then install the bundles in the Update window. */
  | {
      readonly kind: 'finish';
      readonly groups: readonly DetectedGroup[];
      readonly bundles: readonly string[];
    }
  /** Write an empty applist and close the wizard. */
  | { readonly kind: 'skip' };

/** A key, as the wizard reads it. OpenTUI's key events have these parts. */
export interface WizardKey {
  readonly name: string;
  readonly shift?: boolean;
}

/** The new state after a key, and what it asks to run. */
export interface WizardStepResult {
  readonly wizard: Wizard;
  readonly effect?: WizardEffect;
}

/** The rows of the step's list, which the cursor moves over. */
function listLength(w: Wizard): number {
  if (w.step === 'backends') return w.backends.length;
  if (w.step === 'scan') return w.scans.size;
  if (w.step === 'bundles') return w.bundles.length;
  return 0;
}

/** `set` with `item` in it if it was not, or out of it if it was. */
function toggled(set: ReadonlySet<string>, item: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(item)) next.add(item);
  return next;
}

/** `w` on `step`, its cursor on the list's first row. */
const onStep = (w: Wizard, step: WizardStep): Wizard => ({ ...w, step, cursor: 0 });

/** The skip question's answer to a key. */
function answerSkip(w: Wizard, focus: 0 | 1, key: WizardKey): WizardStepResult {
  const stay = { wizard: { ...w, asking: undefined } };
  if (key.name === 'y') return { wizard: w, effect: { kind: 'skip' } };
  if (key.name === 'n' || key.name === 'escape' || key.name === 'q') return stay;
  if (key.name === 'return' || key.name === 'enter')
    return focus === 0 ? { wizard: w, effect: { kind: 'skip' } } : stay;
  if (['left', 'right', 'tab'].includes(key.name))
    return { wizard: { ...w, asking: { focus: focus === 0 ? 1 : 0 } } };
  return { wizard: w };
}

/** `enter` on the step: on to the next, with the scan or the finish it starts. */
function next(w: Wizard): WizardStepResult {
  switch (w.step) {
    case 'welcome':
      return { wizard: onStep(w, 'backends') };
    case 'backends': {
      // Every check answers first, so no plugin is scanned before it is known.
      if (checking(w)) return { wizard: w };
      const backends = tickedBackends(w);
      const scans = new Map<string, ScanState>(backends.map((id) => [id, { kind: 'scanning' }]));
      return {
        wizard: { ...onStep(w, 'scan'), scans, rejected: new Set() },
        effect: { kind: 'scan', backends },
      };
    }
    case 'scan':
      return scanning(w) ? { wizard: w } : { wizard: onStep(w, 'bundles') };
    case 'bundles':
      return { wizard: onStep(w, 'review') };
    case 'review':
      return {
        wizard: w,
        effect: { kind: 'finish', groups: acceptedGroups(w), bundles: pickedBundles(w) },
      };
  }
}

/** `space` on the Scan step: accept or reject the list at the cursor, where it found one. */
export function toggleScan<T extends ScanPick>(w: T): T {
  const id = [...w.scans.keys()][w.cursor];
  if (id === undefined || !foundAny(w.scans.get(id))) return w;
  return { ...w, rejected: toggled(w.rejected, id) };
}

/** `space` on the step: tick or untick the row at the cursor, where the step ticks. */
function toggle(w: Wizard): Wizard {
  if (w.step === 'backends') {
    const id = w.backends[w.cursor];
    if (id === undefined || w.availability.get(id)?.kind !== 'available') return w;
    return { ...w, unticked: toggled(w.unticked, id) };
  }
  if (w.step === 'scan') return toggleScan(w);
  if (w.step === 'bundles') {
    const name = w.bundles[w.cursor]?.name;
    return name === undefined ? w : { ...w, picked: toggled(w.picked, name) };
  }
  return w;
}

/**
 * What `key` does to the wizard. `page` is how many rows a page key moves.
 * Alt with a key acts as the key does, as in every modal layer (ADR 0091).
 */
export function wizardKey(w: Wizard, key: WizardKey, page: number): WizardStepResult {
  if (w.asking !== undefined) return answerSkip(w, w.asking.focus, key);
  if (key.name === 'q') return { wizard: { ...w, asking: { focus: 1 } } };
  if (key.name === 'return' || key.name === 'enter') return next(w);
  if (key.name === 'escape') {
    const at = WIZARD_STEPS.indexOf(w.step);
    const back = WIZARD_STEPS[at - 1];
    return { wizard: back === undefined ? w : onStep(w, back) };
  }
  if (key.name === 'space') return { wizard: toggle(w) };
  return { wizard: moveCursor(w, key, listLength(w), page) };
}

/**
 * `list` with its cursor where `key` moves it over `length` rows, paging by
 * `page`, or `list` as it was when the key does not move. The wizard's steps
 * and the rescan window (`rescan.ts`) move through it.
 */
export function moveCursor<T extends { readonly cursor: number }>(
  list: T,
  key: WizardKey,
  length: number,
  page: number,
): T {
  const moved = scrollKey({ name: key.name, shift: key.shift === true }, list.cursor, length, page);
  return moved === undefined ? list : { ...list, cursor: moved };
}

/** `w` with one plugin's availability landed. */
export const landAvailability = (w: Wizard, id: string, availability: Availability): Wizard => ({
  ...w,
  availability: new Map(w.availability).set(id, availability),
});

/**
 * `w` with one plugin's scan landed, on a row that still waits for it. A row
 * that has its outcome already keeps it. The hook drops a scan from a scan
 * the person left by its round.
 */
export function landScan<T extends Pick<ScanPick, 'scans'>>(
  w: T,
  id: string,
  outcome: ScanOutcome,
): T {
  if (w.scans.get(id)?.kind !== 'scanning') return w;
  return { ...w, scans: new Map(w.scans).set(id, outcome) };
}

/**
 * Scan each of `backends` through `scan`, and hand each outcome to `land`
 * while `round` is still the round this call starts. A later call starts a
 * new round, so a scan from a round the person left, by Back then Scan again
 * or by closing the rescan window and opening another, lands nowhere. A scan
 * that lands on a closed window is the caller's to drop. The wizard's Scan
 * step and the rescan window both scan through it.
 */
export function scanEach<O>(
  round: { current: number },
  backends: readonly string[],
  scan: (id: string) => Promise<O>,
  land: (id: string, outcome: O) => void,
): void {
  const mine = ++round.current;
  for (const id of backends) {
    void scan(id).then((outcome) => {
      if (round.current === mine) land(id, outcome);
    });
  }
}

/** The preview at the cursor's bundle, summed for the detail line. */
export function glanceOf(packages: readonly PackageOutcomeEntry[]): BundleGlance {
  const named = (outcome: string) =>
    packages.filter((p) => p.outcome === outcome).map((p) => p.ref.name);
  return {
    kind: 'ready',
    install: named('planned'),
    present: named('already-present'),
    unavailable: named('unavailable'),
  };
}

const ENTER: (action: string) => KeyHint = (action) => ({ key: 'enter', action });
const BACK: KeyHint = { key: 'esc', action: 'Back', drop: 3 };
const SKIP: KeyHint = { key: 'q', action: 'Skip setup', drop: 4 };
const MOVE: KeyHint = { key: ARROW_KEYS, action: 'Move', drop: 1 };
const space = (action: string): KeyHint => ({ key: 'space', action, drop: 2 });

/** The keys the wizard answers to where it is, for the key map's hint line (`keymap.ts`). */
export function wizardHints(w: Wizard): readonly KeyHint[] {
  if (w.asking !== undefined)
    return [
      { key: 'y', action: 'Skip setup' },
      { key: 'n', action: 'Cancel' },
    ];
  switch (w.step) {
    case 'welcome':
      return [ENTER('Start'), SKIP];
    case 'backends':
      return [MOVE, space('Tick'), ...(checking(w) ? [] : [ENTER('Scan')]), BACK, SKIP];
    case 'scan':
      return [MOVE, space('Accept or reject'), ...(scanning(w) ? [] : [ENTER('Next')]), BACK, SKIP];
    case 'bundles':
      return [MOVE, space('Tick'), ENTER('Next'), BACK, SKIP];
    case 'review':
      return [ENTER('Write and install'), BACK, SKIP];
  }
}

/** What the lines read beside the wizard's state. */
export interface WizardLineInput {
  readonly applistPath: string;
  /** Whether the applist is on disk already, as when `macup setup` opens the wizard (#674). */
  readonly existing?: boolean;
  /** The cells a line has. */
  readonly width: number;
  /** The spinner's glyph now, for a scan or a check still running. */
  readonly spinner: string;
  /** Each plugin's display name, by id. */
  readonly names: ReadonlyMap<string, string>;
  /** The preview of each starter bundle planned so far, by name. */
  readonly glances: ReadonlyMap<string, BundleGlance>;
  /** The plugins whose scan leaves dependencies out, as `brew leaves` does (ADR 0051). */
  readonly leaves: ReadonlySet<string>;
}

/** `runs` cut to `width` cells, run by run, so a line never wraps. */
export function fitLine(runs: readonly LineRun[], width: number): ViewLine {
  let room = width;
  const out: LineRun[] = [];
  for (const run of runs) {
    if (room <= 0) break;
    const text = clipToWidth(run.text, room);
    room -= visualWidth(text);
    out.push({ ...run, text });
  }
  return out;
}

/** A paragraph wrapped at `width`, one line a row, in `role`. */
const para = (text: string, width: number, role: Role = 'text'): ViewLine[] =>
  wrapAnsiToWidth(text, width).map((row) => [{ text: row, role }]);

/** Cells the name column of a list takes, so the notes after it line up. */
const NAME_CELLS = 16;

/** The start of a list row: the cursor, then the tick. */
const lead = (cursor: boolean, ticked: boolean | undefined): LineRun[] => [
  { text: `${cursor ? GLYPHS.cursor : ' '} `, role: 'selection' },
  {
    text: `${ticked === undefined ? ' ' : ticked ? GLYPHS.mark : GLYPHS.unmarked} `,
    role: ticked ? 'good' : 'muted',
  },
];

/** A list row's name, padded to its column, in bold at the cursor. */
const name = (text: string, cursor: boolean, role: Role = 'text'): LineRun => ({
  text: `${text.padEnd(NAME_CELLS)} `,
  role: cursor ? 'selection' : role,
  ...(cursor ? { bold: true } : {}),
});

function backendLines(w: Wizard, input: WizardLineInput): ViewLine[] {
  return w.backends.map((id, i) => {
    const at = i === w.cursor;
    const availability = w.availability.get(id) ?? { kind: 'checking' };
    if (availability.kind === 'unavailable')
      return [
        ...lead(at, undefined),
        name(id, at, 'muted'),
        { text: availability.reason, role: 'muted' },
      ];
    const note: LineRun =
      availability.kind === 'checking'
        ? { text: `${input.spinner} Checking`, role: 'accent' }
        : { text: input.names.get(id) ?? id, role: 'muted' };
    return [...lead(at, isTicked(w, id)), name(id, at), note];
  });
}

/**
 * One found list's count, as a scan row says it: `2 formulas`, `1 cask`, or
 * `3 packages` where the plugin has one list. The list's key is the file's
 * word, not the person's, so it stays out.
 */
const countText = (g: DetectedGroup): string => {
  const sub = g.key.split('.')[1];
  if (sub === undefined) return packages(g.names.length);
  return `${g.names.length} ${g.names.length === 1 ? sub.replace(/s$/, '') : sub}`;
};

/** A list's name as the Review step says it: `brew formulas` for `brew.formulas`. */
const listName = (key: string): string => key.replace('.', ' ');

/** The Scan step's rows: each plugin's scan, its found lists ticked while accepted. */
export function scanLines(w: ScanPick, input: Pick<WizardLineInput, 'spinner'>): ViewLine[] {
  return [...w.scans].flatMap(([id, scan], i): ViewLine[] => {
    const at = i === w.cursor;
    if (scan.kind === 'scanning')
      return [
        [
          ...lead(at, undefined),
          name(id, at),
          { text: `${input.spinner} Scanning`, role: 'accent' },
        ],
      ];
    if (scan.kind === 'failed')
      return [
        [
          ...lead(at, undefined),
          name(id, at),
          { text: `${GLYPHS.error} ${scan.reason}`, role: 'bad' },
        ],
      ];
    const groups = scan.groups.filter((g) => g.names.length > 0);
    if (groups.length === 0)
      return [
        [...lead(at, undefined), name(id, at), { text: 'Found nothing to track', role: 'muted' }],
      ];
    const accepted = !w.rejected.has(id);
    const [first, ...rest] = groups.map(countText);
    return [
      [
        ...lead(at, accepted),
        name(id, at),
        { text: first ?? '', role: accepted ? 'good' : 'muted' },
      ],
      ...rest.map(
        (text): ViewLine => [
          { text: `    ${''.padEnd(NAME_CELLS)} ` },
          { text, role: accepted ? 'good' : 'muted' },
        ],
      ),
    ];
  });
}

/**
 * The note under the Scan step's rows for each accepted list that leaves
 * dependencies out (#740): a formula installed on purpose that another needs
 * is not tracked, and the note names the command that tracks it.
 */
function leavesNotes(w: Wizard, leaves: ReadonlySet<string>): ViewLine[] {
  const notes = [...w.scans]
    .filter(([id, scan]) => leaves.has(id) && !w.rejected.has(id) && foundAny(scan))
    .map(
      ([id]): ViewLine => [
        {
          text: `Dependencies are left out. Track one with macup ${id} track <name>.`,
          role: 'muted',
        },
      ],
    );
  return notes.length === 0 ? [] : [[], ...notes];
}

/**
 * The commands to run once the wizard is done (#740): the shell notice, the
 * schedule and the completions, each beside what it gives. The command comes
 * first, so a narrow window cuts the words after it.
 */
const NEXT: readonly (readonly [command: string, gives: string])[] = [
  ['eval "$(macup init zsh)"', 'Shell notice, in ~/.zshrc'],
  ['macup schedule install', 'Checks for updates on a schedule'],
  ['macup install-completions', 'Tab completion for your shell'],
];

/** The Review step's Next block: its label on the first line, a command a line. */
function nextLines(): ViewLine[] {
  const label = 'Next';
  const cells = Math.max(...NEXT.map(([command]) => visualWidth(command)));
  return NEXT.map(
    ([command, gives], i): ViewLine => [
      { text: `${(i === 0 ? label : '').padEnd(label.length)}${spaces(LABEL_GAP)}`, role: 'muted' },
      { text: `${command.padEnd(cells)}${spaces(LABEL_GAP)}`, role: 'text' },
      { text: gives, role: 'muted' },
    ],
  );
}

/** The detail line under the bundles: what the one at the cursor would install (ADR 0057). */
function glanceLine(glance: BundleGlance | undefined, spinner: string): LineRun[] {
  if (glance === undefined || glance.kind === 'planning')
    return [{ text: `${spinner} Reading what it would install`, role: 'accent' }];
  if (glance.kind === 'failed') return [{ text: glance.reason, role: 'bad' }];
  const parts: LineRun[] = [
    {
      text:
        glance.install.length === 0
          ? 'Installs nothing new'
          : `Installs ${glance.install.join(', ')}`,
      role: 'text',
    },
  ];
  if (glance.present.length > 0)
    parts.push({ text: `. Already installed: ${glance.present.join(', ')}`, role: 'muted' });
  if (glance.unavailable.length > 0)
    parts.push({ text: `. No plugin for: ${glance.unavailable.join(', ')}`, role: 'warning' });
  return parts;
}

function bundleLines(w: Wizard, input: WizardLineInput): ViewLine[] {
  const rows = w.bundles.map((b, i): ViewLine => {
    const at = i === w.cursor;
    const count = packages(b.count);
    return [
      ...lead(at, w.picked.has(b.name)),
      name(b.name, at),
      { text: `${count.padEnd(12)} `, role: 'info' },
      { text: b.description ?? '', role: 'muted' },
    ];
  });
  const at = w.bundles[w.cursor];
  const detail = at === undefined ? [] : [glanceLine(input.glances.get(at.name), input.spinner)];
  return [...rows, [], ...detail];
}

function reviewLines(w: Wizard, input: WizardLineInput): ViewLine[] {
  const groups = acceptedGroups(w);
  const bundles = pickedBundles(w);
  const writes: ViewLine[] =
    groups.length === 0
      ? [
          [
            {
              // Under `macup setup` the applist on disk stays as it is (#674).
              text: input.existing === true ? '  Nothing new to track.' : '  Nothing to track yet.',
              role: 'muted',
            },
          ],
        ]
      : groups.map(
          (g): ViewLine => [
            { text: `  ${listName(g.key).padEnd(NAME_CELLS)} `, role: 'text', bold: true },
            { text: `${String(g.names.length).padStart(3)}  `, role: 'info' },
            { text: g.names.join(', '), role: 'muted' },
          ],
        );
  return [
    applistLine(input.applistPath),
    [],
    ...writes,
    [],
    ...(bundles.length === 0
      ? [[{ text: 'Installs no bundles.', role: 'muted' }] as ViewLine]
      : [
          [
            { text: `Bundles${spaces(LABEL_GAP)}`, role: 'muted' },
            { text: bundles.join(', '), role: 'text', bold: true },
          ] as ViewLine,
        ]),
    [],
    ...nextLines(),
  ];
}

/** Where the list of tracked packages is saved, as a fact: its label, then its path. */
const applistLine = (path: string): ViewLine => [
  { text: `Saves to${spaces(LABEL_GAP)}`, role: 'muted' },
  { text: path, role: 'info' },
];

/** The lines the window draws for the wizard's step, each cut to the width it has. */
export function wizardLines(w: Wizard, input: WizardLineInput): ViewLine[] {
  const { width } = input;
  const body: ViewLine[] = (() => {
    switch (w.step) {
      case 'welcome':
        return [applistLine(input.applistPath)];
      case 'backends': {
        const notice = disabledNotice(w.disabled ?? []);
        return [
          ...backendLines(w, input),
          ...(notice === undefined ? [] : [[], ...para(notice, width, 'muted')]),
        ];
      }
      case 'scan':
        return [
          ...(w.scans.size === 0
            ? [
                [
                  { text: 'No plugin was ticked, so nothing was scanned.', role: 'muted' },
                ] as ViewLine,
              ]
            : [...scanLines(w, input), ...leavesNotes(w, input.leaves)]),
        ];
      case 'bundles':
        return bundleLines(w, input);
      case 'review':
        return reviewLines(w, input);
    }
  })();
  return body.map((line) => fitLine(line, width));
}
