/**
 * Doctor section 3: Plugins (deep) — for every built-in plugin, not just
 * the registry-filtered set: binary on PATH → version probe → an actual
 * plugin.list({ onlyOutdated: true }) call under a timeout. "Installed"
 * is not "working". A missing binary is a warning (the plugin is
 * unavailable); a list() that throws anything other than
 * ErrPluginUnavailable is an error. A plugin the applist disables reads as
 * Disabled, is never probed, and is not warned about for a missing binary
 * (ADR 0099).
 *
 * @module
 */

import { notOnPath } from '../../../plugins/install-hints';
import { probe } from '../../../plugins/probe';
import { pathTo } from '../../../plugins/registry';
import type { Plugin } from '../../../plugins/types';
import { versionLine } from '../../../system-info';
import type { CheckDeps, CheckResult, Section } from '../report';
import { isDisabled, missingBinaries } from './probe';

async function probePlugin(plugin: Plugin, deps: CheckDeps): Promise<CheckResult> {
  const m = plugin.manifest;

  if (!m.supportedOS.includes(deps.platform)) {
    return {
      level: 'warn',
      label: m.id,
      detail: `unsupported on ${deps.platform} (needs ${m.supportedOS.join('/')})`,
    };
  }

  if (isDisabled(plugin, deps)) {
    return { level: 'ok', label: m.id, detail: 'Disabled', hint: 'turned off in the applist' };
  }

  const missing = missingBinaries(plugin, deps);
  if (missing.length > 0) {
    return {
      level: 'warn',
      label: m.id,
      detail: `${notOnPath(missing)} — plugin unavailable`,
    };
  }

  const bin = m.requires[0];
  let detail = m.displayName;
  if (bin) {
    // Decorative ("Homebrew 4.2.7"): a backend with no version flag falls
    // back to its display name.
    const version = await versionLine(deps.exec, bin, deps.signal);
    const binPath = pathTo(bin, deps.env);
    if (version) detail = binPath ? `${version} (${binPath})` : version;
    else if (binPath) detail = `${m.displayName} (${binPath})`;
  }

  // skipCheck: missingBinaries already established availability above, for a
  // report line naming every missing binary rather than check()'s
  // first-miss-only message; re-running check() would only repeat that work.
  const outcome = await probe(
    plugin,
    deps,
    { onlyOutdated: true },
    {
      timeoutMs: deps.probeTimeoutMs,
      skipCheck: true,
    },
  );
  switch (outcome.kind) {
    case 'ok': {
      const n = outcome.statuses.length;
      return {
        level: 'ok',
        label: m.id,
        detail,
        hint: `list probe: ${n} outdated package${n === 1 ? '' : 's'}`,
      };
    }
    case 'unavailable':
      return { level: 'warn', label: m.id, detail: outcome.message };
    case 'timeout':
      return {
        level: 'warn',
        label: m.id,
        detail,
        hint: `list probe timed out after ${Math.round(deps.probeTimeoutMs / 1000)}s`,
      };
    case 'failed': {
      // A backend's message names the command and what the tool said, its
      // stderr often more than one line, so each line is a detail line.
      const lines = outcome.message
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      return {
        level: 'error',
        label: m.id,
        detail: 'list probe failed',
        ...(lines.length === 0 ? {} : { detailLines: lines }),
      };
    }
  }
}

/** Doctor section: each plugin's availability, and a live listing probe per backend. */
export async function check(deps: CheckDeps): Promise<Section> {
  const results = await Promise.all(deps.plugins.map((p) => probePlugin(p, deps)));
  return { title: 'Plugins', results };
}
