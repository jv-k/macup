/**
 * Where the search and track overlay can search (ADR 0064, Behaviour). A
 * target is a backend that can search its registry and track what it finds,
 * and one of its subtypes when it has more than one, as the wizard's targets
 * were: brew searches formulas or casks, and a name found under one is tracked
 * under that one's applist key. The overlay's steps live here too, with the
 * keys it answers to at each, which the key map's hint line reads.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { explicitRef } from '../plugins/operations';
import type { Plugin } from '../plugins/types';
import { ARROW_KEYS, type KeyHint } from '../ui/hints';
import { canTrack, rowKey } from './rows';
import type { InfoSubject, SearchOutcome } from './session';
import { ALL_TAB } from './tabs';

/** One backend, and one of its subtypes, that the overlay can search and track into. */
export interface SearchTarget {
  readonly backend: string;
  readonly subtype?: string;
  /** What the overlay calls it: the backend, then the subtype. */
  readonly label: string;
}

/** Whether a backend can search, and has an applist key to track what it finds under. */
const searchable = (plugin: Plugin): boolean =>
  typeof plugin.search === 'function' && canTrack(plugin);

/** The targets the overlay offers on tab `tabId`: every backend's on the ALL tab, else the tab's own. */
export function searchTargets(plugins: readonly Plugin[], tabId: string): SearchTarget[] {
  return plugins
    .filter((p) => (tabId === ALL_TAB || p.manifest.id === tabId) && searchable(p))
    .flatMap((plugin): SearchTarget[] => {
      const { id, subtypes } = plugin.manifest;
      if (subtypes === undefined || subtypes.length < 2) return [{ backend: id, label: id }];
      return subtypes.map((s) => ({ backend: id, subtype: s.id, label: `${id} ${s.id}` }));
    });
}

/** Where the overlay is: picking a target, typing a query, searching, or showing what it found. */
export type Overlay =
  | { readonly step: 'pick'; readonly targets: readonly SearchTarget[]; readonly cursor: number }
  | { readonly step: 'query'; readonly target: SearchTarget }
  | { readonly step: 'searching'; readonly target: SearchTarget; readonly query: string }
  | {
      readonly step: 'results';
      readonly target: SearchTarget;
      readonly query: string;
      readonly outcome: SearchOutcome;
      readonly cursor: number;
    };

type Hints = readonly KeyHint[];

/** Escape closes the overlay at every step, so its hint never drops. */
const CLOSE: KeyHint = { key: 'esc', action: 'Close' };

const MOVE: KeyHint = { key: ARROW_KEYS, action: 'Move', drop: 1 };

const CLOSE_ONLY: Hints = [CLOSE];

/** The results the overlay can track from, or undefined while it has none to show. */
export const found = (overlay: Overlay): (SearchOutcome & { kind: 'found' }) | undefined =>
  overlay.step === 'results' &&
  overlay.outcome.kind === 'found' &&
  overlay.outcome.results.length > 0
    ? overlay.outcome
    : undefined;

/**
 * The highlighted result, for the Info sidebar (#561), keyed as the package
 * table keys the package, so a result already listed shares its info. None
 * while the overlay shows no results.
 */
export function highlighted(overlay: Overlay, plugins: readonly Plugin[]): InfoSubject | undefined {
  if (overlay.step !== 'results') return undefined;
  const result = found(overlay)?.results[overlay.cursor];
  const { backend, subtype } = overlay.target;
  const plugin = plugins.find((p) => p.manifest.id === backend);
  if (result === undefined || plugin === undefined) return undefined;
  return {
    key: rowKey(backend, explicitRef(plugin, result.name, subtype).kind, result.name),
    backend,
    name: result.name,
    ...(subtype === undefined ? {} : { subtype }),
  };
}

/** The keys the overlay answers to where it is now, for the key map's hint line (`keymap.ts`). */
export function overlayHints(overlay: Overlay): Hints {
  if (overlay.step === 'pick') return [MOVE, { key: 'enter', action: 'Choose', drop: 2 }, CLOSE];
  if (overlay.step === 'query') return [{ key: 'enter', action: 'Search', drop: 1 }, CLOSE];
  if (found(overlay) === undefined) return CLOSE_ONLY;
  // Ranked from 2: the key map's alt+I Info, at 1, drops first (#598).
  return [
    { ...MOVE, drop: 2 },
    { key: 'space', action: 'Mark', drop: 3 },
    { key: 'enter', action: 'Track', drop: 4 },
    CLOSE,
  ];
}
