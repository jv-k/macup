// The unflagged-first subtype table, shared by the #487 tests (#665). It sits
// apart from `fake-plugin.ts` so a unit test of the surface data can read it
// without importing the command layer.

import type { SubtypeEntry } from '../../src/plugins/types';

/** Unflagged first subtype, flagged second. No built-in has this shape (#487). */
export const UNFLAGGED_FIRST_SUBTYPES: readonly SubtypeEntry[] = [
  { id: 'alpha', displayName: 'Alpha', kind: 'alpha', configKey: 'npm' },
  { id: 'beta', displayName: 'Beta', kind: 'beta', configKey: 'pnpm', flag: 'beta' },
];
