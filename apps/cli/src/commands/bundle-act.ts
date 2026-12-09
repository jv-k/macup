/**
 * The bundle verbs that act: `install`, `uninstall`, `update`, `add`,
 * `remove` and `fetch` (#348). Each calls its operation in `src/bundles/`,
 * renders what it returns, and sets the exit code (ADR 0054).
 *
 * `install` prints the preview, then on a wet run applies and prints the
 * table again with the outcomes resolved. A dry run prints the preview with
 * the `[dry-run]` lines of the packages it would install, and stops
 * (ADR 0057). `uninstall` and `update --prune` confirm through
 * `confirmRemoval`, which lists the removal set, defaults to no, aborts with
 * no terminal unless `--yes`, and pre-authorizes root (ADR 0039, ADR 0040).
 * `update` renders its place and upgrade reports as one table, then the
 * upgrade's withheld buckets and the surplus (ADR 0034, ADR 0063, ADR 0082
 * decision 12). `add` and `remove` edit one bundle file, and `fetch` fills
 * the cache (ADR 0062, ADR 0082).
 *
 * `--json` prints the report document alone on stdout, and every human line,
 * the preview and the warnings included, goes to stderr (ADR 0056, ADR 0086).
 *
 * @module
 */

import { applyBackout, planBackout } from '../bundles/backout';
import { isLabeled } from '../bundles/document';
import { type BundleEditAction, editBundle } from '../bundles/edit';
import {
  type BundleInstallPlan,
  applyBundleInstall,
  bundleExitCode,
  placingPlugins,
  planBundleInstall,
} from '../bundles/install';
import { type BundleDeps, pluginsOf, probeTarget } from '../bundles/machine';
import { createRemoteSource, fetchBundle } from '../bundles/remote';
import { type ResolveContext, classifyReference } from '../bundles/resolve';
import {
  applyBundleUpdate,
  bundleUpdateExitCode,
  planBundleUpdate,
  upgradingPlugins,
} from '../bundles/update';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { bundleCacheDir, bundlesDir } from '../config/paths';
import { type ApplistRead, ConfigStore } from '../config/store';
import { ErrPluginDisabled, ErrUsage, MacupError } from '../errors';
import { type Elevation, dryRunElevationNote } from '../plugins/elevation';
import { exitCodeFor, withheldLines } from '../plugins/mutation-report';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import { configKeyForSubtype } from '../plugins/subtype-table';
import type { ElevatableOperation, Plugin } from '../plugins/types';
import * as logui from '../ui/log';
import {
  type BundlePrompts,
  authorizeBundle,
  confirmRemoval,
  withElevation,
} from './bundle-confirm';
import {
  applistEffect,
  bundleReportText,
  previewHeader,
  surplusSection,
  updateTable,
} from './bundle-render';
import { readSubtypeArgs } from './verb-args';

/** A bundle verb's handler: its parsed args, the run's deps, and how it asks. */
export type BundleHandler = (
  args: ParsedArgs,
  deps: CliDeps,
  prompts: BundlePrompts,
) => Promise<void>;

/** What a verb that resolves offline reads: the applist as a read that never writes, and an offline resolve context over it. `list`, `show`, `export`, `create`, `add`, `remove` and `fetch` share it. */
export interface ReadSetup {
  readonly applist: ApplistRead;
  readonly applistPath: string;
  readonly bundlesDir: string;
  readonly cacheDir: string;
  readonly resolve: ResolveContext;
}

/**
 * The read setup: a strict applist read, and an offline resolve context.
 * @throws ErrInvalidConfig when the applist is broken, or named and missing.
 */
export async function readSetup(deps: CliDeps): Promise<ReadSetup> {
  const paths = deps.resolvePaths();
  // The strict read refuses a broken or missing named applist, and never
  // migrates or writes (ADR 0058).
  const applist = await new ConfigStore(paths).readStrict();
  const dir = bundlesDir(deps.env, deps.home);
  const cacheDir = bundleCacheDir(deps.env, deps.home);
  return {
    applist,
    applistPath: paths.applistPath,
    bundlesDir: dir,
    cacheDir,
    resolve: {
      definitions: applist.bundleDefinitions,
      applistPath: paths.applistPath,
      bundlesDir: dir,
      home: deps.home,
      cwd: deps.cwd ?? process.cwd(),
      // Offline: only the bundle verbs that act fetch (ADR 0082 decision 5).
      remote: createRemoteSource({
        exec: deps.exec,
        cacheDir,
        signal: deps.signal,
        offline: true,
      }),
    },
  };
}

/** Print each warning on stderr. */
export function warnAll(warnings: readonly string[]): void {
  for (const w of warnings) logui.printErr(logui.warning(w));
}

/**
 * What the operations read: the applist open for writing, and the plugin
 * context. The plugin set is the built-ins, unfiltered by PATH, so a target
 * whose backend is missing probes `unavailable` rather than vanishing.
 * @throws whatever loading the applist throws, such as ErrInvalidConfig.
 */
export async function bundleDeps(deps: CliDeps): Promise<BundleDeps> {
  return {
    store: await deps.getStore(),
    applistPath: deps.resolvePaths().applistPath,
    env: deps.env,
    home: deps.home,
    cwd: deps.cwd ?? process.cwd(),
    ctx: deps.pluginContext,
    disabled: (deps.disabled ?? []).map((p) => p.manifest.id),
  };
}

const flag = (args: ParsedArgs, name: string): boolean => args[name] === true;

// The plan's warnings the preview header does not carry: the untracked one,
// which the text report prints in its effect line and `--json` on its own.
function unheaded(plan: BundleInstallPlan): string[] {
  return plan.warnings.filter((w) => !plan.resolved.warnings.includes(w));
}

// The line a dry run prints for each operation that would need root.
function dryRunNotes(acting: readonly [readonly Plugin[], ElevatableOperation][]): string[] {
  return acting.flatMap(([plugins, op]) => {
    const note = dryRunElevationNote(plugins, op);
    return note === undefined ? [] : [logui.info(note)];
  });
}

// ─── install ─────────────────────────────────────────────────────────────────

/**
 * `bundle install <name>`: the preview, then the run and the table again; or
 * under `--dry-run`, the preview alone (ADR 0057).
 * @throws ErrInvalidConfig when the reference does not resolve or `state.yaml` is damaged.
 * @throws ErrStateLocked when another macup holds the state lock.
 */
export const installVerb: BundleHandler = async (args, deps, prompts) => {
  const json = logui.isJsonOutput();
  const bdeps = await bundleDeps(deps);
  const plugins = pluginsOf(bdeps);
  const plan = await planBundleInstall(String(args.name), bdeps, {
    dryRun: flag(args, 'dry-run'),
    track: args.track !== false,
    refresh: flag(args, 'refresh'),
  });
  // The header carries the resolve warnings, and the effect line the
  // untracked one. Under --json the print seam puts the preview on stderr
  // (ADR 0086), and the untracked warning goes there on its own.
  if (json) warnAll(unheaded(plan));
  logui.print(previewHeader(plan, deps.color));
  const acting = placingPlugins(plan);
  let elevation: Elevation | undefined;
  if (plan.dryRun) {
    for (const note of dryRunNotes([[acting, 'install']])) logui.print(note);
  } else {
    logui.print('');
    logui.print(bundleReportText(plan.preview, plugins, deps.color));
    elevation = await authorizeBundle(acting, 'install', prompts, deps);
  }
  const result = await applyBundleInstall(plan, bdeps, withElevation(elevation));
  if (json) {
    logui.printDocument(result.report);
  } else {
    const bundle = plan.portable ?? plan.name;
    logui.print(
      [
        '',
        bundleReportText(result.report, plugins, deps.color),
        applistEffect(plan, result.adopted, bdeps.applistPath),
        ...surplusSection(
          bundle,
          result.surplus,
          plugins,
          deps.color,
          `Remove them with \`macup bundle update ${plan.ref} --prune\`.`,
        ),
      ].join('\n'),
    );
  }
  if (bundleExitCode(result.report) === 1) process.exitCode = 1;
};

// ─── uninstall ───────────────────────────────────────────────────────────────

/**
 * `bundle uninstall <name>`: plan the back-out, confirm it, then apply it and
 * print the report (ADR 0039).
 * @throws ErrUsage when the bundle is neither adopted nor in `state.yaml`.
 * @throws MacupError when the back-out would remove something, there is no
 * terminal, and `--yes` was not given.
 * @throws ErrStateLocked when another macup holds the state lock.
 */
export const uninstallVerb: BundleHandler = async (args, deps, prompts) => {
  const name = String(args.name);
  const bdeps = await bundleDeps(deps);
  const plugins = pluginsOf(bdeps);
  const plan = await planBackout(name, bdeps, {
    dryRun: flag(args, 'dry-run'),
    zap: flag(args, 'zap'),
  });
  logui.print(`  ${logui.header(plan.bundle, undefined, deps.color)}`);
  let elevation: Elevation | undefined;
  if (plan.dryRun) {
    for (const note of dryRunNotes([[plan.elevating, 'uninstall']])) logui.print(note);
  } else {
    const consent = await confirmRemoval(plan, {
      command: `bundle uninstall ${name}`,
      yes: flag(args, 'yes'),
      prompts,
      deps,
      plugins,
    });
    if (consent === null) {
      logui.print(logui.info('Nothing removed.'));
      return;
    }
    elevation = consent.elevation;
  }
  const report = await applyBackout(plan, bdeps, withElevation(elevation));
  if (logui.isJsonOutput()) {
    logui.printDocument(report);
  } else {
    const { applistRef } = plan.forget;
    const dropped =
      applistRef === undefined
        ? []
        : [
            logui.info(
              plan.dryRun
                ? `would drop ${applistRef} from bundles: in ${bdeps.applistPath}`
                : `dropped ${applistRef} from bundles: in ${bdeps.applistPath}`,
            ),
          ];
    logui.print(['', bundleReportText(report, plugins, deps.color), ...dropped].join('\n'));
  }
  if (exitCodeFor(report) === 1) process.exitCode = 1;
};

// ─── update ──────────────────────────────────────────────────────────────────

/**
 * `bundle update <name>`: place what is absent, upgrade the rest, name the
 * surplus, and with `--prune` confirm and remove it (ADR 0063).
 * @throws ErrInvalidConfig when the reference does not resolve or `state.yaml` is damaged.
 * @throws MacupError when a prune would remove something, there is no
 * terminal, and `--yes` was not given. Nothing has run.
 * @throws ErrStateLocked when another macup holds the state lock.
 */
export const updateVerb: BundleHandler = async (args, deps, prompts) => {
  const json = logui.isJsonOutput();
  const name = String(args.name);
  const prune = flag(args, 'prune');
  const bdeps = await bundleDeps(deps);
  const plugins = pluginsOf(bdeps);
  const plan = await planBundleUpdate(name, bdeps, {
    dryRun: flag(args, 'dry-run'),
    refresh: flag(args, 'refresh'),
    prune,
  });
  const { place } = plan;
  if (json) warnAll(unheaded(place));
  logui.print(previewHeader(place, deps.color));
  const placing = placingPlugins(place);
  const updating = upgradingPlugins(plan);
  let elevation: Elevation | undefined;
  if (place.dryRun) {
    const notes = dryRunNotes([
      [placing, 'install'],
      [updating, 'update'],
      [plan.prune?.elevating ?? [], 'uninstall'],
    ]);
    for (const note of notes) logui.print(note);
  } else {
    if (plan.prune !== undefined) {
      const consent = await confirmRemoval(plan.prune, {
        command: `bundle update ${name} --prune`,
        yes: flag(args, 'yes'),
        prompts,
        deps,
        plugins,
      });
      if (consent === null) {
        logui.print(logui.info('Nothing changed.'));
        return;
      }
      elevation = consent.elevation;
    }
    elevation ??=
      (await authorizeBundle(placing, 'install', prompts, deps)) ??
      (await authorizeBundle(updating, 'update', prompts, deps));
  }
  const result = await applyBundleUpdate(plan, bdeps, {
    ...withElevation(elevation),
    ...(deps.recordRun === undefined ? {} : { recordRun: deps.recordRun }),
  });
  const held = result.withheld.flatMap((w) => withheldLines(w, `${w.pluginId}: `));
  if (json) {
    for (const line of held) logui.print(line);
    const { warnings: _warnings, withheld: _withheld, ...document } = result;
    logui.printDocument(document);
  } else {
    const bundle = place.portable ?? place.name;
    logui.print(
      [
        '',
        updateTable(result, plugins, deps.color),
        ...(held.length === 0 ? [] : ['', ...held]),
        ...surplusSection(
          bundle,
          result.surplus.map((s) => s.record),
          plugins,
          deps.color,
          prune ? undefined : `Remove them with \`macup bundle update ${name} --prune\`.`,
        ),
        ...(result.prune === undefined
          ? []
          : ['', bundleReportText(result.prune, plugins, deps.color)]),
      ].join('\n'),
    );
  }
  if (bundleUpdateExitCode(result) === 1) process.exitCode = 1;
};

// ─── add and remove ──────────────────────────────────────────────────────────

// The bundle target `<plugin>` names, among the built-ins that declare `track` (ADR 0041).
function bundleTarget(id: string): Plugin {
  const targets = BUILTIN_PLUGINS.filter((p) => p.manifest.capabilities.track);
  const plugin = targets.find((p) => p.manifest.id === id);
  if (plugin === undefined) {
    throw new ErrUsage(
      `${id} is not a bundle target. The targets are ${targets.map((p) => p.manifest.id).join(', ')}.`,
    );
  }
  return plugin;
}

// The key the package sits under: the subtype's key from `--formula` or
// `--cask`, read as `track` reads them, else the plugin's one key. The
// shortcuts only: these verbs declare no `--subtype`.
/** @throws ErrUsage on two shortcut flags at once (see `readSubtypeArgs`). */
function targetKey(plugin: Plugin, args: ParsedArgs): string {
  const subtype = readSubtypeArgs(plugin, { ...args, subtype: undefined }, 'first');
  return configKeyForSubtype(plugin.manifest, subtype) as string;
}

// An App Store app's label: the name `list()` gives the installed app with this id.
// A plugin the applist disables is never asked (ADR 0099).
/** @throws ErrPluginDisabled when the applist disables the plugin. */
async function appLabel(plugin: Plugin, id: string, deps: CliDeps): Promise<string> {
  if (deps.disabled?.some((p) => p.manifest.id === plugin.manifest.id)) {
    throw new ErrPluginDisabled(plugin.manifest.id);
  }
  const probe = await probeTarget(plugin, deps.pluginContext);
  if (probe.status !== 'ok') {
    throw new MacupError(`${plugin.manifest.id} cannot name app ${id}: ${probe.reason}`);
  }
  const listed = probe.statuses.find((s) => s.ref.id === id);
  if (listed === undefined) {
    throw new MacupError(
      `no ${plugin.manifest.displayName} app with id ${id} is installed here, so macup has no label to write beside it. Install it first, or write "${id}: <name>" in the bundle file.`,
    );
  }
  return listed.ref.name;
}

function editVerb(action: BundleEditAction): BundleHandler {
  return async (args, deps) => {
    const name = String(args.name);
    const pkg = String(args.pkg);
    const plugin = bundleTarget(String(args.plugin));
    const key = targetKey(plugin, args);
    const labeled = isLabeled(key.split('.')[0] as string);
    let label: string | undefined;
    const setup = await readSetup(deps);
    const dryRun = flag(args, 'dry-run');
    // The label is read only once the name has landed on a bundle file and
    // the app is not there yet, so a refusal never waits on the App Store.
    const labelOf = async () => {
      label = await appLabel(plugin, pkg, deps);
      return label;
    };
    const result = await editBundle(
      action,
      { name, plugin, key, pkg, ...(labeled ? { label: labelOf } : {}) },
      setup.resolve,
      { dryRun },
    );
    const shown = `${plugin.manifest.id} ${pkg}${label === undefined ? '' : ` (${label})`}`;
    const where = `${action === 'add' ? 'to' : 'from'} ${result.path}`;
    if (!result.changed) {
      logui.print(
        action === 'add'
          ? logui.info(`${shown} is already in ${name}, so nothing changed.`)
          : logui.warning(`${shown} is not in ${name}, so nothing changed.`),
      );
    } else if (dryRun) {
      logui.print(logui.info(`[dry-run] would ${action} ${shown} ${where}`));
    } else {
      logui.print(logui.success(`${action === 'add' ? 'Added' : 'Removed'} ${shown} ${where}`));
    }
  };
}

/**
 * `bundle add <name> <plugin> <pkg>`: add a package to a bundle file.
 * @throws ErrUsage when the name is not a bundle file, or `<plugin>` is not a bundle target.
 */
export const addVerb: BundleHandler = editVerb('add');

/**
 * `bundle remove <name> <plugin> <pkg>`: remove a package from a bundle file.
 * @throws ErrUsage when the name is not a bundle file, or `<plugin>` is not a bundle target.
 */
export const removeVerb: BundleHandler = editVerb('remove');

// ─── fetch ───────────────────────────────────────────────────────────────────

/**
 * `bundle fetch <ref>`: fetch a URL or GitHub spec into the cache, print the
 * cache path, and report a shadow the cached copy causes (ADR 0062).
 * @throws ErrUsage when the reference is a name or a path.
 * @throws ErrInvalidConfig when the fetch fails with nothing cached, or the body fails the schema.
 */
export const fetchVerb: BundleHandler = async (args, deps) => {
  const ref = String(args.ref);
  const kind = classifyReference(ref);
  if (kind === 'name' || kind === 'path') {
    throw new ErrUsage(
      `bundle fetch takes a URL or a GitHub spec such as owner/repo/path, and "${ref}" is a ${kind}`,
    );
  }
  const setup = await readSetup(deps);
  const result = await fetchBundle(
    ref,
    { refresh: flag(args, 'refresh') },
    {
      exec: deps.pluginContext.exec,
      cacheDir: setup.cacheDir,
      signal: deps.signal,
      definitions: setup.applist.bundleDefinitions,
      applistPath: setup.applistPath,
      bundlesDir: setup.bundlesDir,
    },
  );
  warnAll(result.warnings);
  logui.print(
    result.fetched
      ? logui.success(`Fetched ${ref} into ${result.path}`)
      : logui.info(`${ref} is cached at ${result.path}. Pass --refresh to fetch it again.`),
  );
  if (result.shadow !== undefined) warnAll([result.shadow]);
};
