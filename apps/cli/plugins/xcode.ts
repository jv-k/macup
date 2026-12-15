/**
 * The `xcode` backend: Xcode.app through `mas`, and the Command Line Tools
 * through `xcode-select` and `pkgutil`, each reported under its own kind. A
 * Command Line Tools update is left to the `system` backend.
 *
 * @module
 */

import { defaultCheck } from '../src/plugins/defaults';
import { INSTALL_HINTS } from '../src/plugins/install-hints';
import type {
  ListOptions,
  MutateOptions,
  PackageKind,
  PackageRef,
  PackageStatus,
  Plugin,
  PluginContext,
} from '../src/plugins/types';
import { APP_STORE_SEARCH_DIRS } from './appstore';
import {
  discoverInstalledMasApps,
  parseMasList,
  parseMasOutdated,
  runMas,
  runMasAction,
} from './mas';

const XCODE_ID = '497799835';
const XCODE_BUNDLE_ID = 'com.apple.dt.Xcode';

// The names `list()` reports, and the kind it reports each under.
// A Map, so a name such as `toString` finds nothing rather than a prototype member.
const NAME_KINDS: ReadonlyMap<string, PackageKind> = new Map([
  ['Xcode', 'xcode-app'],
  ['Command Line Tools', 'xcode-clt'],
]);

// Splits a batch into its `xcode-clt` refs and the rest. Every ref but a
// `xcode-clt` one is Xcode.app from the App Store, and one with no id targets
// Xcode's App Store id, never its display name, which `mas` cannot resolve.
function splitRefs(refs: readonly PackageRef[]): { clt: PackageRef[]; mas: PackageRef[] } {
  const clt: PackageRef[] = [];
  const mas: PackageRef[] = [];
  for (const ref of refs) {
    if (ref.kind === 'xcode-clt') clt.push(ref);
    else mas.push(ref.id === undefined ? { ...ref, id: XCODE_ID } : ref);
  }
  return { clt, mas };
}

function extractCltVersion(stdout: string): string | undefined {
  for (const line of stdout.split('\n')) {
    const match = /^version:\s*(.+)$/.exec(line.trim());
    if (match) return (match[1] as string).trim();
  }
  return undefined;
}

async function fetchXcodeApp(ctx: PluginContext): Promise<PackageStatus | undefined> {
  const listOut = await runMas(ctx, ['list']);
  let xcode = parseMasList(listOut.stdout).find((e) => e.id === XCODE_ID);
  const foundViaMas = xcode !== undefined;

  // mas v6 omits apps lacking Spotlight metadata (`kMDItemAppStoreAdamID`),
  // which is common for Xcode. Fall back to the same `_MASReceipt` walk
  // used by the appstore plugin and match by bundle identifier.
  if (!xcode) {
    const fsApps = await discoverInstalledMasApps(ctx, APP_STORE_SEARCH_DIRS);
    xcode = fsApps.find((e) => e.id === XCODE_BUNDLE_ID);
  }

  if (!xcode) {
    return {
      ref: { kind: 'xcode-app', name: 'Xcode', id: XCODE_ID },
      installed: false,
      updateStatus: 'current',
    };
  }

  const status: PackageStatus = {
    ref: { kind: 'xcode-app', name: 'Xcode', id: XCODE_ID },
    installed: true,
    installedVersion: xcode.version,
    updateStatus: 'current',
  };

  // `mas outdated` only knows about apps that are in mas's Spotlight
  // index. If we found Xcode through the FS receipt fallback, mas's
  // index doesn't have it — `mas outdated` would never report it as
  // outdated either. Skip the network round-trip in that case.
  if (foundViaMas) {
    const outdatedOut = await runMas(ctx, ['outdated']);
    const outdated = parseMasOutdated(outdatedOut.stdout).find((e) => e.id === XCODE_ID);
    if (outdated) {
      status.updateStatus = 'outdated';
      status.latestVersion = outdated.latest;
    }
  }
  return status;
}

async function fetchCommandLineTools(ctx: PluginContext): Promise<PackageStatus> {
  const selected = await ctx.exec.run('xcode-select', ['-p'], { signal: ctx.signal });
  if (selected.exitCode !== 0) {
    return {
      ref: { kind: 'xcode-clt', name: 'Command Line Tools' },
      installed: false,
      updateStatus: 'current',
    };
  }
  const info = await ctx.exec.run('pkgutil', ['--pkg-info=com.apple.pkg.CLTools_Executables'], {
    signal: ctx.signal,
  });
  const version = info.exitCode === 0 ? extractCltVersion(info.stdout) : undefined;
  const status: PackageStatus = {
    ref: { kind: 'xcode-clt', name: 'Command Line Tools' },
    installed: true,
    updateStatus: 'current',
  };
  if (version !== undefined) status.installedVersion = version;
  return status;
}

const xcode: Plugin = {
  manifest: {
    id: 'xcode',
    displayName: 'Xcode (app + Command Line Tools)',
    category: 'macOS',
    supportedOS: ['darwin'],
    requires: ['mas', 'xcode-select', 'pkgutil'],
    configKeys: [],
    capabilities: {
      list: true,
      install: true,
      update: true,
      track: false,
      untrack: false,
      outdated: true,
    },
    // Xcode installs and updates through `mas install` and `mas upgrade`,
    // which need root in mas 7, as for the appstore plugin (ADR 0101). The
    // host asks for the password once and runs each command of the verb as
    // `sudo -n`, `xcode-select --install` too, so mas never asks itself.
    elevates: ['install', 'update'],
  },

  check: defaultCheck('xcode', ['mas', 'xcode-select', 'pkgutil'], INSTALL_HINTS),

  async list(ctx: PluginContext, opts: ListOptions): Promise<PackageStatus[]> {
    const [app, clt] = await Promise.all([fetchXcodeApp(ctx), fetchCommandLineTools(ctx)]);
    const result: PackageStatus[] = [];
    if (app) result.push(app);
    result.push(clt);
    return (opts.onlyOutdated ?? false)
      ? result.filter((s) => s.updateStatus === 'outdated')
      : result;
  },

  // Names the host turns into refs for an explicit `install` (#213): the two
  // this plugin lists, under the kinds it lists them as. The plugin declares
  // no subtypes, so the host has no other way to learn them.
  kindForName(name: string): PackageKind | undefined {
    return NAME_KINDS.get(name);
  },

  // The mas-backed refs go through the shared `runMasAction` (#179), which
  // attempts each to the end of the batch and throws their failures together
  // as one ErrMutateFailed (#160). The `xcode-clt` branch keeps its pre-#160
  // behaviour: `xcode-select --install` hands off to Apple's installer and its
  // exit code is not checked.
  async install(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    const { clt, mas } = splitRefs(refs);
    for (const _ of clt) {
      if (opts.dryRun) {
        ctx.log.info('[dry-run] xcode-select --install');
        continue;
      }
      await ctx.exec.run('xcode-select', ['--install'], {
        signal: ctx.signal,
        kind: 'user-action',
      });
    }
    await runMasAction(ctx, mas, 'install', opts);
  },

  // A `xcode-clt` ref is logged and skipped as before, never a failure; the
  // rest go through `runMasAction` as install's do.
  async update(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    const { clt, mas } = splitRefs(refs);
    for (const _ of clt) {
      // CLT updates come from softwareupdate; handled by the `system` plugin.
      ctx.log.info('Command Line Tools updates are surfaced by the `system` plugin.');
    }
    await runMasAction(ctx, mas, 'upgrade', opts);
  },
};

export default xcode;
