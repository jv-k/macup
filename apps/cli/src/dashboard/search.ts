/**
 * Where the search and track overlay can search (ADR 0064, Behaviour). A
 * target is a backend that can search its registry and track what it finds,
 * and one of its subtypes when it has more than one, as the wizard's targets
 * were: brew searches formulas or casks, and a name found under one is tracked
 * under that one's applist key.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import type { Plugin } from '../plugins/types';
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
  typeof plugin.search === 'function' &&
  plugin.manifest.capabilities.track &&
  plugin.manifest.configKeys.length > 0;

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
