/**
 * Where the search overlay searches, and what it found (ADR 0064, ADR 0107).
 * The tab decides: a plugin's tab searches that plugin, and the ALL tab
 * every plugin that can search, all at once. A plugin with subtypes searches
 * the subtype its Display card shows, or each of them under All, so brew
 * searches formulas, casks or both, and a name found under one is tracked
 * under that one's applist key. The overlay's steps live here too, with the
 * keys it answers to at each, which the key map's hint line reads.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { explicitRef } from '../plugins/operations';
import type { Plugin, SearchResult } from '../plugins/types';
import { ARROW_KEYS, type KeyHint } from '../ui/hints';
import type { MenuEntry } from './actions';
import { canTrack, rowKey } from './rows';
import type { InfoSubject, SearchOutcome, SearchPick } from './session';
import { ALL_TAB } from './tabs';

/** One backend, and one of its subtypes, that the overlay searches and tracks into. */
export interface SearchTarget {
  readonly backend: string;
  readonly subtype?: string;
  /** What the overlay calls it: the backend, then the subtype. */
  readonly label: string;
}

/** Whether a backend can search, and has an applist key to track what it finds under. */
const searchable = (plugin: Plugin): boolean =>
  typeof plugin.search === 'function' && canTrack(plugin);

/**
 * The targets a search on tab `tabId` asks: every searchable backend's on the
 * ALL tab, else the tab's own. A backend with subtypes gives one target for
 * each, or only `subtype`'s on its own tab when the Display card shows one.
 * None on a tab where nothing can search.
 */
export function searchTargets(
  plugins: readonly Plugin[],
  tabId: string,
  subtype?: string,
): SearchTarget[] {
  return plugins
    .filter((p) => (tabId === ALL_TAB || p.manifest.id === tabId) && searchable(p))
    .flatMap((plugin): SearchTarget[] => {
      const { id, subtypes } = plugin.manifest;
      if (subtypes === undefined || subtypes.length < 2) return [{ backend: id, label: id }];
      const shown = subtypes.filter(
        (s) => tabId === ALL_TAB || subtype === undefined || s.id === subtype,
      );
      return shown.map((s) => ({ backend: id, subtype: s.id, label: `${id} ${s.id}` }));
    });
}

/**
 * Where the overlay is: typing a query, or showing what each target found,
 * each target's outcome undefined while it still searches. `choosing` is the
 * cursor in the window that asks what to do with the picks (ADR 0107).
 */
export type Overlay =
  | { readonly step: 'query'; readonly targets: readonly SearchTarget[] }
  | {
      readonly step: 'results';
      readonly targets: readonly SearchTarget[];
      readonly query: string;
      readonly outcomes: readonly (SearchOutcome | undefined)[];
      readonly cursor: number;
      readonly choosing?: number;
    };

/** One result, with the target that found it. */
export interface SearchHit {
  readonly target: SearchTarget;
  readonly result: SearchResult;
}

/** The pill's words: the one target's label, the one backend's, or ALL. */
export function searchTitle(targets: readonly SearchTarget[]): string {
  const [first] = targets;
  if (targets.length === 1 && first !== undefined) return first.label.toUpperCase();
  const backends = new Set(targets.map((t) => t.backend));
  const [only] = backends;
  return backends.size === 1 && only !== undefined ? only.toUpperCase() : 'ALL';
}

/** Whether a target still searches. */
export const searching = (overlay: Overlay): boolean =>
  overlay.step === 'results' && overlay.outcomes.some((o) => o === undefined);

/** What every target found so far, grouped by target in the targets' order. */
export function hits(overlay: Overlay): SearchHit[] {
  if (overlay.step !== 'results') return [];
  return overlay.targets.flatMap((target, i) => {
    const outcome = overlay.outcomes[i];
    return outcome?.kind === 'found' ? outcome.results.map((result) => ({ target, result })) : [];
  });
}

/** A hit's mark: its target and its name, since npm and pnpm can find the same name. */
export const hitKey = (hit: SearchHit): string => `${hit.target.label}\0${hit.result.name}`;

/** The hits a pick acts on: the marked ones, or else the one at the cursor. */
export function picked(overlay: Overlay, marked: ReadonlySet<string>): SearchHit[] {
  const all = hits(overlay);
  if (marked.size > 0) return all.filter((h) => marked.has(hitKey(h)));
  const at = overlay.step === 'results' ? all[overlay.cursor] : undefined;
  return at === undefined ? [] : [at];
}

/**
 * The picks for a verb, one for each target, in the targets' order, with an
 * App Store app's id. `keep` leaves a hit out, as Track only leaves out what
 * the applist tracks already.
 */
export function picksOf(
  chosen: readonly SearchHit[],
  keep: (hit: SearchHit) => boolean = () => true,
): SearchPick[] {
  const out = new Map<
    string,
    { target: SearchTarget; names: string[]; ids: Record<string, string> }
  >();
  for (const hit of chosen.filter(keep)) {
    const group = out.get(hit.target.label) ?? { target: hit.target, names: [], ids: {} };
    if (!group.names.includes(hit.result.name)) group.names.push(hit.result.name);
    if (hit.result.id !== undefined) group.ids[hit.result.name] = hit.result.id;
    out.set(hit.target.label, group);
  }
  return [...out.values()].map(({ target, names, ids }) => ({
    backend: target.backend,
    ...(target.subtype === undefined ? {} : { subtype: target.subtype }),
    names,
    ...(Object.keys(ids).length === 0 ? {} : { ids }),
  }));
}

/** One entry of the window that opens on a pick. */
export type SearchChoice = MenuEntry & { readonly id: 'install-track' | 'track' };

/** What the window that opens on a pick offers, install first (ADR 0107). */
export const SEARCH_CHOICES: readonly SearchChoice[] = [
  { id: 'install-track', label: 'Install and track' },
  { id: 'track', label: 'Track only' },
];

/** What a target's line says when it has no results to list: still searching, failed or found none. */
export type TargetLine =
  | { readonly target: SearchTarget; readonly kind: 'searching' }
  | { readonly target: SearchTarget; readonly kind: 'failed'; readonly reason: string }
  | { readonly target: SearchTarget; readonly kind: 'none' };

/** One line for each target with nothing to list, in the targets' order. */
export function targetLines(overlay: Overlay): TargetLine[] {
  if (overlay.step !== 'results') return [];
  return overlay.targets.flatMap((target, i): TargetLine[] => {
    const outcome = overlay.outcomes[i];
    if (outcome === undefined) return [{ target, kind: 'searching' }];
    if (outcome.kind === 'failed') return [{ target, kind: 'failed', reason: outcome.reason }];
    return outcome.results.length === 0 ? [{ target, kind: 'none' }] : [];
  });
}

type Hints = readonly KeyHint[];

/** Escape closes the overlay at every step, so its hint never drops. */
const CLOSE: KeyHint = { key: 'esc', action: 'Close' };

const MOVE: KeyHint = { key: ARROW_KEYS, action: 'Move', drop: 1 };

const CLOSE_ONLY: Hints = [CLOSE];

/**
 * The highlighted result, for the Info sidebar (#561), keyed as the package
 * table keys the package, so a result already listed shares its info. None
 * while the overlay shows no results.
 */
export function highlighted(overlay: Overlay, plugins: readonly Plugin[]): InfoSubject | undefined {
  if (overlay.step !== 'results') return undefined;
  const hit = hits(overlay)[overlay.cursor];
  if (hit === undefined) return undefined;
  const { backend, subtype } = hit.target;
  const plugin = plugins.find((p) => p.manifest.id === backend);
  if (plugin === undefined) return undefined;
  const { name } = hit.result;
  return {
    key: rowKey(backend, explicitRef(plugin, name, subtype).kind, name),
    backend,
    name,
    ...(subtype === undefined ? {} : { subtype }),
  };
}

/** The keys the overlay answers to where it is now, for the key map's hint line (`keymap.ts`). */
export function overlayHints(overlay: Overlay): Hints {
  if (overlay.step === 'query') return [{ key: 'enter', action: 'Search', drop: 1 }, CLOSE];
  if (overlay.choosing !== undefined)
    return [MOVE, { key: 'enter', action: 'Choose', drop: 2 }, { key: 'esc', action: 'Back' }];
  if (hits(overlay).length === 0) return CLOSE_ONLY;
  // Ranked from 2: the key map's alt+I Info, at 1, drops first (#598).
  return [
    { ...MOVE, drop: 2 },
    { key: 'space', action: 'Mark', drop: 3 },
    { key: 'enter', action: 'Add', drop: 4 },
    CLOSE,
  ];
}
