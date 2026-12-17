/**
 * The Actions row (layout H, ADR 0100): one row of buttons under the cards,
 * with no card, across both columns. It takes the Selected card's place.
 *
 * On a package tab it holds Rescan, Search, Update all with the tab's
 * outdated count, Track in All installed or Untrack in Tracked, and Update.
 * Search is dead on a tab where no plugin can search (ADR 0107). On the BUNDLES tab
 * it holds Rescan, Install bundle and Back out. Each button but Rescan sends
 * its key with Alt when clicked, as the key map routes it, and shows that key
 * while Alt is held.
 *
 * A button with nothing to do is dead: drawn faint, and it takes no click.
 * Track is dead on a package the applist tracks already, and Back out on a
 * bundle the applist does not adopt. While a verb runs, every verb button is
 * dead, but the one that stands for the running verb while its window is
 * closed: its label ends in an ellipsis, its fill is a progress bar, and a
 * click opens the window again.
 *
 * Each button's fill shows what it does, the `risk` scheme the owner chose:
 * the good colour for what adds, the warning colour for what changes many
 * packages, the bad colour for what takes away, and no fill for the rest.
 * All the buttons have one width, measured from the longest label the row can
 * show, room for a running label's ellipsis included, and cut to the room
 * the row gives them.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { BUTTON_KEYS } from './keymap';
import { BUTTON_PADDING, CONTROL_GAP, PILL_CAP } from './layout';
import { type Row, type TableView, updateApplies } from './rows';
import type { VerbRequest } from './session';

/** What a button does, which its fill shows. */
export type ActionKind = 'add' | 'bulk' | 'remove' | 'plain';

/** The role each kind fills its button with. A plain button takes the faint fill. */
export const ACTION_FILLS: Readonly<Record<ActionKind, 'good' | 'warning' | 'bad' | undefined>> = {
  add: 'good',
  bulk: 'warning',
  remove: 'bad',
  plain: undefined,
};

/** One button of the Actions row. */
export interface ActionButton {
  readonly label: string;
  /**
   * A shorter label for a button too narrow for `label`, which says nothing
   * the screen does not say elsewhere: Update all without the count the
   * tab's marker gives.
   */
  readonly short?: string;
  /** The key a click sends with Alt, shown while Alt is held. Rescan has none. */
  readonly key?: string;
  readonly kind: ActionKind;
  /** Whether it has something to do, so it takes a click. */
  readonly live: boolean;
  /** Whether it acts on the whole list, so it sits under the list beside a docked side card. */
  readonly list: boolean;
  /** The verbs it stands for, so it shows the run while one runs with its window closed. */
  readonly verbs: readonly VerbRequest['verb'][];
}

/** The Rescan button's label, which the Refresh menu's entry runs too (#677). */
export const RESCAN_LABEL = 'Rescan';

/** Rescan, first on every tab: it opens the rescan window while no verb and no check runs. */
const rescan = (busy: boolean): ActionButton => ({
  label: RESCAN_LABEL,
  kind: 'plain',
  live: !busy,
  list: true,
  verbs: ['rescan'],
});

/** What a package tab's buttons read. */
export interface PackageTab {
  /** Whether the tab shows what the applist tracks, or everything installed. */
  readonly view: TableView;
  /** The tracked packages on the tab with an update, which Update all updates. */
  readonly outdated: number;
  /** The rows a verb acts on: the marked rows, or else the row at the cursor. */
  readonly targets: readonly Pick<Row, 'backend' | 'tracked' | 'state'>[];
  /** Whether a backend tracks packages, so its rows can be tracked and untracked. */
  readonly tracks: (backend: string) => boolean;
  /** Whether a plugin on the tab can search its registry (ADR 0107). */
  readonly searchable: boolean;
  /** Whether a verb runs. */
  readonly running: boolean;
  /** Whether a verb or a check runs, which Rescan waits for. */
  readonly busy: boolean;
}

/**
 * A package tab's buttons, in row order: Rescan, Search and Update all, which
 * act on the list, then Track or Untrack, and Update, which act on the targets.
 * Track or Untrack is live while every target's backend tracks and a target
 * is not tracked, or is, as the button says.
 */
export function packageButtons(tab: PackageTab): ActionButton[] {
  const idle = !tab.running;
  const untracks = tab.view === 'tracked';
  const changes =
    tab.targets.length > 0 &&
    tab.targets.every((r) => tab.tracks(r.backend)) &&
    tab.targets.some((r) => r.tracked === untracks);
  return [
    rescan(tab.busy),
    {
      label: 'Search',
      key: BUTTON_KEYS.search,
      kind: 'plain',
      live: idle && tab.searchable,
      list: true,
      verbs: ['install-track'],
    },
    {
      // A count of none says nothing the dimmed button does not.
      label: tab.outdated > 0 ? `Update all ${tab.outdated}` : 'Update all',
      ...(tab.outdated > 0 ? { short: 'Update all' } : {}),
      key: BUTTON_KEYS.updateAll,
      kind: 'bulk',
      live: idle && tab.outdated > 0,
      list: true,
      verbs: ['update-all'],
    },
    {
      label: untracks ? 'Untrack' : 'Track',
      key: BUTTON_KEYS.track,
      kind: untracks ? 'remove' : 'plain',
      live: idle && changes,
      list: false,
      verbs: ['track', 'untrack'],
    },
    {
      label: 'Update',
      key: BUTTON_KEYS.update,
      kind: 'add',
      live: idle && tab.targets.some(updateApplies),
      list: false,
      verbs: ['update', 'install', 'reinstall', 'uninstall'],
    },
  ];
}

/** What the BUNDLES tab's buttons read. */
export interface BundlesTab {
  /** The bundle at the cursor, or the open one, and whether the applist adopts it. */
  readonly bundle: { readonly adopted: boolean } | undefined;
  /** Whether a bundle's install or back-out preview is planned or shows. */
  readonly previewing: boolean;
  readonly running: boolean;
  readonly busy: boolean;
}

/** The BUNDLES tab's buttons, in row order: Rescan, Install bundle and Back out. */
export function bundleButtons(tab: BundlesTab): ActionButton[] {
  const acts = !tab.running && !tab.previewing && tab.bundle !== undefined;
  return [
    rescan(tab.busy),
    {
      label: `${GLYPHS.down} Install bundle`,
      key: BUTTON_KEYS.install,
      kind: 'add',
      live: acts,
      list: false,
      verbs: ['bundle-install', 'bundle-update'],
    },
    {
      label: `${GLYPHS.undo} Back out`,
      key: BUTTON_KEYS.backOut,
      kind: 'remove',
      live: acts && tab.bundle?.adopted === true,
      list: false,
      verbs: ['bundle-uninstall'],
    },
  ];
}

/**
 * Whether `button` stands for the verb `running` while its window is closed,
 * so it shows the run's progress.
 */
export const showsRun = (
  button: ActionButton,
  running: VerbRequest['verb'] | undefined,
  windowShown: boolean,
): boolean => running !== undefined && !windowShown && button.verbs.includes(running);

/** A button's label while it shows the run: its word, then an ellipsis. */
export const working = (label: string): string => `${label}${GLYPHS.ellipsis}`;

/**
 * Cells each button keeps beside its longest label for a running button's
 * ellipsis. It is two, the spinner and its space it replaced, so the row's
 * buttons keep the width layout H gave them.
 */
export const RUN_MARK_CELLS = 2;

/** The labels the row can show on either tab, with `outdated` in Update all's. */
const everyLabel = (outdated: number): readonly string[] => [
  ...packageButtons({
    view: 'tracked',
    outdated,
    targets: [],
    tracks: () => false,
    searchable: false,
    running: false,
    busy: false,
  }).map((b) => b.label),
  'Track',
  ...bundleButtons({ bundle: undefined, previewing: false, running: false, busy: false }).map(
    (b) => b.label,
  ),
];

/**
 * The cells each button takes: the longest label the row can show on either
 * tab, with {@link RUN_MARK_CELLS} for a running label's ellipsis, inside the
 * button's padding and its two ends. Where
 * `groups` of buttons, each `count` buttons in `room` cells, cannot hold that
 * width, every button narrows to the width the tightest group holds, so the
 * buttons keep one width.
 */
export function actionButtonCells(
  outdated: number,
  groups: readonly { readonly count: number; readonly room: number }[],
): number {
  const longest = Math.max(
    ...everyLabel(outdated).map((label) => visualWidth(label) + RUN_MARK_CELLS),
  );
  const wanted = longest + 2 * BUTTON_PADDING + 2 * PILL_CAP;
  const held = groups
    .filter((g) => g.count > 0)
    .map((g) => Math.floor((g.room - (g.count - 1) * CONTROL_GAP) / g.count));
  return Math.max(0, Math.min(wanted, ...held));
}

/** The words the middle of the row shows while the shortcuts bar is hidden, which Alt shows. */
const ALT_HINT = 'Hint: hold down alt';

/** The hint's short form, where the buttons leave too little room for the whole hint. */
const ALT_HINT_SHORT = 'hold alt';

/**
 * The hint the row's middle shows in `cells`: the whole hint where it fits,
 * then its short form, then nothing, so the buttons keep their labels whole.
 */
export const altHint = (cells: number): string =>
  [ALT_HINT, ALT_HINT_SHORT].find((hint) => visualWidth(hint) <= cells) ?? '';

/**
 * The cells the row leaves its middle, `row` cells wide: past `buttons`, each
 * `cells` wide, the gaps between them and a gap each side of the middle. The
 * right group takes `side` cells while a side card docks.
 */
export function middleCells(
  row: number,
  buttons: readonly ActionButton[],
  cells: number,
  side: number | undefined,
): number {
  const group = (count: number) => (count === 0 ? 0 : count * cells + (count - 1) * CONTROL_GAP);
  const list = buttons.filter((b) => b.list).length;
  return Math.max(0, row - group(list) - (side ?? group(buttons.length - list)) - 2 * CONTROL_GAP);
}
