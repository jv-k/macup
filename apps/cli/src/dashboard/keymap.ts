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
 * The map holds the global keys, the table's and the bundles tab's, and the
 * modal layers: the search overlay, a bundle's preview, an untrack's
 * confirmation, the Actions menu, Update all's and Uninstall's confirm
 * dialogs (#445, #534), the dialog that asks before macup updates itself
 * (ADR 0098), the floating window on top (#446), and the first-run wizard
 * above them all (#673). The window is the loading card, Doctor, System,
 * Help, About, the run window, or Info where the screen is too narrow for
 * its sidebar (#497). The top bar's Refresh button
 * (#677) opens a menu of its own on Alt with R, whose Rescan entry opens the
 * rescan window. The search overlay, the wizard and the rescan pass every
 * key they take to their hooks, and each one's hint line follows its step
 * (`search.ts`, `wizard.ts`, `rescan.ts`). Under every layer, Escape steps
 * back: it clears the filter, then the marks, then quits.
 *
 * Typing filters (#558). On a package table or the bundle table, a key that
 * types a character adds it to the filter, and Backspace takes one off, so
 * every shortcut there is Alt with a key: `alt+u` updates. Only the keys that
 * type nothing stay bare there: the arrows, Enter, Escape, Tab, Space, PgUp,
 * PgDn, Home, End and Backspace. A modal layer takes no filter text, so its
 * own keys stay bare, and Alt with a key acts there as the key does.
 *
 * The key map also says what a key event does to the Alt key caps (#535):
 * {@link altHeld}. While Alt is held, each button, tab and menu item shows
 * the key that presses it, from the key tables here ({@link BUTTON_KEYS},
 * {@link WINDOW_KEYS}, {@link tabKey}, {@link actionKey}, {@link DIALOG_KEYS}).
 * The caps need the kitty keyboard protocol ({@link KITTY_KEYBOARD}), which
 * reports Alt on its own. A Ctrl or Super chord does nothing but Ctrl-C.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { ARROW_KEYS, type KeyHint } from '../ui/hints';
import { type ScrollMove, scrollMove } from '../ui/scroll-keys';
import { GLYPHS } from '../ui/theme';
import type { ActionId } from './actions';
import { PREVIEW_ACTION, PREVIEW_CONFIRM } from './bundle-preview';
import type { CursorStep } from './bundles';
import { type RefreshId, type Rescan, rescanHints } from './rescan';
import type { TableView } from './rows';
import { type Overlay, overlayHints } from './search';
import type { BundlePreview, VerbRequest } from './session';
import { isReturn } from './widgets';
import { type Wizard, wizardHints } from './wizard';

/** The parts of a key press the key map reads. OpenTUI's key events have them. */
export interface Key {
  readonly name: string;
  readonly shift: boolean;
  readonly ctrl: boolean;
  readonly sequence: string;
  /** Super, Command on a Mac, which the kitty keyboard protocol reports. */
  readonly super?: boolean;
  /**
   * Alt. OpenTUI reports it as `meta`, from the Escape a terminal sends before
   * the key or from the kitty keyboard protocol.
   */
  readonly meta?: boolean;
}

/**
 * The character `key` types. A terminal without the kitty protocol sends Alt
 * with a key as an Escape before it, which this leaves out.
 */
const char = (key: Key): string =>
  key.meta === true && key.sequence.startsWith('\x1b') ? key.sequence.slice(1) : key.sequence;

/**
 * Whether `key` types a character into a table's filter (#558): one
 * character, with no Alt, Ctrl or Super. Space marks the row instead.
 */
const printable = (key: Key): boolean => {
  const typed = char(key);
  return (
    key.meta !== true &&
    !key.ctrl &&
    key.super !== true &&
    [...typed].length === 1 &&
    typed > ' ' &&
    typed !== '\x7f'
  );
};

/** The cap that names Alt with `key`, as the hint line and the help write it (#558). */
export const altCap = (key: string): string => `alt+${key}`;

/**
 * The kitty keyboard protocol the Dashboard asks for (#535): press, repeat
 * and release events, with every key sent as an escape, so Alt arrives as a
 * key of its own. OpenTUI's renderer takes it as `useKittyKeyboard`. A
 * terminal without the protocol ignores the request and sends keys as before.
 */
export const KITTY_KEYBOARD = { events: true, allKeysAsEscapes: true } as const;

/** The parts of a key event the Alt key caps read. OpenTUI's key events have them. */
export interface AltKey extends Key {
  /** Alt, which the kitty protocol reports as `option`. */
  readonly option: boolean;
  readonly eventType: 'press' | 'repeat' | 'release';
  /** `kitty` for a key the kitty protocol sent, `raw` for one a terminal without it sent. */
  readonly source: 'raw' | 'kitty';
}

/** The kitty protocol's names for the Alt keys. */
const ALT_KEYS: readonly string[] = ['leftalt', 'rightalt'];

/**
 * Whether the Alt key caps show after `key` (#535). An Alt press shows them,
 * and its release hides them. Any other key shows them while it carries Alt
 * and hides them when it does not, so a release the terminal lost cannot
 * leave them on. A key from a terminal without the kitty protocol hides them,
 * since such a terminal never says when Alt goes up.
 */
export function altHeld(key: AltKey): boolean {
  if (key.source !== 'kitty') return false;
  if (ALT_KEYS.includes(key.name)) return key.eventType !== 'release';
  return key.option;
}

/**
 * Whether `key` is a modifier on its own, Shift, Ctrl, Alt, Super, Hyper or
 * Meta, or a lock key, which the kitty protocol sends as keys. None of them
 * acts.
 */
export const isModifier = (key: Pick<Key, 'name'>): boolean =>
  /^(left|right)(shift|ctrl|alt|super|hyper|meta)$|^(caps|num|scroll)lock$/.test(key.name);

/** A backend's package table, or the ALL tab's. */
export interface TableTab {
  readonly kind: 'table';
  /** Whether a backend on the tab can track, which `a` and `t` need. Xcode and System cannot. */
  readonly trackable: boolean;
  /** Whether a plugin on the tab can search and track what it finds (ADR 0107). */
  readonly searchable: boolean;
  readonly view: TableView;
  /** Whether the filter holds any text. */
  readonly filtered: boolean;
  /** Whether any row is marked. */
  readonly marked?: boolean;
  /** Whether the tab shows the subtype control, which Alt with e steps (layout H). */
  readonly subtyped?: boolean;
}

/** The open tab: a package table or the bundles tab. */
export type Tab =
  | TableTab
  /**
   * The bundles tab, on its bundle table or in the bundle Enter opened,
   * whether its filter holds text, and whether its table shows no bundle.
   */
  | {
      readonly kind: 'bundles';
      readonly open: boolean;
      readonly filtered?: boolean;
      readonly empty?: boolean;
    };

/**
 * A floating window (#446). The loading card opens by itself, the run window
 * with a verb or on Alt with o (layout H), Info on I below the width its
 * sidebar needs (#497), and Settings on Alt with `,` (ADR 0099).
 */
export type WindowId =
  | 'loading'
  | 'doctor'
  | 'system'
  | 'help'
  | 'about'
  | 'settings'
  | 'run'
  | 'info';

/** The windows a key or a top bar button opens. */
export type OpenableWindow = Exclude<WindowId, 'loading' | 'run' | 'info'>;

/** The window on top, and what its keys depend on. */
export interface OpenWindow {
  readonly id: WindowId;
  /** Whether the doctor's checks run, which r waits for. */
  readonly checking?: boolean;
  /** Whether the run has finished, which y needs to copy its output. */
  readonly done?: boolean;
  /** Whether the doctor's report has a fix that f runs: App Store apps with no ID (#730). */
  readonly fixable?: boolean;
  /** Whether its lines run past its rows, so the scroll keys move them. Unset, they do. */
  readonly overflows?: boolean;
}

/** The keys of the Settings window (ADR 0099): move between its plugins, and step a plugin's setting. */
type SettingsAction =
  | { readonly kind: 'settings-move'; readonly step: 1 | -1 }
  | { readonly kind: 'settings-step'; readonly step: 1 | -1 };

/** A modal layer: each holds every key it does not take but Ctrl-C. */
export type Modal =
  /** The first-run wizard (#673), at its step, over everything else. */
  | { readonly kind: 'wizard'; readonly wizard: Wizard }
  /** The rescan window the Refresh menu opens (#677), at its scans. */
  | { readonly kind: 'rescan'; readonly rescan: Rescan }
  /** The search overlay, at its step. */
  | { readonly kind: 'overlay'; readonly overlay: Overlay }
  /** A bundle's preview of `verb`, planned or shown. */
  | { readonly kind: 'preview'; readonly verb: BundlePreview['verb']; readonly shows: boolean }
  /** The floating window on top (#446): only it takes keys. */
  | { readonly kind: 'window'; readonly window: OpenWindow }
  /** Update all's confirm dialog (#445) and Uninstall's (#534): their buttons answer them. */
  | { readonly kind: 'confirm' | 'confirm-all' | 'confirm-uninstall' | 'actions' }
  /** The dialog that asks before macup updates itself (ADR 0098). */
  | { readonly kind: 'confirm-self-update' }
  /** The dialog that asks before the close button or a quitting key quits while a verb runs (layout H). */
  | { readonly kind: 'confirm-quit' }
  /** The Refresh button's menu (#677). */
  | { readonly kind: 'refresh' };

/** What the Dashboard shows that decides what its keys do. */
export interface Mode {
  /** The modal layer open, when one is. */
  readonly modal?: Modal;
  /** Whether a verb has run, so the run window has output to show (layout H). False when absent. */
  readonly output?: boolean;
  readonly tab: Tab;
  /**
   * Whether Info has something to show, as `hasInfo` in `info.ts` decides it
   * for alt+I and the INFO tab alike (#597).
   */
  readonly info: boolean;
  /** Whether a verb runs. One verb runs at a time, and a check again waits for it too. */
  readonly running: boolean;
  /** Whether a backend's check runs, which the Refresh button waits for too (#677). */
  readonly checking?: boolean;
  /** Whether a newer macup is out, so the top bar shows its Update macup button (ADR 0098). */
  readonly selfUpdate?: boolean;
}

/** What a key does, for the dispatcher in `app.tsx` to carry out. */
export type Action =
  | { readonly kind: 'quit' }
  /** Alt with D, S, A or ?, or a top bar button: open that window over the Dashboard (#446). */
  | { readonly kind: 'open-window'; readonly window: OpenableWindow }
  /** esc or q, Alt with q, or a click outside it: close the window on top. */
  | { readonly kind: 'close-window' }
  /** Alt with I, or the INFO tab: show or hide the Info sidebar for the selected package (#497, #561). */
  | { readonly kind: 'info' }
  /** y in a finished run window: copy its output to the clipboard. */
  | { readonly kind: 'copy' }
  | SettingsAction
  /** s in About, or its Star on GitHub button: open macup's GitHub page (#564). */
  | { readonly kind: 'star' }
  /** Alt with o: open the run window on the last verb's output (layout H). */
  | { readonly kind: 'output' }
  | { readonly kind: 'tab'; readonly step: 1 | -1 }
  /** Alt with c or C: the next or the previous theme, saved as `ui.theme` (#535). */
  | { readonly kind: 'theme'; readonly step: 1 | -1 }
  /** Alt with 1 to 9: open the tab at that place in the bar, counted from 0 here (#445). */
  | { readonly kind: 'open-tab'; readonly index: number }
  /** Alt with b: open the BUNDLES tab, which sits on its own at the bar's right end (layout H). */
  | { readonly kind: 'open-bundles' }
  | { readonly kind: 'move'; readonly move: ScrollMove }
  /** A scroll key for a window's pager or a bundle's preview. */
  | { readonly kind: 'scroll'; readonly pane: 'window' | 'preview'; readonly move: ScrollMove }
  /** A key typed into the filter, or Backspace, which its input reads. */
  | { readonly kind: 'type' }
  | { readonly kind: 'clear-filter' }
  /** enter on the table: the Actions menu for the marked rows or the row at the cursor (#445). */
  | { readonly kind: 'open-actions' }
  /** In the Actions menu: move its cursor, run the entry at it or the one a key names, or close it. */
  | { readonly kind: 'actions-move'; readonly step: 1 | -1 }
  | { readonly kind: 'actions-run' }
  | { readonly kind: 'actions-key'; readonly id: ActionId }
  | { readonly kind: 'actions-close' }
  /** Alt with R, or the top bar's Refresh button: open its menu (#677). */
  | { readonly kind: 'open-refresh' }
  /** The Refresh menu's keys, as the Actions menu's (#677). */
  | { readonly kind: 'refresh-move'; readonly step: 1 | -1 }
  | { readonly kind: 'refresh-run' }
  | { readonly kind: 'refresh-key'; readonly id: RefreshId }
  | { readonly kind: 'refresh-close' }
  /** Alt with M, or the top bar's Update macup button: ask before macup updates itself (ADR 0098). */
  | { readonly kind: 'self-update' }
  /** y in that dialog, which runs the self-update. */
  | { readonly kind: 'confirm-self-update' }
  /** y in Update all's dialog, which confirms it. */
  | { readonly kind: 'confirm-all' }
  /** In either confirm dialog: enter presses the focused button, an arrow or tab moves the focus. */
  | { readonly kind: 'press-dialog' }
  | { readonly kind: 'dialog-focus' }
  /** y in Uninstall's dialog (#534), which removes the packages it lists. */
  | { readonly kind: 'uninstall' }
  /** n or Escape in either confirm dialog: close it with nothing run (#632). */
  | { readonly kind: 'cancel-dialog' }
  /** Escape on the table with rows marked and an empty filter: drop every mark (#445). */
  | { readonly kind: 'clear-marks' }
  | { readonly kind: 'view' }
  /** Alt with e: the subtype control's next choice, All after the last (layout H). */
  | { readonly kind: 'subtype' }
  | { readonly kind: 'check' }
  | { readonly kind: 'run-doctor' }
  /** f in the Doctor window, or its Fix IDs button: track the apps with no ID again, which writes their IDs (#730). */
  | { readonly kind: 'fix-ids' }
  | { readonly kind: 'search' }
  /** Alt with s on a tab with nothing to search, which says so. */
  | { readonly kind: 'no-search' }
  | { readonly kind: 'mark' }
  | { readonly kind: 'update' }
  | { readonly kind: 'update-all' }
  | { readonly kind: 'install' }
  | { readonly kind: 'track' }
  /** y on an untrack's confirmation. */
  | { readonly kind: 'untrack' }
  /** Any other key on an untrack's confirmation. */
  | { readonly kind: 'cancel' }
  /** A key that moves the bundles tab's cursors (`bundles.ts`). */
  | { readonly kind: 'bundle-cursor'; readonly step: CursorStep }
  /** A bundle verb, on the open bundle or else the one at the cursor. */
  | { readonly kind: 'bundle-verb'; readonly verb: BundleVerb }
  /** Alt with r on the bundles tab: read the bundles and check every backend again. */
  | { readonly kind: 'read-bundles' }
  /** The confirm key on a shown preview, which runs it. */
  | { readonly kind: 'run-preview' }
  /** Escape on a preview, which drops it, or the plan still running, with nothing run. */
  | { readonly kind: 'cancel-preview' }
  /** A key for the search overlay, which its hook reads. */
  | { readonly kind: 'search-key' }
  /** A key for the first-run wizard, which its hook reads (#673). */
  | { readonly kind: 'wizard-key' }
  /** Any key but Ctrl-C while the rescan window is open, which its hook reads (#677). */
  | { readonly kind: 'rescan-key' };

/** The verbs the bundles tab runs on a bundle (#351). */
type BundleVerb = Extract<VerbRequest['verb'], `bundle-${string}`>;

/** The help's groups, in the order it shows them. */
const HEADS = ['Navigate', 'Select', 'Act', 'View', 'Windows'] as const;

/** One group of keys in the help: its head, then each key and what it does. */
export interface HelpGroup {
  readonly head: (typeof HEADS)[number];
  readonly keys: readonly (readonly [key: string, says: string])[];
}

/**
 * A layer of keys. The bundles tab stacks the bundle table's keys, or an open
 * bundle's, over the verb keys both share.
 */
type LayerId =
  | 'system'
  | Modal['kind']
  | 'global'
  | 'table'
  | 'bundle-table'
  | 'bundle-open'
  | 'bundle-verbs'
  /** Under every tab: Escape steps back, to the marks and then to quitting. */
  | 'back';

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
  /**
   * The help row, from {@link HELP}. Required, so every key that acts has one
   * (ADR 0091). Bindings that do one thing in several places share one row.
   */
  readonly help: HelpRow;
}

/** The table, when the open tab is one. */
const table = (mode: Mode): TableTab | undefined =>
  mode.tab.kind === 'table' ? mode.tab : undefined;

const named =
  (name: string) =>
  (key: Key): boolean =>
    key.name === name;
/** The key that types `character`, with Alt or without. */
const typed =
  (character: string) =>
  (key: Key): boolean =>
    char(key) === character;
/** Alt with the key that types `character` (#558). */
const alt =
  (character: string) =>
  (key: Key): boolean =>
    key.meta === true && char(key) === character;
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
/**
 * Whether the Refresh button and its entries act: no verb and no check runs
 * (#677). The button's faint state and the menu's faint entries read it too.
 */
export const refreshes = (mode: Pick<Mode, 'running' | 'checking'>): boolean =>
  !mode.running && mode.checking !== true;
const trackedView = (mode: Mode): boolean => table(mode)?.view === 'tracked';
/** Whether the bundle table shows a bundle for Enter to open. */
const hasBundles = (mode: Mode): boolean => mode.tab.kind === 'bundles' && mode.tab.empty !== true;
/** Whether the bundle table's filter holds text. An open bundle shows no filter. */
const bundleFiltered = (mode: Mode): boolean =>
  mode.tab.kind === 'bundles' && !mode.tab.open && mode.tab.filtered === true;
/** The window on top, when one is. */
const openWindow = (mode: Mode): OpenWindow | undefined =>
  mode.modal?.kind === 'window' ? mode.modal.window : undefined;
/** Whether the window on top is the run window while its verb still runs. */
const following = (mode: Mode): boolean =>
  openWindow(mode)?.id === 'run' && openWindow(mode)?.done !== true;
/** Whether the window on top is Settings (ADR 0099). */
const settingsOpen = (mode: Mode): boolean => openWindow(mode)?.id === 'settings';
/** Whether the window on top pages its lines: Doctor, Help and the run window, while they run past it. */
const pages = (mode: Mode): boolean => {
  const window = openWindow(mode);
  return ['doctor', 'help', 'run'].includes(window?.id ?? '') && window?.overflows !== false;
};

/**
 * The help's rows, in the order it lists them in each group. A binding names
 * its row here, and bindings that do one thing in several places share one.
 */
const HELP = {
  tab: { group: 'Navigate', keys: 'tab', says: 'Next tab' },
  back: { group: 'Navigate', keys: 'shift+tab', says: 'Previous tab' },
  jump: { group: 'Navigate', keys: altCap('1-9'), says: 'Open a tab by its place' },
  bundles: { group: 'Navigate', keys: altCap('b'), says: 'Open the BUNDLES tab' },
  row: { group: 'Navigate', keys: ARROW_KEYS, says: 'Move the cursor' },
  page: { group: 'Navigate', keys: 'pgup pgdn', says: 'Move a page' },
  start: { group: 'Navigate', keys: 'home', says: 'Jump to the top' },
  end: { group: 'Navigate', keys: 'end', says: 'Jump to the bottom' },
  pager: {
    group: 'Navigate',
    keys: 'j k g G',
    says: 'Move a row, or jump to the top or the bottom, in a window, a menu or a preview',
  },
  open: {
    group: 'Navigate',
    keys: 'enter',
    says: 'Open actions or bundles, track a search result, or run a preview',
  },
  mark: { group: 'Select', keys: 'space', says: 'Mark the row, or page down in a window' },
  filter: {
    group: 'Select',
    keys: 'type backspace',
    says: 'Filter the table by name as you type, and take a character off it',
  },
  setting: {
    group: 'Select',
    keys: `${GLYPHS.left}${GLYPHS.right}`,
    says: 'Change the setting at the cursor, in Settings',
  },
  update: { group: 'Act', keys: altCap('u'), says: 'Update' },
  updateAll: { group: 'Act', keys: altCap('U'), says: 'Update all outdated' },
  install: { group: 'Act', keys: altCap('i'), says: 'Install' },
  backOut: { group: 'Act', keys: altCap('x'), says: 'Back out a bundle' },
  track: { group: 'Act', keys: altCap('t'), says: 'Track or untrack' },
  search: { group: 'Act', keys: altCap('s'), says: 'Search, then install or track' },
  check: {
    group: 'Act',
    keys: altCap('r'),
    says: 'Check again, run the doctor again, or reinstall in the actions',
  },
  refresh: {
    group: 'Act',
    keys: altCap('R'),
    says: 'Refresh: check for updates, or rescan for new packages',
  },
  rescan: { group: 'Act', keys: 'n', says: 'Rescan for new packages, in Refresh' },
  selfUpdate: {
    group: 'Act',
    keys: altCap('M'),
    says: 'Update macup itself, when a newer version is out',
  },
  confirm: { group: 'Act', keys: 'y', says: 'Confirm a question, or copy a finished update' },
  uninstall: { group: 'Act', keys: 'd', says: 'Uninstall, in the actions' },
  view: { group: 'View', keys: altCap('a'), says: 'Tracked or all installed' },
  subtype: { group: 'View', keys: altCap('e'), says: 'Show the next subtype, or all of them' },
  output: { group: 'View', keys: altCap('o'), says: 'Open the run window on the last output' },
  theme: { group: 'View', keys: `${altCap('c')} ${altCap('C')}`, says: 'Next or previous theme' },
  info: {
    group: 'View',
    keys: altCap('I'),
    says: 'Show or hide what the plugin says about the package, or the bundle card',
  },
  escape: {
    group: 'View',
    keys: 'esc',
    says: 'Close the window or menu, go back, clear the filter or the marks, or quit',
  },
  quit: {
    group: 'View',
    keys: altCap('q'),
    says: 'Close the window, or quit as esc and ctrl+c do',
  },
  doctor: { group: 'Windows', keys: altCap('D'), says: 'Check the setup and show how to fix it' },
  system: { group: 'Windows', keys: altCap('S'), says: 'Show the facts about this Mac' },
  about: {
    group: 'Windows',
    keys: altCap('A'),
    says: 'Show the version, the author and the homepage',
  },
  star: { group: 'Windows', keys: 's', says: 'Star macup on GitHub, in About' },
  fixIds: {
    group: 'Windows',
    keys: 'f',
    says: 'Write the IDs of the App Store apps the doctor names, in Doctor',
  },
  settings: {
    group: 'Windows',
    keys: altCap(','),
    says: 'Settings: the plugins, the theme, pills and notify',
  },
  help: { group: 'Windows', keys: altCap('?'), says: 'Show this help' },
} as const satisfies Record<string, HelpRow>;

/** The key that runs one menu entry inside its menu, and the entry's help row. */
interface MenuKey {
  readonly key: string;
  readonly help: HelpRow;
}

/**
 * The key that runs each entry of the Actions menu inside it (`actions.ts`),
 * and its help row. The menu is modal, so its keys stay bare, and Alt with
 * one acts as it does (#558). An entry that does what its key does on the
 * table shares that key's row. On the table alt+r checks again and d does
 * nothing, so their rows name the menu too (#534).
 */
const ACTION_KEYS: Readonly<Record<ActionId, MenuKey>> = {
  update: { key: 'u', help: HELP.update },
  install: { key: 'i', help: HELP.install },
  reinstall: { key: 'r', help: HELP.check },
  track: { key: 't', help: HELP.track },
  untrack: { key: 'x', help: HELP.track },
  info: { key: 'I', help: HELP.info },
  uninstall: { key: 'd', help: HELP.uninstall },
};

/** The key that runs an Actions menu entry, which its Alt cap shows (#535). */
export const actionKey = (id: ActionId): string => ACTION_KEYS[id].key;

/**
 * The key that runs each entry of the Refresh menu inside it (#677), and its
 * help row. Check for updates takes r, as alt+r checks on the table.
 */
const REFRESH_KEYS: Readonly<Record<RefreshId, MenuKey>> = {
  check: { key: 'r', help: HELP.check },
  rescan: { key: 'n', help: HELP.rescan },
};

/** The key that runs a Refresh menu entry, which its Alt cap shows (#535). */
export const refreshKey = (id: RefreshId): string => REFRESH_KEYS[id].key;

/**
 * The key that opens the Refresh menu with Alt, which the top bar's Refresh
 * button sends when clicked (#677). A capital, so alt+r keeps the check.
 */
export const REFRESH_KEY = 'R';

/**
 * The key that asks to update macup itself with Alt, which the top bar's
 * Update macup button sends when clicked (ADR 0098). M for macup, and a
 * capital as the other top bar keys are.
 */
export const SELF_UPDATE_KEY = 'M';

/**
 * Whether the Update macup button and its key act: a newer macup is out and
 * no verb runs. The button's faint state reads it too.
 */
export const selfUpdates = (mode: Pick<Mode, 'running' | 'selfUpdate'>): boolean =>
  mode.selfUpdate === true && !mode.running;

/** The keys of Update all's and Uninstall's dialogs: yes runs it, no closes it. */
export const DIALOG_KEYS = { yes: 'y', no: 'n' } as const;

/**
 * The keys of the Actions row's buttons (layout H), the Display row's section
 * control (#447) and subtype control, the run window's Copy button,
 * About's Star on GitHub button (#564) and the Doctor window's Fix IDs
 * button (#730). A click sends Alt with the key
 * ({@link altCap}). Install takes i on a package table and on the BUNDLES
 * tab alike.
 */
export const BUTTON_KEYS = {
  update: 'u',
  updateAll: 'U',
  track: 't',
  search: 's',
  install: 'i',
  backOut: 'x',
  view: 'a',
  subtype: 'e',
  copy: 'y',
  star: 's',
  fixIds: 'f',
} as const;

/**
 * The keys that open each window with Alt, which its top bar button sends
 * when clicked (#446). Capitals, so a, s and d keep their own keys.
 */
export const WINDOW_KEYS = {
  doctor: 'D',
  system: 'S',
  help: '?',
  about: 'A',
  settings: ',',
} as const;

/**
 * The key that shows or hides the Info sidebar with Alt, which the INFO tab
 * sends when clicked (#497). A capital, so i keeps Install.
 */
export const INFO_KEY = 'I';

/** The key that opens the BUNDLES tab with Alt (layout H). */
export const BUNDLES_KEY = 'b';

/**
 * The keys a held Alt shows as caps on the screen: the Actions row's buttons,
 * the Display card's controls, the top bar's windows and the INFO and BUNDLES
 * tabs. Rescan, Refresh's menu, Output and Quit have no cap, so the shortcuts
 * bar keeps theirs.
 */
const CAPPED_KEYS: readonly string[] = [
  BUTTON_KEYS.search,
  BUTTON_KEYS.update,
  BUTTON_KEYS.updateAll,
  BUTTON_KEYS.track,
  BUTTON_KEYS.install,
  BUTTON_KEYS.backOut,
  BUTTON_KEYS.view,
  BUTTON_KEYS.subtype,
  ...Object.values(WINDOW_KEYS),
  INFO_KEY,
  BUNDLES_KEY,
];

/** The keys that open a tab by its place in the bar with Alt, the first tab first. */
const TAB_DIGITS: readonly string[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** The key that opens the tab at `index` in the bar, counted from 0, or none past the ninth. */
export const tabKey = (index: number): string | undefined => TAB_DIGITS[index];

/** The scroll keys by kind, and the moves each kind makes. */
const SCROLL_KINDS = {
  row: ['row-down', 'row-up'],
  page: ['page-down', 'page-up'],
  start: ['start'],
  end: ['end'],
} as const satisfies Record<'row' | 'page' | 'start' | 'end', readonly ScrollMove[]>;

type Hint = NonNullable<Binding['hint']>;

/**
 * The drop place of a window's, a menu's or a dialog's own keys, such as
 * enter Run or ←→ Change. A place puts them on the left of the bar, as the
 * main screen's keys are, and leaves the right end to esc and Quit, which
 * never drop. They are the last to drop.
 */
const OWN_KEY_DROP = 20;

/** Whether a hint's cap is one character a table would type into its filter, as `g` is. */
const typesCap = (cap: string): boolean =>
  printable({ name: '', shift: false, ctrl: false, sequence: cap });

/**
 * A layer's scroll keys, found through `scrollMove`, with the hints `hinted`
 * gives each kind of them, the action a move makes, and when they act. The
 * letters among them, j, k, g and G, move only on a layer that takes `letters`:
 * on a table they type into the filter (#558).
 */
const scrollBindings = (
  layer: LayerId,
  act: (move: ScrollMove) => Action,
  hinted: Partial<Record<keyof typeof SCROLL_KINDS, Hint>>,
  live: (mode: Mode) => boolean = always,
  letters = false,
): Binding[] =>
  (Object.keys(SCROLL_KINDS) as (keyof typeof SCROLL_KINDS)[]).flatMap((kind) => {
    const these: readonly ScrollMove[] = SCROLL_KINDS[kind];
    const hint = hinted[kind];
    // A letter's hint goes on the letters' binding, which takes its key.
    const lettered = hint !== undefined && typesCap(hint.cap);
    const binding = (typing: boolean, help: HelpRow, shown: Hint | undefined): Binding => ({
      layer,
      takes: (key) => moves(...these)(key) && printable(key) === typing,
      live,
      // takes() has matched, so the key moves, and the fallback never applies.
      action: (_mode, key) => act(scrollMove(key) ?? (these[0] as ScrollMove)),
      ...(shown === undefined ? {} : { hint: shown }),
      help,
    });
    const keys = binding(false, HELP[kind], lettered ? undefined : hint);
    return letters ? [keys, binding(true, HELP.pager, lettered ? hint : undefined)] : [keys];
  });

/** q, which quits from a modal layer, as Alt with q does at a table. */
const quits = (layer: LayerId): Binding => ({
  layer,
  takes: named('q'),
  live: always,
  action: () => ({ kind: 'quit' }),
  hint: { cap: 'q', word: 'Quit' },
  help: HELP.quit,
});

/**
 * A table's filter (#558): a key that types a character adds it, Escape
 * clears it, and Backspace takes a character off it.
 */
const filters = (layer: LayerId, filtered: (mode: Mode) => boolean): Binding[] => [
  {
    layer,
    takes: printable,
    live: always,
    action: () => ({ kind: 'type' }),
    hint: { cap: 'type', word: 'Filter', drop: 10 },
    help: HELP.filter,
  },
  {
    layer,
    takes: named('escape'),
    live: filtered,
    action: () => ({ kind: 'clear-filter' }),
    hint: { cap: 'esc', word: 'Clear', drop: 10 },
    help: HELP.escape,
  },
  {
    layer,
    takes: named('backspace'),
    live: filtered,
    action: () => ({ kind: 'type' }),
    help: HELP.filter,
  },
];

/**
 * The matcher and help row for each key that runs a preview, in one place so
 * neither can be missed. Enter shares the row of what it does elsewhere, so
 * the help lists it once (#446), and a back-out's y shares the untrack's row.
 */
const PREVIEW_KEYS = {
  enter: { takes: isReturn, help: HELP.open },
  y: { takes: named('y'), help: HELP.confirm },
} as const satisfies Record<
  (typeof PREVIEW_CONFIRM)[BundlePreview['verb']],
  Pick<Binding, 'takes' | 'help'>
>;

/** The preview open, when one is. */
const previewing = (mode: Mode) => (mode.modal?.kind === 'preview' ? mode.modal : undefined);

/** Alt with i, u or x on the bundles tab, which runs `verb` while no other verb runs. U is not a key there. */
const bundleVerb = (
  name: string,
  verb: BundleVerb,
  word: string,
  drop: number,
  help: HelpRow,
): Binding => ({
  layer: 'bundle-verbs',
  takes: alt(name),
  live: idle,
  action: () => ({ kind: 'bundle-verb', verb }),
  hint: { cap: altCap(name), word, drop },
  help,
});

/**
 * A confirm dialog's keys: esc and n answer no, enter presses the focused
 * button, y answers yes, and an arrow or tab moves the focus.
 */
const dialog = (
  layer: Extract<
    LayerId,
    'confirm-all' | 'confirm-uninstall' | 'confirm-self-update' | 'confirm-quit'
  >,
  word: string,
  yes: Action,
): Binding[] => [
  {
    layer,
    takes: (key) => key.name === 'escape' || key.name === DIALOG_KEYS.no,
    live: always,
    action: () => ({ kind: 'cancel-dialog' }),
    hint: { cap: 'esc', word: 'Cancel' },
    help: HELP.escape,
  },
  {
    layer,
    takes: isReturn,
    live: always,
    action: () => ({ kind: 'press-dialog' }),
    hint: { cap: 'enter', word: 'Choose', drop: OWN_KEY_DROP },
    help: HELP.confirm,
  },
  {
    layer,
    takes: named(DIALOG_KEYS.yes),
    live: always,
    action: () => yes,
    hint: { cap: DIALOG_KEYS.yes, word, drop: OWN_KEY_DROP },
    help: HELP.confirm,
  },
  {
    layer,
    takes: (key) => ['left', 'right', 'up', 'down', 'tab'].includes(key.name),
    live: always,
    action: () => ({ kind: 'dialog-focus' }),
    help: HELP.row,
  },
  // The quit dialog's y already says Quit, so its q quits with no hint of its own.
  layer === 'confirm-quit' ? { ...quits(layer), hint: undefined } : quits(layer),
];

/** The id of each menu's entries, by the menu's layer. */
interface MenuEntryId {
  readonly actions: ActionId;
  readonly refresh: RefreshId;
}

/** A menu's layer, which names the kinds of the actions its keys send (#683). */
type MenuLayer = Extract<LayerId, keyof MenuEntryId>;

/** The action a menu's key sends for `part`, whose kind is the menu's layer then the part. */
type MenuAction<L extends MenuLayer, Part extends string> = Extract<
  Action,
  { readonly kind: `${L}-${Part}` }
>;

/**
 * What a menu's keys send. Each kind comes from the menu's layer, so the
 * typecheck refuses one menu's actions passed to the other's factory (#683).
 */
interface MenuActs<L extends MenuLayer> {
  readonly close: MenuAction<L, 'close'>;
  readonly move: (step: 1 | -1) => MenuAction<L, 'move'>;
  readonly run: MenuAction<L, 'run'>;
  readonly key: (id: MenuEntryId[L]) => MenuAction<L, 'key'>;
}

/**
 * A menu's keys (#445, #677): esc closes it, the arrows move its highlight,
 * enter runs the highlighted entry, an entry's key runs that entry, and q
 * quits. The menu holds every other key. Esc comes first, so a narrow hint
 * line keeps it. Esc and the arrows act at any time; enter and the entries'
 * keys act only while `live` holds.
 */
const menu = <L extends MenuLayer>(
  layer: L,
  keys: Readonly<Record<MenuEntryId[NoInfer<L>], MenuKey>>,
  live: (mode: Mode) => boolean,
  acts: MenuActs<NoInfer<L>>,
): Binding[] => [
  {
    layer,
    takes: named('escape'),
    live: always,
    action: () => acts.close,
    hint: { cap: 'esc', word: 'Close' },
    help: HELP.escape,
  },
  {
    layer,
    takes: moves('row-down'),
    live: always,
    action: () => acts.move(1),
    hint: { cap: ARROW_KEYS, word: 'Move', drop: OWN_KEY_DROP },
    help: HELP.row,
  },
  {
    layer,
    takes: moves('row-up'),
    live: always,
    action: () => acts.move(-1),
    help: HELP.row,
  },
  {
    layer,
    takes: isReturn,
    live,
    action: () => acts.run,
    hint: { cap: 'enter', word: 'Run', drop: OWN_KEY_DROP },
    help: HELP.open,
  },
  ...(Object.entries(keys) as [MenuEntryId[L], MenuKey][]).map(
    ([id, { key, help }]): Binding => ({
      layer,
      takes: typed(key),
      live,
      action: () => acts.key(id),
      help,
    }),
  ),
  quits(layer),
];

/** The menu factory's type, which the type-level test calls to prove it refuses a swapped kind (#683). */
export type MenuFactory = typeof menu;

/**
 * Every binding, in the order the hint line shows them. The help lists its
 * rows in {@link HELP}'s order instead. The drop ranks keep `alt+? Help`
 * and `alt+q Quit` at every width, drop shift+tab first and the arrows last.
 */
const BINDINGS: readonly Binding[] = [
  {
    layer: 'global',
    takes: (key) => key.name === 'tab' && !key.shift,
    live: always,
    action: () => ({ kind: 'tab', step: 1 }),
    hint: { cap: 'tab', word: 'Plugin', drop: 8 },
    help: HELP.tab,
  },
  {
    layer: 'global',
    takes: (key) => key.name === 'tab' && key.shift,
    live: always,
    action: () => ({ kind: 'tab', step: -1 }),
    hint: { cap: 'shift+tab', word: 'Back', drop: 1 },
    help: HELP.back,
  },
  {
    layer: 'global',
    takes: (key) => key.meta === true && TAB_DIGITS.includes(char(key)),
    live: always,
    action: (_mode, key) => ({ kind: 'open-tab', index: TAB_DIGITS.indexOf(char(key)) }),
    hint: { cap: altCap('1-9'), word: 'Tab', drop: 2 },
    help: HELP.jump,
  },
  {
    layer: 'global',
    takes: alt(BUNDLES_KEY),
    live: always,
    action: () => ({ kind: 'open-bundles' }),
    hint: { cap: altCap(BUNDLES_KEY), word: 'Bundles', drop: 1 },
    help: HELP.bundles,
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
    help: HELP.mark,
  },
  // The filter and the view change only what the table shows, so they act while a verb runs.
  ...filters('table', (mode) => table(mode)?.filtered === true),
  {
    layer: 'table',
    takes: alt(BUTTON_KEYS.update),
    live: idle,
    action: () => ({ kind: 'update' }),
    hint: { cap: altCap(BUTTON_KEYS.update), word: 'Update', drop: 11 },
    help: HELP.update,
  },
  {
    layer: 'table',
    takes: alt(BUTTON_KEYS.updateAll),
    live: idle,
    action: () => ({ kind: 'update-all' }),
    hint: { cap: altCap(BUTTON_KEYS.updateAll), word: 'All', drop: 4 },
    help: HELP.updateAll,
  },
  {
    layer: 'table',
    takes: alt(BUTTON_KEYS.install),
    live: idle,
    action: () => ({ kind: 'install' }),
    hint: { cap: altCap(BUTTON_KEYS.install), word: 'Install', drop: 5 },
    help: HELP.install,
  },
  // In the tracked view every row is tracked, so alt+t there untracks.
  {
    layer: 'table',
    takes: isReturn,
    live: idle,
    action: () => ({ kind: 'open-actions' }),
    hint: { cap: 'enter', word: 'Actions', drop: 7 },
    help: HELP.open,
  },
  // The cursor in the bundle card (layout H): Escape takes it back to the
  // bundle table, the scroll keys move it through the card's packages, and
  // Enter opens the Actions menu for the package at it. Enter ranks with the
  // table's Enter, so the one key to act shows at 80 columns.
  {
    layer: 'bundle-open',
    takes: named('escape'),
    live: always,
    action: () => ({ kind: 'bundle-cursor', step: { kind: 'back' } }),
    hint: { cap: 'esc', word: 'Back', drop: 9 },
    help: HELP.escape,
  },
  ...scrollBindings(
    'bundle-open',
    (move) => ({ kind: 'bundle-cursor', step: { kind: 'move', move } }),
    {
      row: { cap: ARROW_KEYS, word: 'Move', drop: 8 },
    },
  ),
  {
    layer: 'bundle-open',
    takes: isReturn,
    live: idle,
    action: () => ({ kind: 'open-actions' }),
    hint: { cap: 'enter', word: 'Actions', drop: 10 },
    help: HELP.open,
  },
  // The bundle table: the scroll keys move its cursor, Enter opens the bundle
  // at it, and a typed key filters it by name (#558). Enter ranks with the
  // filter, so the one key into a bundle shows at 80 columns, and shows only
  // while there is a bundle to open (#447).
  ...scrollBindings(
    'bundle-table',
    (move) => ({ kind: 'bundle-cursor', step: { kind: 'move', move } }),
    {
      row: { cap: ARROW_KEYS, word: 'Move', drop: 9 },
    },
  ),
  ...filters('bundle-table', bundleFiltered),
  {
    layer: 'bundle-table',
    takes: isReturn,
    live: hasBundles,
    action: () => ({ kind: 'bundle-cursor', step: { kind: 'open' } }),
    hint: { cap: 'enter', word: 'Open', drop: 10 },
    help: HELP.open,
  },
  // alt+c follows enter in the hint line, and its rank ties with alt+t's and
  // comes first, so `alt+c Theme` shows before it (#535).
  {
    layer: 'global',
    takes: alt('c'),
    live: always,
    action: () => ({ kind: 'theme', step: 1 }),
    hint: { cap: altCap('c'), word: 'Theme', drop: 9 },
    help: HELP.theme,
  },
  {
    layer: 'global',
    takes: alt('C'),
    live: always,
    action: () => ({ kind: 'theme', step: -1 }),
    help: HELP.theme,
  },
  {
    layer: 'table',
    takes: alt(BUTTON_KEYS.track),
    live: (mode) => canTrack(mode) && idle(mode),
    action: () => ({ kind: 'track' }),
    hint: {
      cap: altCap(BUTTON_KEYS.track),
      word: (mode) => (trackedView(mode) ? 'Untrack' : 'Track'),
      drop: 9,
    },
    help: HELP.track,
  },
  {
    layer: 'table',
    takes: alt(BUTTON_KEYS.search),
    live: (mode) => table(mode)?.searchable === true && idle(mode),
    action: () => ({ kind: 'search' }),
    hint: { cap: altCap(BUTTON_KEYS.search), word: 'Search', drop: 6 },
    help: HELP.search,
  },
  // A tab with no backend to search offers no alt+s, and says so when it is pressed (#332).
  {
    layer: 'table',
    takes: alt(BUTTON_KEYS.search),
    live: (mode) => table(mode)?.searchable === false && idle(mode),
    action: () => ({ kind: 'no-search' }),
    help: HELP.search,
  },
  {
    layer: 'table',
    takes: alt('r'),
    live: idle,
    action: () => ({ kind: 'check' }),
    hint: { cap: altCap('r'), word: 'Check', drop: 3 },
    help: HELP.check,
  },
  // alt+a names the view it switches to.
  {
    layer: 'table',
    takes: alt(BUTTON_KEYS.view),
    live: canTrack,
    action: () => ({ kind: 'view' }),
    hint: { cap: altCap(BUTTON_KEYS.view), word: 'View', drop: 7 },
    help: HELP.view,
  },
  // alt+e steps the subtype control, where the tab shows one.
  {
    layer: 'table',
    takes: alt(BUTTON_KEYS.subtype),
    live: (mode) => table(mode)?.subtyped === true,
    action: () => ({ kind: 'subtype' }),
    hint: { cap: altCap(BUTTON_KEYS.subtype), word: 'Subtype', drop: 7 },
    help: HELP.subtype,
  },
  // Under either: Alt with i, u and x acts on the open bundle, else the one at
  // the cursor, and Alt with r reads the bundles and checks every backend again. One verb
  // runs at a time, as on every tab, but the cursor keys above still act.
  // Back out ranks with Install, its opposite (#447). Where the hint line
  // drops it, the Actions row's Back out button still offers it (layout H).
  bundleVerb(BUTTON_KEYS.install, 'bundle-install', 'Install', 7, HELP.install),
  bundleVerb('u', 'bundle-update', 'Update', 6, HELP.update),
  bundleVerb(BUTTON_KEYS.backOut, 'bundle-uninstall', 'Back out', 7, HELP.backOut),
  {
    layer: 'bundle-verbs',
    takes: alt('r'),
    live: idle,
    action: () => ({ kind: 'read-bundles' }),
    hint: { cap: altCap('r'), word: 'Check', drop: 3 },
    help: HELP.check,
  },
  {
    layer: 'global',
    takes: alt('o'),
    live: (mode) => mode.output === true,
    action: () => ({ kind: 'output' }),
    hint: { cap: altCap('o'), word: 'Output', drop: 2 },
    help: HELP.output,
  },
  // Alt with I shows the Info sidebar, or its window where the screen is too
  // narrow, and hides it again, wherever `hasInfo` in `info.ts` says Info
  // has something to show (#497, #561, #597). Its hint shares Doctor's rank
  // and outranks System's, and a tie keeps the order of this list, so a
  // narrowing line drops Doctor and System, to its right, first, and keeps
  // alt+U All, to its left, as long as before (#555).
  {
    layer: 'global',
    takes: alt(INFO_KEY),
    live: (mode) => mode.info,
    action: () => ({ kind: 'info' }),
    hint: { cap: altCap(INFO_KEY), word: 'Info', drop: 4 },
    help: HELP.info,
  },
  // The windows the top bar's buttons open too (#446). The bottom bar names
  // Doctor and System before Help (#543), and leaves About to its button.
  ...(
    [
      [WINDOW_KEYS.doctor, 'doctor', HELP.doctor, { word: 'Doctor', drop: 4 }],
      [WINDOW_KEYS.system, 'system', HELP.system, { word: 'System', drop: 3 }],
      [WINDOW_KEYS.about, 'about', HELP.about, undefined],
      [WINDOW_KEYS.settings, 'settings', HELP.settings, { word: 'Settings', drop: 9 }],
    ] as const
  ).map(
    ([key, window, help, hint]): Binding => ({
      layer: 'global',
      takes: alt(key),
      live: always,
      action: () => ({ kind: 'open-window', window }),
      ...(hint === undefined ? {} : { hint: { cap: altCap(key), ...hint } }),
      help,
    }),
  ),
  {
    layer: 'global',
    takes: alt(WINDOW_KEYS.help),
    live: always,
    action: () => ({ kind: 'open-window', window: 'help' }),
    hint: { cap: altCap(WINDOW_KEYS.help), word: 'Help' },
    help: HELP.help,
  },
  // The Refresh button's menu (#677), with no hint: its button shows it.
  {
    layer: 'global',
    takes: alt(REFRESH_KEY),
    live: refreshes,
    action: () => ({ kind: 'open-refresh' }),
    help: HELP.refresh,
  },
  // macup's own update (ADR 0098), with no hint: its orange button shows it,
  // and only while a newer macup is out.
  {
    layer: 'global',
    takes: alt(SELF_UPDATE_KEY),
    live: selfUpdates,
    action: () => ({ kind: 'self-update' }),
    help: HELP.selfUpdate,
  },
  {
    layer: 'global',
    takes: alt('q'),
    live: always,
    action: () => ({ kind: 'quit' }),
    hint: { cap: altCap('q'), word: 'Quit' },
    help: HELP.quit,
  },
  // Under every tab, Escape steps back (#558): once the layers above have
  // taken it, an open bundle or a table's filter, it clears the
  // marks, then quits.
  {
    layer: 'back',
    takes: named('escape'),
    live: (mode) => table(mode)?.marked === true,
    action: () => ({ kind: 'clear-marks' }),
    help: HELP.escape,
  },
  {
    layer: 'back',
    takes: named('escape'),
    live: always,
    action: () => ({ kind: 'quit' }),
    help: HELP.escape,
  },
  // Ctrl-C quits from every mode, a modal one included.
  {
    layer: 'system',
    takes: (key) => key.ctrl && key.name === 'c',
    live: always,
    action: () => ({ kind: 'quit' }),
    help: HELP.quit,
  },
  // An untrack waiting to be confirmed: y untracks, q quits, and any other key cancels.
  {
    layer: 'confirm',
    takes: named('y'),
    live: always,
    action: () => ({ kind: 'untrack' }),
    hint: { cap: 'y', word: 'Untrack', drop: OWN_KEY_DROP },
    help: HELP.confirm,
  },
  {
    layer: 'confirm',
    takes: named('escape'),
    live: always,
    action: () => ({ kind: 'cancel' }),
    hint: { cap: 'esc', word: 'Cancel' },
    help: HELP.escape,
  },
  quits('confirm'),
  // The catch-all cancels as Escape does, so it shares Escape's row.
  {
    layer: 'confirm',
    takes: always,
    live: always,
    action: () => ({ kind: 'cancel' }),
    help: HELP.escape,
  },
  // The Actions menu (#445): every entry acts at any time.
  ...menu('actions', ACTION_KEYS, always, {
    close: { kind: 'actions-close' },
    move: (step) => ({ kind: 'actions-move', step }),
    run: { kind: 'actions-run' },
    key: (id) => ({ kind: 'actions-key', id }),
  }),
  // The Refresh menu (#677): its entries act only while no verb and no check
  // runs, as its button does.
  ...menu('refresh', REFRESH_KEYS, refreshes, {
    close: { kind: 'refresh-close' },
    move: (step) => ({ kind: 'refresh-move', step }),
    run: { kind: 'refresh-run' },
    key: (id) => ({ kind: 'refresh-key', id }),
  }),
  // Update all's dialog (#445) and Uninstall's (#534): each holds every key but these, esc first.
  ...dialog('confirm-all', 'Update', { kind: 'confirm-all' }),
  ...dialog('confirm-uninstall', 'Uninstall', { kind: 'uninstall' }),
  // The dialog that asks before macup updates itself (ADR 0098).
  ...dialog('confirm-self-update', 'Update', { kind: 'confirm-self-update' }),
  // The dialog that asks before the close button or a quitting key quits while a verb runs (layout H).
  ...dialog('confirm-quit', 'Quit', { kind: 'quit' }),
  // The window on top holds every other key (#446). esc and q close it, ?
  // closes the help too, a pager's scroll keys and space move through its
  // lines, r runs the doctor again, y copies a finished update, and s in
  // About opens macup's GitHub page (#564). Each stays bare, and Alt with
  // it acts the same (#558). The bottom bar shows these keys, since no
  // window shows hints of its own.
  {
    layer: 'window',
    takes: (key) => key.name === 'escape' || key.name === 'q',
    live: always,
    action: () => ({ kind: 'close-window' }),
    hint: { cap: 'esc', word: 'Close' },
    help: HELP.escape,
  },
  {
    layer: 'window',
    takes: typed(WINDOW_KEYS.help),
    live: (mode) => openWindow(mode)?.id === 'help',
    action: () => ({ kind: 'close-window' }),
    help: HELP.help,
  },
  {
    layer: 'window',
    takes: typed(INFO_KEY),
    live: (mode) => openWindow(mode)?.id === 'info',
    action: () => ({ kind: 'close-window' }),
    help: HELP.info,
  },
  // Settings (ADR 0099): the arrows move between its plugins, and left and
  // right step the setting at the cursor. A setting changes only
  // while no verb runs, and the window says why.
  {
    layer: 'window',
    takes: moves('row-down'),
    live: settingsOpen,
    action: () => ({ kind: 'settings-move', step: 1 }),
    hint: { cap: ARROW_KEYS, word: 'Move', drop: 2 },
    help: HELP.row,
  },
  {
    layer: 'window',
    takes: moves('row-up'),
    live: settingsOpen,
    action: () => ({ kind: 'settings-move', step: -1 }),
    help: HELP.row,
  },
  {
    layer: 'window',
    takes: named('right'),
    live: (mode) => settingsOpen(mode) && idle(mode),
    action: () => ({ kind: 'settings-step', step: 1 }),
    hint: { cap: `${GLYPHS.left}${GLYPHS.right}`, word: 'Change', drop: OWN_KEY_DROP },
    help: HELP.setting,
  },
  {
    layer: 'window',
    takes: named('left'),
    live: (mode) => settingsOpen(mode) && idle(mode),
    action: () => ({ kind: 'settings-step', step: -1 }),
    help: HELP.setting,
  },
  {
    layer: 'window',
    takes: named('r'),
    live: (mode) => openWindow(mode)?.id === 'doctor' && openWindow(mode)?.checking !== true,
    action: () => ({ kind: 'run-doctor' }),
    hint: { cap: 'r', word: 'Run again', drop: 6 },
    help: HELP.check,
  },
  {
    layer: 'window',
    takes: named(BUTTON_KEYS.fixIds),
    live: (mode) => openWindow(mode)?.id === 'doctor' && openWindow(mode)?.fixable === true,
    action: () => ({ kind: 'fix-ids' }),
    hint: { cap: BUTTON_KEYS.fixIds, word: 'Fix IDs', drop: 7 },
    help: HELP.fixIds,
  },
  {
    layer: 'window',
    takes: named(BUTTON_KEYS.copy),
    live: (mode) => openWindow(mode)?.id === 'run' && openWindow(mode)?.done === true,
    action: () => ({ kind: 'copy' }),
    hint: { cap: BUTTON_KEYS.copy, word: 'Copy', drop: 7 },
    help: HELP.confirm,
  },
  {
    layer: 'window',
    // Typed, so S, which opens System with Alt elsewhere, does not star.
    takes: typed(BUTTON_KEYS.star),
    live: (mode) => openWindow(mode)?.id === 'about',
    action: () => ({ kind: 'star' }),
    hint: { cap: BUTTON_KEYS.star, word: 'Star on GitHub', drop: OWN_KEY_DROP },
    help: HELP.star,
  },
  ...scrollBindings(
    'window',
    (move) => ({ kind: 'scroll', pane: 'window', move }),
    {
      row: { cap: ARROW_KEYS, word: 'Scroll', drop: 5 },
      page: { cap: 'pgup pgdn', word: 'Page', drop: 4 },
      start: { cap: 'g', word: 'Top', drop: 2 },
      // The run window follows its verb's output again on G.
      end: { cap: 'G', word: (mode) => (following(mode) ? 'Follow' : 'End'), drop: 3 },
    },
    pages,
    true,
  ),
  {
    layer: 'window',
    takes: named('space'),
    live: pages,
    action: () => ({ kind: 'scroll', pane: 'window', move: 'page-down' }),
    hint: { cap: 'space', word: 'Page down', drop: 1 },
    help: HELP.mark,
  },
  // A bundle's preview, while it is planned or shows. Once it shows, the key
  // PREVIEW_CONFIRM names runs it, Enter for an install and y for a back-out,
  // so a bare Enter backs nothing out (ADR 0039), and the scroll keys scroll
  // it. Escape drops it at either step, and q quits.
  ...(Object.keys(PREVIEW_CONFIRM) as BundlePreview['verb'][]).map(
    (verb): Binding => ({
      layer: 'preview',
      ...PREVIEW_KEYS[PREVIEW_CONFIRM[verb]],
      live: (mode) => previewing(mode)?.verb === verb && previewing(mode)?.shows === true,
      action: () => ({ kind: 'run-preview' }),
      hint: { cap: PREVIEW_CONFIRM[verb], word: PREVIEW_ACTION[verb], drop: OWN_KEY_DROP },
    }),
  ),
  ...scrollBindings(
    'preview',
    (move) => ({ kind: 'scroll', pane: 'preview', move }),
    { row: { cap: ARROW_KEYS, word: 'Scroll', drop: 1 } },
    (mode) => previewing(mode)?.shows === true,
    true,
  ),
  {
    layer: 'preview',
    takes: named('escape'),
    live: always,
    action: () => ({ kind: 'cancel-preview' }),
    hint: { cap: 'esc', word: 'Cancel' },
    help: HELP.escape,
  },
  quits('preview'),
  // Alt with I shows or hides the Info sidebar for the highlighted search
  // result, once there is a result highlighted (#561, #597). Its hint drops
  // before the results' own, which `overlayHints` ranks from 2 (#598).
  {
    layer: 'overlay',
    takes: alt(INFO_KEY),
    live: (mode) => mode.info,
    action: () => ({ kind: 'info' }),
    hint: { cap: altCap(INFO_KEY), word: 'Info', drop: 1 },
    help: HELP.info,
  },
  // The search overlay takes every other key but Ctrl-C, and its hook reads
  // it. Its hint line follows its step ({@link overlayHints}).
  {
    layer: 'overlay',
    takes: always,
    live: always,
    action: () => ({ kind: 'search-key' }),
    help: HELP.open,
  },
  // The first-run wizard takes every key but Ctrl-C, and its hook reads it
  // (#673). Its hint line follows its step ({@link wizardHints}).
  {
    layer: 'wizard',
    takes: always,
    live: always,
    action: () => ({ kind: 'wizard-key' }),
    help: HELP.open,
  },
  // The rescan window takes every key but Ctrl-C, and its hook reads it
  // (#677). Its hint line follows its scans ({@link rescanHints}).
  {
    layer: 'rescan',
    takes: always,
    live: always,
    action: () => ({ kind: 'rescan-key' }),
    help: HELP.open,
  },
];

/** The layers of the open tab's own keys, from the top. */
function tabLayers(tab: Tab): readonly LayerId[] {
  switch (tab.kind) {
    case 'table':
      return ['table'];
    case 'bundles':
      return [tab.open ? 'bundle-open' : 'bundle-table', 'bundle-verbs'];
  }
}

/** The layers a key can reach in a mode, from the top, down to the first modal one. */
function stack(mode: Mode): readonly Layer[] {
  const system: Layer = { id: 'system', modal: false };
  if (mode.modal !== undefined) return [system, { id: mode.modal.kind, modal: true }];
  return [
    system,
    { id: 'global', modal: false },
    ...tabLayers(mode.tab).map((id) => ({ id, modal: false })),
    { id: 'back', modal: false },
  ];
}

/**
 * What `key` does in `mode`, or undefined when it does nothing there. On a
 * table a shortcut is Alt with its key, and a bare key that types a
 * character filters (#558). A Ctrl or Super chord reaches only the system
 * layer, so Ctrl-C quits and no other chord acts as its key (#535).
 */
export function route(mode: Mode, key: Key): Action | undefined {
  const layers = stack(mode);
  const chord = key.ctrl || key.super === true;
  for (const layer of chord ? layers.filter((l) => l.id === 'system') : layers) {
    const binding = BINDINGS.find((b) => b.layer === layer.id && b.takes(key) && b.live(mode));
    if (binding !== undefined) return binding.action(mode, key);
    if (layer.modal) return undefined;
  }
  return undefined;
}

/** A binding's hint as the line shows it in `mode`. */
const keyHint = (hint: Hint, mode: Mode): KeyHint => ({
  key: hint.cap,
  action: typeof hint.word === 'string' ? hint.word : hint.word(mode),
  ...(hint.drop === undefined ? {} : { drop: hint.drop }),
});

/**
 * The hint line for `mode`: every live binding with a hint that a key can
 * reach, in the table's order. A cap shows once, from the top layer that has it, since
 * that layer takes its key. The search overlay's line starts with its step's
 * hints, then its live bindings' hints, such as alt+I Info (#598), the
 * first-run wizard's is its step's hints (#673), and the rescan's its own
 * (#677).
 */
export function hints(mode: Mode): readonly KeyHint[] {
  const own =
    mode.modal?.kind === 'overlay'
      ? overlayHints(mode.modal.overlay)
      : mode.modal?.kind === 'wizard'
        ? wizardHints(mode.modal.wizard)
        : mode.modal?.kind === 'rescan'
          ? rescanHints(mode.modal.rescan)
          : [];
  const reached = new Set(stack(mode).map((l) => l.id));
  const hinted = BINDINGS.filter(
    (b) => b.hint !== undefined && reached.has(b.layer) && b.live(mode),
  );
  const shown = new Set<string>(own.map((h) => h.key));
  // With no window or menu open, the bar leaves out each key that a button,
  // tab or control shows as a cap while Alt is held, so it names only what
  // nothing else on the screen does.
  if (mode.modal === undefined) for (const k of CAPPED_KEYS) shown.add(altCap(k));
  return [
    ...own,
    ...hinted.flatMap(({ hint }) => {
      if (hint === undefined || shown.has(hint.cap)) return [];
      shown.add(hint.cap);
      return [keyHint(hint, mode)];
    }),
  ];
}

/** Every key the Dashboard answers to, by group, each row once, in {@link HELP}'s order. */
export function helpGroups(): readonly HelpGroup[] {
  const used = new Set<HelpRow>(BINDINGS.map((b) => b.help));
  const rows: readonly HelpRow[] = Object.values(HELP).filter((row) => used.has(row));
  return HEADS.map((head) => ({
    head,
    keys: rows.filter((row) => row.group === head).map((row) => [row.keys, row.says] as const),
  }));
}

/** The caps whose key a click on the hint cannot send by its name alone. */
const CAP_KEYS: Readonly<Record<string, Key>> = {
  'shift+tab': { name: 'tab', shift: true, ctrl: false, sequence: '\x1b[Z' },
  space: { name: 'space', shift: false, ctrl: false, sequence: ' ' },
  enter: { name: 'return', shift: false, ctrl: false, sequence: '\r' },
  esc: { name: 'escape', shift: false, ctrl: false, sequence: '\x1b' },
  tab: { name: 'tab', shift: false, ctrl: false, sequence: '\t' },
  end: { name: 'end', shift: false, ctrl: false, sequence: '' },
};

/**
 * The key a click on the hint with cap `cap` sends (#445), so a clicked hint
 * goes through {@link route} as its key does. An `alt+` cap sends Alt with
 * its key (#558). A cap that names more than one key, as the arrows' and
 * `1-9` do, sends none.
 */
export function hintKey(cap: string): Key | undefined {
  const bare = cap.replace(/^alt\+/, '');
  if (bare !== cap) {
    const key = hintKey(bare);
    return key === undefined ? undefined : { ...key, meta: true };
  }
  const special = CAP_KEYS[cap];
  if (special !== undefined) return special;
  if ([...cap].length !== 1) return undefined;
  const lower = cap.toLowerCase();
  return { name: lower, shift: cap !== lower, ctrl: false, sequence: cap };
}
