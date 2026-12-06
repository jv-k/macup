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

/** What an entry does. `info` shows the Info sidebar for the one row, and changes nothing (#497). */
export type ActionId = 'update' | 'install' | 'track' | 'untrack' | 'info';

/** The entries that run a verb: every one but `info`. */
export type VerbActionId = Exclude<ActionId, 'info'>;

/** One entry of the menu: what it does, its label, and the rows it changes. Its key is the key map's. */
export interface ActionEntry {
  readonly id: ActionId;
  readonly label: string;
  readonly rows: readonly Row[];
}

/** Each entry's verb, in the menu's order. */
const ENTRIES: readonly (readonly [VerbActionId, verb: string])[] = [
  ['update', 'Update'],
  ['install', 'Install'],
  ['track', 'Track'],
  ['untrack', 'Untrack'],
];

/**
 * The entries for `rows`: update the outdated ones, install the ones not
 * installed, track the untracked ones and untrack the tracked ones, the last
 * two only where `tracks` says the row's plugin can track. When `rows` is one
 * row, Show the info closes the list (#497).
 */
export function actionsFor(
  rows: readonly Row[],
  tracks: (backend: string) => boolean,
): ActionEntry[] {
  const changes: Readonly<Record<VerbActionId, (row: Row) => boolean>> = {
    update: (row) => row.state === 'outdated',
    install: (row) => row.state === 'not-installed',
    track: (row) => !row.tracked && tracks(row.backend),
    untrack: (row) => row.tracked && tracks(row.backend),
  };
  const verbs = ENTRIES.flatMap(([id, verb]): ActionEntry[] => {
    const changed = rows.filter(changes[id]);
    if (changed.length === 0) return [];
    const noun = changed.length === 1 ? 'package' : 'packages';
    return [{ id, label: `${verb} ${changed.length} ${noun}`, rows: changed }];
  });
  return rows.length === 1 ? [...verbs, { id: 'info', label: 'Show the info', rows }] : verbs;
}

/**
 * What a double click on `row` runs: the menu's first entry for it, an update,
 * an install or a track, but never an untrack, which asks first, nor the
 * info, which changes nothing. A row with none of these does nothing.
 */
export function primaryAction(
  row: Row,
  tracks: (backend: string) => boolean,
): (ActionEntry & { readonly id: VerbActionId }) | undefined {
  return actionsFor([row], tracks).find(
    (entry): entry is ActionEntry & { readonly id: VerbActionId } =>
      entry.id !== 'untrack' && entry.id !== 'info',
  );
}
