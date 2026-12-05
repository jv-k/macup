/**
 * The Actions menu's entries (#445): what `enter` offers for the marked rows,
 * or the row at the cursor when nothing is marked. Each entry says how many
 * rows it changes, and an entry that would change none is left out. Update
 * all is not here: it acts on the whole tab, so it stays a button and `U`.
 *
 * Pure, so it is tested under vitest (ADR 0066). It imports nothing from
 * OpenTUI.
 *
 * @module
 */

import type { Row } from './rows';

/** What an entry does. */
export type ActionId = 'update' | 'install' | 'track' | 'untrack';

/** One entry of the menu: what it does, its label, and the rows it changes. */
export interface ActionEntry {
  readonly id: ActionId;
  /** The key that runs it inside the menu. */
  readonly key: string;
  readonly label: string;
  readonly rows: readonly Row[];
}

/** Each entry's key and verb, in the menu's order. */
const ENTRIES: readonly (readonly [ActionId, key: string, verb: string])[] = [
  ['update', 'u', 'Update'],
  ['install', 'i', 'Install'],
  ['track', 't', 'Track'],
  ['untrack', 'x', 'Untrack'],
];

/**
 * The entries for `rows`: update the outdated ones, install the ones not
 * installed, track the untracked ones and untrack the tracked ones, the last
 * two only where `tracks` says the row's plugin can track.
 */
export function actionsFor(
  rows: readonly Row[],
  tracks: (backend: string) => boolean,
): ActionEntry[] {
  const changes: Readonly<Record<ActionId, (row: Row) => boolean>> = {
    update: (row) => row.state === 'outdated',
    install: (row) => row.state === 'not-installed',
    track: (row) => !row.tracked && tracks(row.backend),
    untrack: (row) => row.tracked && tracks(row.backend),
  };
  return ENTRIES.flatMap(([id, key, verb]) => {
    const changed = rows.filter(changes[id]);
    if (changed.length === 0) return [];
    const noun = changed.length === 1 ? 'package' : 'packages';
    return [{ id, key, label: `${verb} ${changed.length} ${noun}`, rows: changed }];
  });
}
