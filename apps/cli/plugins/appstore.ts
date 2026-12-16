/**
 * The `appstore` backend: Mac App Store apps through the `mas` CLI, with
 * Xcode left to the `xcode` backend so it is not reported twice. When `mas list`
 * comes back empty, it falls back to the receipts on disk.
 *
 * @module
 */

import { homedir } from 'node:os';
import { join } from 'node:path';
import { ErrInfoFailed } from '../src/errors';
import { defaultCheck } from '../src/plugins/defaults';
import { safeParseJson, searchOutput } from '../src/plugins/helpers';
import { INSTALL_HINTS } from '../src/plugins/install-hints';
import type {
  Identified,
  IdentifiedPackage,
  InfoCommand,
  ListOptions,
  MutateOptions,
  PackageRef,
  PackageStatus,
  Plugin,
  PluginContext,
  SearchResult,
  UninstallOptions,
} from '../src/plugins/types';
import {
  MAS_ENV,
  discoverInstalledMasApps,
  parseMasInfoName,
  parseMasList,
  parseMasOutdated,
  parseMasSearch,
  runMas,
  runMasAction,
} from './mas';

// Xcode is handled by the dedicated xcode plugin; filter it from the
// generic App Store view to avoid double-reporting. We match either the
// numeric Adam ID (from `mas list`) or the bundle identifier (from the
// filesystem fallback).
const XCODE_IDS: ReadonlySet<string> = new Set(['497799835', 'com.apple.dt.Xcode']);

/**
 * Default install locations for App Store apps. The filesystem fallback
 * (used when `mas list` returns nothing) walks these for `_MASReceipt`-
 * bearing `.app` bundles. Exported so tests can register fixtures for
 * the same paths.
 */
export const APP_STORE_SEARCH_DIRS: readonly string[] = [
  '/Applications',
  join(homedir(), 'Applications'),
];

async function fetchStatus(ctx: PluginContext, onlyOutdated: boolean): Promise<PackageStatus[]> {
  const listOut = await runMas(ctx, ['list']);
  const listed = parseMasList(listOut.stdout).filter((e) => !XCODE_IDS.has(e.id));

  // Fallback: mas v6 returns empty stdout when apps aren't Spotlight-indexed
  // (`kMDItemAppStoreAdamID` missing). We recover the list off the filesystem,
  // but those entries carry bundle identifiers, and `mas outdated` is keyed by
  // Adam id — so currency is undeterminable. Report 'unknown' rather than a
  // false 'current' (ADR 0036). 'unknown' is not 'outdated', so an onlyOutdated
  // query returns nothing, and there is no point querying `mas outdated`.
  // A fallback row has no id: the bundle identifier is not an App Store id, so
  // it stays on the MasEntry for the Xcode filter, and the row matches by name
  // (ADR 0080, ADR 0090 amendment, #475).
  if (listed.length === 0) {
    if (onlyOutdated) return [];
    const fsApps = (await discoverInstalledMasApps(ctx, APP_STORE_SEARCH_DIRS)).filter(
      (e) => !XCODE_IDS.has(e.id),
    );
    return fsApps.map((e) => ({
      ref: { kind: 'appstore', name: e.name },
      installed: true,
      installedVersion: e.version,
      updateStatus: 'unknown' as const,
    }));
  }

  const outdatedOut = await runMas(ctx, ['outdated']);
  const outdatedMap = new Map<string, string>();
  for (const o of parseMasOutdated(outdatedOut.stdout)) {
    if (!XCODE_IDS.has(o.id)) outdatedMap.set(o.id, o.latest);
  }

  const result: PackageStatus[] = listed.map((e) => {
    const latest = outdatedMap.get(e.id);
    const status: PackageStatus = {
      ref: { kind: 'appstore', name: e.name, id: e.id },
      installed: true,
      installedVersion: e.version,
      updateStatus: latest !== undefined ? 'outdated' : 'current',
    };
    if (latest !== undefined) status.latestVersion = latest;
    return status;
  });

  return onlyOutdated ? result.filter((s) => s.updateStatus === 'outdated') : result;
}

// Whether two App Store titles are the same title, case aside.
const sameTitle = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const asPackage = ({ name, id }: IdentifiedPackage): IdentifiedPackage => ({ name, id });

/**
 * The App Store app one name or id stands for (#730). An id takes the name
 * `mas list` gives it, else the one `mas info` reports. A name takes the id of
 * the installed app with that title, else of the one `mas search` result with
 * that exact title. Several apps with the title, or none, give the
 * candidates: the apps with the title, else every search result.
 */
async function identifyOne(
  ctx: PluginContext,
  input: string,
  installed: readonly IdentifiedPackage[],
): Promise<Identified> {
  if (/^\d+$/.test(input)) {
    const listed = installed.find((e) => e.id === input);
    if (listed !== undefined) return { input, ...asPackage(listed) };
    const info = await runMas(ctx, ['info', input]);
    const name = info.exitCode === 0 ? parseMasInfoName(info.stdout) : undefined;
    return name === undefined
      ? { input, reason: 'no-id', candidates: [] }
      : { input, name, id: input };
  }
  const mine = installed.filter((e) => sameTitle(e.name, input));
  if (mine.length === 1) return { input, ...asPackage(mine[0] as IdentifiedPackage) };
  const found = parseMasSearch((await runMas(ctx, ['search', input])).stdout).map(asPackage);
  const exact = found.filter((e) => sameTitle(e.name, input));
  if (exact.length === 1) return { input, ...(exact[0] as IdentifiedPackage) };
  return exact.length > 1
    ? { input, reason: 'several', candidates: exact }
    : { input, reason: 'no-name', candidates: found };
}

/** What mas prints when a search matched no app. */
const NO_APPS_FOUND = /No apps found/;

const appstore: Plugin = {
  manifest: {
    id: 'appstore',
    displayName: 'Mac App Store',
    category: 'macOS',
    supportedOS: ['darwin'],
    requires: ['mas'],
    configKeys: ['appstore'],
    capabilities: {
      list: true,
      install: true,
      update: true,
      track: true,
      untrack: true,
      outdated: true,
      info: true,
    },
    // mas 7 needs root to install, update and uninstall an app: each writes
    // to /Applications. The host asks for the password once, then runs each
    // verb's commands as `sudo -n` (ADR 0040, ADR 0075, ADR 0101), so mas
    // never asks for it itself.
    elevates: ['install', 'update', 'uninstall'],
  },

  check: defaultCheck('appstore', ['mas'], INSTALL_HINTS),

  async list(ctx: PluginContext, opts: ListOptions): Promise<PackageStatus[]> {
    return fetchStatus(ctx, opts.onlyOutdated ?? false);
  },

  /**
   * The App Store's hits, each with its app id, so tracking one writes the
   * `{ name, id }` a new Mac installs from (#778, ADR 0107, ADR 0090). mas 7
   * prints one JSON object a line, and exits 1 with "No apps found" when
   * nothing matched, which is no results, not a failure.
   */
  async search(ctx: PluginContext, query: string): Promise<SearchResult[]> {
    const result = await runMas(ctx, ['search', '--json', query]);
    if (result.exitCode !== 0 && NO_APPS_FOUND.test(`${result.stderr}${result.stdout}`)) return [];
    return searchOutput(result)
      .split('\n')
      .flatMap((line): SearchResult[] => {
        const app = safeParseJson<{ adamID?: unknown; name?: unknown; description?: unknown }>(
          line,
        );
        if (typeof app?.adamID !== 'number' || typeof app.name !== 'string') return [];
        const summary =
          typeof app.description === 'string'
            ? app.description.trim().split('\n')[0]?.trim()
            : undefined;
        return summary
          ? [{ name: app.name, id: String(app.adamID), description: summary }]
          : [{ name: app.name, id: String(app.adamID) }];
      });
  },

  async install(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await runMasAction(ctx, refs, 'install', opts);
  },

  async update(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await runMasAction(ctx, refs, 'upgrade', opts);
  },

  /**
   * Run `mas uninstall <id>` for each ref, never with the mas dry-run flag:
   * a dry run prints the command and calls nothing (ADR 0040). It never
   * calls `sudo` itself; the host wraps the verb, as it does install and update.
   * @throws ErrMutateFailed naming every ref that failed, a ref with no Adam ID among them.
   */
  async uninstall(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: UninstallOptions,
  ): Promise<void> {
    await runMasAction(ctx, refs, 'uninstall', opts);
  },

  /**
   * `mas info <id>`: the app's store page. A ref with no App Store id, as a
   * name typed on the command line has, takes the id `mas list` gives that
   * name. A name made of digits is an id already.
   * @throws ErrInfoFailed when no installed app has the name.
   */
  async infoCommand(ctx: PluginContext, ref: PackageRef): Promise<InfoCommand> {
    const id =
      ref.id ??
      (/^\d+$/.test(ref.name)
        ? ref.name
        : parseMasList((await runMas(ctx, ['list'])).stdout).find((e) => e.name === ref.name)?.id);
    if (id === undefined)
      throw new ErrInfoFailed(`No App Store id for ${ref.name}, so mas cannot show it`);
    return { cmd: 'mas', args: ['info', id], env: MAS_ENV };
  },

  /** The App Store id of each name, or the name of each id, from one `mas list` and a search or lookup where it does not answer (#730). */
  async identify(ctx: PluginContext, inputs: readonly string[]): Promise<Identified[]> {
    const installed = parseMasList((await runMas(ctx, ['list'])).stdout).map(asPackage);
    const out: Identified[] = [];
    for (const input of inputs) out.push(await identifyOne(ctx, input, installed));
    return out;
  },

  // The App Store installs an app under the name `mas list` prints (ADR 0077).
  async appBundles(_ctx: PluginContext, refs: readonly PackageRef[]): Promise<string[]> {
    return refs.map((ref) => `/Applications/${ref.name}.app`);
  },
};

export default appstore;
