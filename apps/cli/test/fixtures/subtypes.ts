// Subtype tables more than one suite builds a manifest from (#665).

import type { SubtypeEntry } from '../../src/plugins/types';

/**
 * Two subtypes whose first, the default on a verb whose Subtype default is
 * `first`, declares no flag, while the second does. No built-in has this shape
 * (#487): the `--help` regression test and the `pluginSurface` unit test both
 * read it.
 */
export const UNFLAGGED_FIRST_SUBTYPES: readonly SubtypeEntry[] = [
  { id: 'alpha', kind: 'alpha', configKey: 'npm' },
  { id: 'beta', kind: 'beta', configKey: 'pnpm', flag: 'beta' },
];
