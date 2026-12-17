/**
 * The Actions menu's entries (#445): what `enter` offers for the marked rows,
 * or the row at the cursor when nothing is marked. Each entry says how many
 * rows it changes, and an entry that would change none is left out. Update
 * all is not here: it acts on the whole tab, so it stays a button and `U`.
 *
 * Reinstall and Uninstall (#534) act only through the plugin's `uninstall`.
 * Where the rows they would change belong to a plugin with none, each is
 * still listed, faint, and takes no key or click. Reinstall puts back the
 * version on disk, and an install brings the newest one, so it offers only
 * the rows that are current: an outdated row would come back updated.
 *
 * Pure, so it is tested under vitest (ADR 0066). It imports nothing from
 * OpenTUI.
 *
 * @module
 */

import { GLYPHS } from '../ui/theme';
import { ON_DISK, type Row, updateApplies } from './rows';

/** What an entry does. `info` shows the Info sidebar for the one row, and changes nothing (#497). */
export type ActionId =
  | 'update'
  | 'install'
  | 'reinstall'
  | 'track'
  | 'untrack'
  | 'info'
  | 'uninstall';

/** The entries that run a verb: every one but `info`. */
export type VerbActionId = Exclude<ActionId, 'info'>;

/**
 * One entry of a floating menu: what it does, its label, and whether it is
 * faint, taking no key or click. The Actions menu's and the Refresh menu's
 * entries (#677) are each one.
 */
export interface MenuEntry {
  readonly id: string;
  readonly label: string;
  readonly faint?: boolean;
}

/** One entry of the menu: what it does, its label, and the rows it changes. Its key is the key map's. */
export interface ActionEntry extends MenuEntry {
  readonly id: ActionId;
  readonly rows: readonly Row[];
  /** Drawn faint, taking no key or click: the plugin of its rows cannot uninstall (#534). */
  readonly faint?: boolean;
}

/** Each entry's verb, in the menu's order, with `info` in its place. */
const ENTRIES: readonly (readonly [ActionId, verb: string])[] = [
  ['update', 'Update'],
  ['install', 'Install'],
  ['reinstall', 'Reinstall'],
  ['track', 'Track'],
  ['untrack', 'Untrack'],
  ['info', 'Show the info'],
  ['uninstall', 'Uninstall'],
];

/**
 * The entries for `rows`: update the outdated and held-back ones, install the ones not
 * installed, reinstall the current ones, track the untracked ones and untrack
 * the tracked ones, the last two only where `tracks` says the row's plugin
 * can track, and uninstall the installed ones. Reinstall and Uninstall take
 * only the rows whose plugin `removes` says can uninstall, and are faint when
 * none can. When `rows` is one row, Show the info comes before Uninstall
 * (#497).
 */
export function actionsFor(
  rows: readonly Row[],
  tracks: (backend: string) => boolean,
  removes: (backend: string) => boolean,
): ActionEntry[] {
  const applies: Readonly<Record<VerbActionId, (row: Row) => boolean>> = {
    update: updateApplies,
    install: (row) => row.state === 'not-installed',
    reinstall: (row) => row.state === 'current',
    track: (row) => !row.tracked && tracks(row.backend),
    untrack: (row) => row.tracked && tracks(row.backend),
    uninstall: (row) => ON_DISK.has(row.state),
  };
  return ENTRIES.flatMap(([id, verb]): ActionEntry[] => {
    if (id === 'info') return rows.length === 1 ? [{ id, label: verb, rows }] : [];
    const applied = rows.filter(applies[id]);
    const removing = id === 'reinstall' || id === 'uninstall';
    const changed = removing ? applied.filter((row) => removes(row.backend)) : applied;
    const shown = changed.length > 0 ? changed : applied;
    if (shown.length === 0) return [];
    // The menu's title already counts the rows, so an entry that takes every
    // one of them is its verb alone; a count names only a part of them.
    const noun = shown.length === 1 ? 'package' : 'packages';
    const asks = id === 'uninstall' ? GLYPHS.ellipsis : '';
    const count = shown.length === rows.length ? '' : ` ${shown.length} ${noun}`;
    const label = `${verb}${count}${asks}`;
    return [{ id, label, rows: changed, ...(changed.length === 0 ? { faint: true } : {}) }];
  });
}

/**
 * What a double click on `row` runs: the menu's first entry for it, an update,
 * an install or a track, but never an untrack, a reinstall or an uninstall,
 * which ask first or remove software, nor the info, which changes nothing. A
 * row with none of these does nothing.
 */
export function primaryAction(
  row: Row,
  tracks: (backend: string) => boolean,
): (ActionEntry & { readonly id: 'update' | 'install' | 'track' }) | undefined {
  return actionsFor([row], tracks, () => false).find(
    (entry): entry is ActionEntry & { readonly id: 'update' | 'install' | 'track' } =>
      entry.id === 'update' || entry.id === 'install' || entry.id === 'track',
  );
}
