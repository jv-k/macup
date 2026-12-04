/**
 * The Dashboard's key map (ADR 0091, #439): the one table of its keys. The
 * key handling, the hint line and the help all read it, so a key, its hint
 * and its help row are written once, and a hint names only a key that acts in
 * the mode the Dashboard is in.
 *
 * The interface is three functions. {@link route} says what a key does in a
 * mode, as an action that `app.tsx`'s dispatcher carries out, {@link hints}
 * gives a mode's hint line, and {@link helpGroups} gives the help's rows. The
 * mode is plain data that `app.tsx` builds each render from the state it
 * keeps. The key map keeps no state and owns no row budgets.
 *
 * Behind the interface the keys sit in layers, stacked from the top. A key
 * goes to the first layer with a live binding that takes it. A modal layer
 * holds every key it does not take, and a layer that passes keys through lets
 * them reach the layer below. A binding holds its keys, a liveness test, its
 * action, a hint word with a drop rank, and a help row in a help group.
 *
 * The map holds the global keys, the table's and the doctor's, the filter
 * being typed, an untrack's confirmation, the help, and the drawer while it
 * has the scroll keys. The search overlay and a bundle's preview are modal
 * layers whose keys `app.tsx` still handles, as is the bundles tab, so
 * {@link route} answers undefined for their keys. Their help rows sit here
 * already, with no route, so the help lists every key.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { ARROW_KEYS, type KeyHint } from '../ui/hints';
import { type ScrollMove, scrollMove } from '../ui/scroll-keys';
import type { TableView } from './rows';
import { isReturn } from './widgets';

/** The parts of a key press the key map reads. OpenTUI's key events have them. */
export interface Key {
  readonly name: string;
  readonly shift: boolean;
  readonly ctrl: boolean;
  readonly sequence: string;
}

/** A backend's package table, or the ALL tab's. */
export interface TableTab {
  readonly kind: 'table';
  /** Whether a backend on the tab can track, which `a` and `t` need. Xcode and System cannot. */
  readonly trackable: boolean;
  /** Whether a backend on the tab can search and track what it finds. */
  readonly searchable: boolean;
  readonly view: TableView;
  /** Whether a filter was typed and kept. */
  readonly filtered: boolean;
}

/** The open tab: a package table, the bundles tab or the doctor tab. */
export type Tab =
  | TableTab
  | { readonly kind: 'bundles' }
  /** The doctor tab, and whether its checks run. */
  | { readonly kind: 'doctor'; readonly checking: boolean };

/** A modal layer: each holds every key it does not take but Ctrl-C. */
export type Modal = 'overlay' | 'preview' | 'confirm' | 'filter' | 'help';

/** What the Dashboard shows that decides what its keys do. */
export interface Mode {
  /** The modal layer open, when one is. */
  readonly modal?: Modal;
  /** The output drawer: shown, with rows to show in, and holding the scroll keys. */
  readonly drawer: {
    readonly open: boolean;
    readonly room: boolean;
    readonly focused: boolean;
  };
  readonly tab: Tab;
  /** Whether a verb runs. One verb runs at a time, and a check again waits for it too. */
  readonly running: boolean;
}

/** What a key does, for the dispatcher in `app.tsx` to carry out. */
export type Action =
  | { readonly kind: 'quit' }
  | { readonly kind: 'help' }
  | { readonly kind: 'close-help' }
  /**
   * o shows the drawer, then gives it the scroll keys, or hides it when it
   * has no room or has them. Escape gives them back and leaves it shown.
   */
  | { readonly kind: 'output'; readonly to: 'open' | 'focus' | 'release' | 'close' }
  | { readonly kind: 'tab'; readonly step: 1 | -1 }
  | { readonly kind: 'move'; readonly move: ScrollMove }
  /** A scroll key for the drawer's output or the doctor's report. */
  | { readonly kind: 'scroll'; readonly pane: 'drawer' | 'report'; readonly move: ScrollMove }
  | { readonly kind: 'filter' }
  /** A key typed into the filter, which its input reads. */
  | { readonly kind: 'type' }
  | { readonly kind: 'keep-filter' }
  | { readonly kind: 'clear-filter' }
  | { readonly kind: 'view' }
  | { readonly kind: 'check' }
  | { readonly kind: 'run-doctor' }
  | { readonly kind: 'search' }
  /** s on a tab with nothing to search, which says so. */
  | { readonly kind: 'no-search' }
  | { readonly kind: 'mark' }
  | { readonly kind: 'update' }
  | { readonly kind: 'update-all' }
  | { readonly kind: 'install' }
  | { readonly kind: 'track' }
  /** y on an untrack's confirmation. */
  | { readonly kind: 'untrack' }
  /** Any other key on an untrack's confirmation. */
  | { readonly kind: 'cancel' };

/** The help's groups, in the order it shows them. */
const HEADS = ['Navigate', 'Select', 'Act', 'View'] as const;

/** One group of keys in the help: its head, then each key and what it does. */
export interface HelpGroup {
  readonly head: (typeof HEADS)[number];
  readonly keys: readonly (readonly [key: string, says: string])[];
}

/** A layer of keys. */
type LayerId = 'system' | Modal | 'drawer' | 'global' | 'table' | 'doctor';

interface Layer {
  readonly id: LayerId;
  /** Whether the layer holds the keys it does not take, rather than pass them to the layer below. */
  readonly modal: boolean;
}

/** One row of the help. */
interface HelpRow {
  readonly group: HelpGroup['head'];
  readonly keys: string;
  readonly says: string;
}

/** One key, or keys under one cap, in one layer. */
interface Binding {
  readonly layer: LayerId;
  readonly takes: (key: Key) => boolean;
  /** Whether the key acts in the mode. A hint shows only while it does. */
  readonly live: (mode: Mode) => boolean;
  readonly action: (mode: Mode, key: Key) => Action;
  /** The hint: its cap, its word, and its drop rank (`KeyHint.drop`). */
  readonly hint?: {
    readonly cap: string;
    readonly word: string | ((mode: Mode) => string);
    readonly drop?: number;
  };
  /** The help row. Bindings that do one thing in several places share one row. */
  readonly help?: HelpRow;
}

/** A help row for a key `app.tsx` still handles: the bundles tab's and the search's (#439 PR 3). */
interface Unrouted {
  readonly help: HelpRow;
}

/** The table, when the open tab is one. */
const table = (mode: Mode): TableTab | undefined =>
  mode.tab.kind === 'table' ? mode.tab : undefined;

const named =
  (name: string) =>
  (key: Key): boolean =>
    key.name === name;
const typed =
  (sequence: string) =>
  (key: Key): boolean =>
    key.sequence === sequence;
const moves =
  (...these: readonly ScrollMove[]) =>
  (key: Key): boolean => {
    const move = scrollMove(key);
    return move !== undefined && these.includes(move);
  };

const always = (): boolean => true;
const canTrack = (mode: Mode): boolean => table(mode)?.trackable === true;
/** A verb key acts only while no verb runs. */
const idle = (mode: Mode): boolean => !mode.running;
const trackedView = (mode: Mode): boolean => table(mode)?.view === 'tracked';

const QUIT_HELP: HelpRow = { group: 'View', keys: 'q', says: 'Quit, as ctrl+c does' };
const SEARCH_HELP: HelpRow = { group: 'Act', keys: 's', says: 'Search and track' };
const CHECK_HELP: HelpRow = { group: 'Act', keys: 'r', says: 'Check again' };
const OUTPUT_HELP: HelpRow = { group: 'View', keys: 'o', says: 'Show, scroll or hide output' };
const HELP_HELP: HelpRow = { group: 'View', keys: '?', says: 'Show this help' };
const ESCAPE_HELP: HelpRow = { group: 'View', keys: 'esc', says: 'Go back or clear the filter' };
const FILTER_HELP: HelpRow = { group: 'Select', keys: '/', says: 'Filter by name' };

/** The scroll keys' help rows, which every layer that scrolls shares. */
const SCROLL_HELP = {
  row: { group: 'Navigate', keys: `${ARROW_KEYS} j k`, says: 'Move the cursor' },
  page: { group: 'Navigate', keys: 'pgup pgdn', says: 'Move a page' },
  start: { group: 'Navigate', keys: 'home g', says: 'Jump to the top' },
  end: { group: 'Navigate', keys: 'end G', says: 'Jump to the bottom' },
} as const satisfies Record<string, HelpRow>;

/** The scroll keys by kind, and the moves each kind makes. */
const SCROLL_KINDS = {
  row: ['row-down', 'row-up'],
  page: ['page-down', 'page-up'],
  start: ['start'],
  end: ['end'],
} as const satisfies Record<keyof typeof SCROLL_HELP, readonly ScrollMove[]>;

type Hint = NonNullable<Binding['hint']>;

/**
 * A layer's scroll keys, found through `scrollMove`, with the hints `hinted`
 * gives each kind of them, and the action a move makes.
 */
const scrollBindings = (
  layer: LayerId,
  act: (move: ScrollMove) => Action,
  hinted: Partial<Record<keyof typeof SCROLL_KINDS, Hint>>,
): Binding[] =>
  (Object.keys(SCROLL_KINDS) as (keyof typeof SCROLL_KINDS)[]).map((kind) => {
    const these: readonly ScrollMove[] = SCROLL_KINDS[kind];
    const hint = hinted[kind];
    return {
      layer,
      takes: moves(...these),
      live: always,
      // takes() has matched, so the key moves, and the fallback never applies.
      action: (_mode, key) => act(scrollMove(key) ?? (these[0] as ScrollMove)),
      ...(hint === undefined ? {} : { hint }),
      help: SCROLL_HELP[kind],
    };
  });

/**
 * Every binding, in the order the hint line shows them, and the rows with no
 * route yet in the order the help shows them. The drop ranks keep `? Help`
 * and `q Quit` at every width, drop shift+tab first and the arrows last. The
 * drawer's ranks sit above every other layer's, so while it has the scroll
 * keys the keys it passes down drop first.
 */
const BINDINGS: readonly (Binding | Unrouted)[] = [
  {
    layer: 'global',
    takes: (key) => key.name === 'tab' && !key.shift,
    live: always,
    action: () => ({ kind: 'tab', step: 1 }),
    hint: { cap: 'tab', word: 'Next', drop: 8 },
    help: { group: 'Navigate', keys: 'tab', says: 'Next tab' },
  },
  {
    layer: 'global',
    takes: (key) => key.name === 'tab' && key.shift,
    live: always,
    action: () => ({ kind: 'tab', step: -1 }),
    hint: { cap: 'shift+tab', word: 'Back', drop: 1 },
    help: { group: 'Navigate', keys: 'shift+tab', says: 'Previous tab' },
  },
  // Only the row keys have a hint, under the arrows' cap.
  ...scrollBindings('table', (move) => ({ kind: 'move', move }), {
    row: { cap: ARROW_KEYS, word: 'Move', drop: 13 },
  }),
  {
    layer: 'table',
    takes: named('space'),
    live: idle,
    action: () => ({ kind: 'mark' }),
    hint: { cap: 'space', word: 'Mark', drop: 12 },
    help: { group: 'Select', keys: 'space', says: 'Mark the row' },
  },
  // The filter and the view change only what the table shows, so they act while a verb runs.
  {
    layer: 'table',
    takes: typed('/'),
    live: always,
    action: () => ({ kind: 'filter' }),
    hint: { cap: '/', word: 'Filter', drop: 10 },
    help: FILTER_HELP,
  },
  { help: { group: 'Navigate', keys: 'enter', says: 'Open a bundle' } },
  { help: { group: 'Select', keys: 'enter', says: 'Track in the search' } },
  {
    layer: 'table',
    takes: (key) => key.name === 'u' && !key.shift,
    live: idle,
    action: () => ({ kind: 'update' }),
    hint: { cap: 'u', word: 'Update', drop: 11 },
    help: { group: 'Act', keys: 'u', says: 'Update' },
  },
  {
    layer: 'table',
    takes: (key) => key.name === 'u' && key.shift,
    live: idle,
    action: () => ({ kind: 'update-all' }),
    hint: { cap: 'U', word: 'All', drop: 4 },
    help: { group: 'Act', keys: 'U', says: 'Update all outdated' },
  },
  {
    layer: 'table',
    takes: named('i'),
    live: idle,
    action: () => ({ kind: 'install' }),
    hint: { cap: 'i', word: 'Install', drop: 5 },
    help: { group: 'Act', keys: 'i', says: 'Install' },
  },
  { help: { group: 'Act', keys: 'x', says: 'Back out a bundle' } },
  // In the tracked view every row is tracked, so t there untracks.
  {
    layer: 'table',
    takes: named('t'),
    live: (mode) => canTrack(mode) && idle(mode),
    action: () => ({ kind: 'track' }),
    hint: { cap: 't', word: (mode) => (trackedView(mode) ? 'Untrack' : 'Track'), drop: 9 },
    help: { group: 'Act', keys: 't', says: 'Track or untrack' },
  },
  {
    layer: 'table',
    takes: named('s'),
    live: (mode) => table(mode)?.searchable === true && idle(mode),
    action: () => ({ kind: 'search' }),
    hint: { cap: 's', word: 'Search', drop: 6 },
    help: SEARCH_HELP,
  },
  // A tab with no backend to search offers no s, and says so when s is pressed (#332).
  {
    layer: 'table',
    takes: named('s'),
    live: (mode) => table(mode)?.searchable === false && idle(mode),
    action: () => ({ kind: 'no-search' }),
    help: SEARCH_HELP,
  },
  {
    layer: 'table',
    takes: named('r'),
    live: idle,
    action: () => ({ kind: 'check' }),
    hint: { cap: 'r', word: 'Check', drop: 3 },
    help: CHECK_HELP,
  },
  // The doctor tab: the scroll keys move its report, and r runs its checks
  // again once they are not running. A verb running does not stop it.
  ...scrollBindings('doctor', (move) => ({ kind: 'scroll', pane: 'report', move }), {
    row: { cap: ARROW_KEYS, word: 'Scroll', drop: 4 },
  }),
  {
    layer: 'doctor',
    takes: named('r'),
    live: (mode) => mode.tab.kind === 'doctor' && !mode.tab.checking,
    action: () => ({ kind: 'run-doctor' }),
    hint: { cap: 'r', word: 'Run again', drop: 3 },
    help: CHECK_HELP,
  },
  // a names the view it switches to.
  {
    layer: 'table',
    takes: named('a'),
    live: canTrack,
    action: () => ({ kind: 'view' }),
    hint: { cap: 'a', word: (mode) => (trackedView(mode) ? 'Installed' : 'Tracked'), drop: 7 },
    help: { group: 'View', keys: 'a', says: 'Tracked or all installed' },
  },
  { help: { group: 'View', keys: 'f', says: 'Bundle packages by supplier' } },
  {
    layer: 'global',
    takes: named('o'),
    live: always,
    action: ({ drawer }) => ({
      kind: 'output',
      to: !drawer.open ? 'open' : drawer.room ? 'focus' : 'close',
    }),
    hint: { cap: 'o', word: 'Output', drop: 2 },
    help: OUTPUT_HELP,
  },
  {
    layer: 'global',
    takes: typed('?'),
    live: always,
    action: () => ({ kind: 'help' }),
    hint: { cap: '?', word: 'Help' },
    help: HELP_HELP,
  },
  {
    layer: 'global',
    takes: named('escape'),
    live: (mode) => table(mode)?.filtered === true,
    action: () => ({ kind: 'clear-filter' }),
    help: ESCAPE_HELP,
  },
  {
    layer: 'global',
    takes: named('q'),
    live: always,
    action: () => ({ kind: 'quit' }),
    hint: { cap: 'q', word: 'Quit' },
    help: QUIT_HELP,
  },
  // Ctrl-C quits from every mode, a modal one included.
  {
    layer: 'system',
    takes: (key) => key.ctrl && key.name === 'c',
    live: always,
    action: () => ({ kind: 'quit' }),
    help: QUIT_HELP,
  },
  // The drawer, while it has the scroll keys, takes them, Escape and o
  // (ADR 0064), and passes every other key to the tab's layer below. End
  // scrolls to the tail, where the drawer follows the output again.
  ...scrollBindings('drawer', (move) => ({ kind: 'scroll', pane: 'drawer', move }), {
    row: { cap: ARROW_KEYS, word: 'Scroll', drop: 25 },
    page: { cap: 'pgup pgdn', word: 'Page', drop: 22 },
    end: { cap: 'end', word: 'Follow', drop: 23 },
  }),
  {
    layer: 'drawer',
    takes: named('escape'),
    live: always,
    action: () => ({ kind: 'output', to: 'release' }),
    hint: { cap: 'esc', word: 'Back', drop: 21 },
    help: ESCAPE_HELP,
  },
  {
    layer: 'drawer',
    takes: named('o'),
    live: always,
    action: () => ({ kind: 'output', to: 'close' }),
    hint: { cap: 'o', word: 'Hide', drop: 24 },
    help: OUTPUT_HELP,
  },
  // An untrack waiting to be confirmed: y untracks, q quits, and any other key cancels.
  {
    layer: 'confirm',
    takes: named('y'),
    live: always,
    action: () => ({ kind: 'untrack' }),
    hint: { cap: 'y', word: 'Untrack' },
    help: { group: 'Act', keys: 'y', says: 'Confirm untrack or back out' },
  },
  {
    layer: 'confirm',
    takes: named('escape'),
    live: always,
    action: () => ({ kind: 'cancel' }),
    hint: { cap: 'esc', word: 'Cancel' },
    help: ESCAPE_HELP,
  },
  {
    layer: 'confirm',
    takes: named('q'),
    live: always,
    action: () => ({ kind: 'quit' }),
    hint: { cap: 'q', word: 'Quit' },
    help: QUIT_HELP,
  },
  { layer: 'confirm', takes: always, live: always, action: () => ({ kind: 'cancel' }) },
  // The filter takes every key while it is typed: Return keeps it, Escape clears it.
  {
    layer: 'filter',
    takes: isReturn,
    live: always,
    action: () => ({ kind: 'keep-filter' }),
    hint: { cap: 'enter', word: 'Keep', drop: 1 },
    help: FILTER_HELP,
  },
  {
    layer: 'filter',
    takes: named('escape'),
    live: always,
    action: () => ({ kind: 'clear-filter' }),
    hint: { cap: 'esc', word: 'Clear' },
    help: ESCAPE_HELP,
  },
  {
    layer: 'filter',
    takes: always,
    live: always,
    action: () => ({ kind: 'type' }),
    help: FILTER_HELP,
  },
  // The help holds every other key while it is open: Escape or ? closes it, and q quits.
  {
    layer: 'help',
    takes: named('escape'),
    live: always,
    action: () => ({ kind: 'close-help' }),
    hint: { cap: 'esc', word: 'Close', drop: 1 },
    help: ESCAPE_HELP,
  },
  {
    layer: 'help',
    takes: typed('?'),
    live: always,
    action: () => ({ kind: 'close-help' }),
    hint: { cap: '?', word: 'Help' },
    help: HELP_HELP,
  },
  {
    layer: 'help',
    takes: named('q'),
    live: always,
    action: () => ({ kind: 'quit' }),
    hint: { cap: 'q', word: 'Quit' },
    help: QUIT_HELP,
  },
];

/** The bindings that route a key. */
const ROUTED = BINDINGS.filter((b): b is Binding => 'layer' in b);

/** The layer of the open tab's own keys, when the key map holds it. */
const TAB_LAYER: Partial<Record<Tab['kind'], LayerId>> = { table: 'table', doctor: 'doctor' };

/** The layers a key can reach in a mode, from the top, down to the first modal one. */
function stack(mode: Mode): readonly Layer[] {
  const system: Layer = { id: 'system', modal: false };
  if (mode.modal !== undefined) return [system, { id: mode.modal, modal: true }];
  const own = TAB_LAYER[mode.tab.kind];
  return [
    system,
    ...(mode.drawer.focused ? [{ id: 'drawer', modal: false } as const] : []),
    { id: 'global', modal: false },
    ...(own === undefined ? [] : [{ id: own, modal: false }]),
  ];
}

/**
 * What `key` does in `mode`, or undefined when the key map has nothing for
 * it: the key does nothing, or a layer that `app.tsx` still handles takes it.
 */
export function route(mode: Mode, key: Key): Action | undefined {
  for (const layer of stack(mode)) {
    const binding = ROUTED.find((b) => b.layer === layer.id && b.takes(key) && b.live(mode));
    if (binding !== undefined) return binding.action(mode, key);
    if (layer.modal) return undefined;
  }
  return undefined;
}

/**
 * The hint line for `mode`: every live binding with a hint that a key can
 * reach, in the table's order. The drawer's hints come first while it has the
 * scroll keys, and a cap shows once, from the top layer that has it, since
 * that layer takes its key.
 */
export function hints(mode: Mode): readonly KeyHint[] {
  const reached = new Set(stack(mode).map((l) => l.id));
  const live = ROUTED.filter(
    (b) => b.hint !== undefined && reached.has(b.layer) && b.live(mode),
  ).sort((a, b) => Number(b.layer === 'drawer') - Number(a.layer === 'drawer'));
  const shown = new Set<string>();
  return live.flatMap(({ hint }) => {
    if (hint === undefined || shown.has(hint.cap)) return [];
    shown.add(hint.cap);
    return [
      {
        key: hint.cap,
        action: typeof hint.word === 'string' ? hint.word : hint.word(mode),
        ...(hint.drop === undefined ? {} : { drop: hint.drop }),
      },
    ];
  });
}

/** Every key the Dashboard answers to, by group, each row once. */
export function helpGroups(): readonly HelpGroup[] {
  return HEADS.map((head) => {
    const rows = new Map<string, readonly [string, string]>();
    for (const { help } of BINDINGS) {
      if (help?.group === head) rows.set(`${help.keys}\n${help.says}`, [help.keys, help.says]);
    }
    return { head, keys: [...rows.values()] };
  });
}
