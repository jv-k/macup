/**
 * Shared plugin behaviour, so each backend implements only what is genuinely its
 * own.
 *
 * `defaultCheck` is the availability gate most plugins want: every binary in
 * `requires` must resolve on PATH (ADR 0011).
 *
 * @module
 */

import { ErrPluginUnavailable } from '../errors';
import { type InstallHint, withHint } from './install-hints';
import type { Plugin, PluginContext } from './types';

/** `` `bin` was not found on PATH ``, then how to install it when `hint` says: `(install from https://brew.sh)`. */
export function notFoundOnPath(bin: string, hint?: InstallHint): string {
  return withHint(`\`${bin}\` was not found on PATH`, hint);
}

/**
 * Default `check`: every binary in `requires` must resolve on PATH.
 * Throws ErrPluginUnavailable on the first missing one, with the install
 * hint `hints` gives for that binary (#739): "`brew` was not found on PATH
 * (install from https://brew.sh)". A binary with no hint gets the bare
 * "`bin` was not found on PATH". The built-ins pass `INSTALL_HINTS`.
 * @throws ErrPluginUnavailable — raised by the returned check on the first required binary that does not resolve on PATH.
 */
export function defaultCheck(
  pluginId: string,
  requires: readonly string[],
  hints: Readonly<Record<string, InstallHint>> = {},
): Plugin['check'] {
  return async (ctx: PluginContext) => {
    for (const bin of requires) {
      if (!ctx.exec.onPath(bin)) {
        throw new ErrPluginUnavailable(pluginId, notFoundOnPath(bin, hints[bin]));
      }
    }
  };
}
