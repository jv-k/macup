/**
 * The Dashboard's Refresh button (#677, ADR 0064): the entries of the menu it
 * opens, and the rescan window its second entry opens.
 *
 * Check for updates runs the check `alt+r` runs. Rescan for new packages runs
 * the first-run wizard's Scan step (#673, ADR 0096) over the Dashboard's
 * plugins that track packages: a spinner a plugin, then what each found that
 * the applist does not track yet, by applist key. A plugin that cannot run
 * here leaves the list, and one whose scan fails says why and stops no other.
 * The person accepts or rejects each plugin's list whole, `enter` asks the
 * Dashboard to track the accepted lists, and `esc` or `q` closes the window
 * with nothing written. While a verb or a check runs, both entries are faint.
 *
 * The rows, the keys and the lines are the wizard's Scan step (`wizard.ts`),
 * so the two read the same. Imports nothing from OpenTUI, so it is tested
 * under vitest (ADR 0066).
 *
 * @module
 */

import type { DetectedGroup } from '../plugins/detect';
import { ARROW_KEYS, type KeyHint } from '../ui/hints';
import { scrollKey } from './scroll';
// A type import, erased at run time, so OpenTUI stays out of this module.
import type { ViewLine } from './window-lines';
import {
  type ScanOutcome,
  type ScanPick,
  type WizardKey,
  acceptedGroups,
  fitLine,
  landScan,
  scanLines,
  scanning,
  toggleScan,
} from './wizard';

/** What a Refresh menu entry does. */
export type RefreshId = 'check' | 'rescan';

/** One entry of the Refresh menu. Its key is the key map's. */
export interface RefreshEntry {
  readonly id: RefreshId;
  readonly label: string;
  /** Drawn faint, taking no key or click, while a verb or a check runs. */
  readonly faint?: boolean;
}

/** The Refresh menu's entries, faint while `busy`: a verb or a check runs. */
export function refreshEntries(busy: boolean): RefreshEntry[] {
  return (
    [
      ['check', 'Check for updates'],
      ['rescan', 'Rescan for new packages'],
    ] as const
  ).map(([id, label]) => ({ id, label, ...(busy ? { faint: true } : {}) }));
}

/** What one plugin's rescan found, or that the plugin cannot run here. */
export type RescanOutcome = ScanOutcome | { readonly kind: 'unavailable' };

/** The rescan window's state: the Scan step's. */
export type Rescan = ScanPick;

/** The window's title. */
export const RESCAN_TITLE = 'Rescan for new packages';

/** A rescan of `backends`, each still scanning. */
export const newRescan = (backends: readonly string[]): Rescan => ({
  scans: new Map(backends.map((id) => [id, { kind: 'scanning' }])),
  rejected: new Set(),
  cursor: 0,
});

/** `r` with one plugin's rescan landed. A plugin that cannot run here leaves the list. */
export function landRescan(r: Rescan, id: string, outcome: RescanOutcome): Rescan {
  if (outcome.kind !== 'unavailable') return landScan(r, id, outcome);
  if (!r.scans.has(id)) return r;
  const scans = new Map(r.scans);
  scans.delete(id);
  return { ...r, scans, cursor: Math.min(r.cursor, Math.max(0, scans.size - 1)) };
}

/** The rescan after a key, undefined once it closed, and the lists `enter` asks to track. */
export interface RescanStepResult {
  readonly rescan: Rescan | undefined;
  readonly track?: readonly DetectedGroup[];
}

/**
 * What `key` does to the rescan. `page` is how many rows a page key moves.
 * `enter` waits for every scan, then closes, with the accepted lists to track
 * when there are any. Alt with a key acts as the key does (ADR 0091).
 */
export function rescanKey(r: Rescan, key: WizardKey, page: number): RescanStepResult {
  if (key.name === 'escape' || key.name === 'q') return { rescan: undefined };
  if (key.name === 'return' || key.name === 'enter') {
    if (scanning(r)) return { rescan: r };
    const groups = acceptedGroups(r);
    return groups.length === 0 ? { rescan: undefined } : { rescan: undefined, track: groups };
  }
  if (key.name === 'space') return { rescan: toggleScan(r) };
  const moved = scrollKey(
    { name: key.name, shift: key.shift === true },
    r.cursor,
    r.scans.size,
    page,
  );
  return { rescan: moved === undefined ? r : { ...r, cursor: moved } };
}

/** The keys the rescan answers to now, for the key map's hint line (`keymap.ts`). */
export function rescanHints(r: Rescan): readonly KeyHint[] {
  const enter: KeyHint[] = scanning(r)
    ? []
    : [{ key: 'enter', action: acceptedGroups(r).length > 0 ? 'Track' : 'Close' }];
  return [
    { key: ARROW_KEYS, action: 'Move', drop: 1 },
    { key: 'space', action: 'Accept or reject', drop: 2 },
    ...enter,
    { key: 'esc', action: 'Close' },
  ];
}

/** The lines the window draws, each cut to `width` cells. */
export function rescanLines(r: Rescan, input: { width: number; spinner: string }): ViewLine[] {
  const found = [...r.scans.values()].some((s) => s.kind === 'found' && s.groups.length > 0);
  const body: ViewLine[] = [
    [{ text: 'Accept or reject what each plugin found that is new.', role: 'text' }],
    [],
    ...(r.scans.size === 0
      ? [[{ text: 'No plugin could be scanned.', role: 'muted' }] as ViewLine]
      : scanLines(r, input)),
    ...(scanning(r) || found
      ? []
      : [[], [{ text: 'Nothing new to track.', role: 'muted' }] as ViewLine]),
  ];
  return body.map((line) => fitLine(line, input.width));
}
