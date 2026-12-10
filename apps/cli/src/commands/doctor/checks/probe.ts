/**
 * Doctor-only probe plumbing shared by the deep checks (plugins.ts and
 * data-integrity.ts). The list-then-classify probe itself now lives at
 * `src/plugins/probe.ts` (ADR 0050), promoted so every "ask a backend what
 * it has" site shares one outcome vocabulary; this file keeps only the
 * detail doctor alone needs: which binaries a plugin is missing, for a
 * "`brew`, `mas` not on PATH" report line more specific than `check()`'s
 * first-miss-only message.
 *
 * @module
 */

import { type ProbeOutcome, probe } from '../../../plugins/probe';
import type { Plugin } from '../../../plugins/types';
import type { CheckDeps } from '../report';

const listings = new WeakMap<CheckDeps, Map<string, Promise<ProbeOutcome>>>();

/**
 * One plugin's full `list()` probe, run at most once per doctor run however
 * many sections read it. The data-integrity and Bundles sections share it,
 * so the Bundles section starts no backend of its own (ADR 0080). The caller
 * has established availability, so the probe skips `check()`.
 */
export function listOnce(plugin: Plugin, deps: CheckDeps): Promise<ProbeOutcome> {
  let byPlugin = listings.get(deps);
  if (byPlugin === undefined) {
    byPlugin = new Map();
    listings.set(deps, byPlugin);
  }
  const id = plugin.manifest.id;
  let outcome = byPlugin.get(id);
  if (outcome === undefined) {
    outcome = probe(plugin, deps, {}, { timeoutMs: deps.probeTimeoutMs, skipCheck: true });
    byPlugin.set(id, outcome);
  }
  return outcome;
}

/** Whether the applist disables the plugin, so no check may ask it anything (ADR 0099). */
export function isDisabled(plugin: Plugin, deps: Pick<CheckDeps, 'disabled'>): boolean {
  return deps.disabled?.includes(plugin.manifest.id) === true;
}

/** Binaries from manifest.requires missing on PATH (per the exec runner). */
export function missingBinaries(plugin: Plugin, deps: CheckDeps): string[] {
  return plugin.manifest.requires.filter((bin) => !deps.exec.onPath(bin));
}
