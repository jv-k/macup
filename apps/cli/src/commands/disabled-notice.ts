/**
 * The one notice line a read command prints for the plugins it leaves out
 * because the applist disables them (ADR 0099): `init`, `diff` and
 * `outdated`. The First-run wizard says the same words.
 *
 * @module
 */

import type { Plugin } from '../plugins/types';
import * as log from '../ui/log';

/**
 * The notice that names every disabled plugin, or undefined when none is.
 * @param ids the disabled plugins' ids, in registry order.
 */
export function disabledNotice(ids: readonly string[]): string | undefined {
  if (ids.length === 0) return undefined;
  return ids.length === 1
    ? `Left out ${ids.join(', ')}: the plugin is disabled`
    : `Left out ${ids.join(', ')}: the plugins are disabled`;
}

/**
 * Print {@link disabledNotice} through the print seam, which puts it on
 * stderr under `--json`, so the document keeps stdout. Prints nothing when no
 * plugin is disabled.
 */
export function printDisabledNotice(disabled: readonly Plugin[] | undefined): void {
  const notice = disabledNotice((disabled ?? []).map((p) => p.manifest.id));
  if (notice !== undefined) log.print(log.info(notice));
}
