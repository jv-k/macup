/**
 * The `pip` backend: Python packages installed with `pip3`, read from its
 * JSON listings.
 *
 * @module
 */

import { changesFrom } from '../src/plugins/changes';
import { defaultCheck } from '../src/plugins/defaults';
import { filterOutdated, mutateRefs } from '../src/plugins/helpers';
import { INSTALL_HINTS } from '../src/plugins/install-hints';
import type {
  InfoCommand,
  ListOptions,
  MutateOptions,
  PackageChanges,
  PackageRef,
  PackageStatus,
  Plugin,
  PluginContext,
  UninstallOptions,
} from '../src/plugins/types';

// `pip3 list --format=json` → [{ name, version }, …]
interface PipListEntry {
  name: string;
  version?: string;
}

// `pip3 list --outdated --format=json` → [{ name, version, latest_version }, …]
interface PipOutdatedEntry {
  name: string;
  latest_version?: string;
}

// pip is invoked as `pip3` — the binary Homebrew's python3 and most macOS
// setups provide. (A future enhancement could probe for `pip` too.)
const PIP = 'pip3';

// Parse the stdout of a `pip … --format=json` call into an array, or throw a
// diagnostic if pip failed or the payload isn't the JSON array we expect.
// Unlike `npm outdated` (which exits 1 to signal drift), pip's list commands
// exit 0 on success, so a non-zero code is a real failure worth surfacing.
function parseJsonArray<T>(
  label: string,
  result: { stdout: string; stderr: string; exitCode: number },
): T[] {
  if (result.exitCode !== 0) {
    throw new Error(
      `${label} exited ${result.exitCode}: ${result.stderr.trim() || result.stdout.trim()}`,
    );
  }
  const trimmed = result.stdout.trim();
  if (!trimmed) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error(`${label} produced unparseable JSON`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`${label} produced non-array JSON`);
  }
  return parsed as T[];
}

async function fetchStatus(ctx: PluginContext, onlyOutdated: boolean): Promise<PackageStatus[]> {
  const listResult = await ctx.exec.run(PIP, ['list', '--format=json'], {
    signal: ctx.signal,
    kind: 'query',
  });
  const installed = parseJsonArray<PipListEntry>(`${PIP} list`, listResult);

  // `pip list --outdated` hits the index and can be slow, but it's the only
  // way to learn latest versions; parse it into a name → latest map.
  const outdatedResult = await ctx.exec.run(PIP, ['list', '--outdated', '--format=json'], {
    signal: ctx.signal,
    kind: 'query',
  });
  const outdatedRaw = parseJsonArray<PipOutdatedEntry>(`${PIP} list --outdated`, outdatedResult);
  const latest = new Map<string, string>();
  for (const o of outdatedRaw) {
    if (o.latest_version !== undefined) latest.set(o.name, o.latest_version);
  }

  const result: PackageStatus[] = installed.map((e) => {
    const latestVersion = latest.get(e.name);
    const status: PackageStatus = {
      ref: { kind: 'pip', name: e.name },
      installed: true,
      installedVersion: e.version,
      updateStatus: latestVersion !== undefined ? 'outdated' : 'current',
    };
    if (latestVersion !== undefined) status.latestVersion = latestVersion;
    return status;
  });

  return filterOutdated(result, onlyOutdated);
}

// PEP 503's normalised name, so `PyYAML` from `pip list` meets `pyyaml`.
function canonical(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

// `pip3 show --verbose` prints one `Key: value` block per package, split by
// `---`, with `Project-URLs:` followed by indented `Label, url` lines. The
// URLs come back in the order they appear: `Home-page` first.
function parseShow(stdout: string): Map<string, string[]> {
  const byName = new Map<string, string[]>();
  for (const block of stdout.split(/^---$/m)) {
    let name: string | undefined;
    let inProjectUrls = false;
    const urls: string[] = [];
    for (const line of block.split('\n')) {
      if (!/^\s/.test(line)) inProjectUrls = line.startsWith('Project-URLs:');
      const field = /^(Name|Home-page):\s*(.*)$/.exec(line);
      if (field?.[1] === 'Name') name = field[2];
      else if (field?.[2]) urls.push(field[2]);
      const projectUrl = inProjectUrls ? /,\s*(https?:\/\/\S+)\s*$/.exec(line) : null;
      if (projectUrl?.[1]) urls.push(projectUrl[1]);
    }
    if (name) byName.set(canonical(name), urls);
  }
  return byName;
}

async function fetchChanges(
  ctx: PluginContext,
  refs: readonly PackageRef[],
): Promise<Array<PackageChanges | undefined>> {
  const r = await ctx.exec.run(PIP, ['show', '--verbose', ...refs.map((ref) => ref.name)], {
    signal: ctx.signal,
    kind: 'query',
  });
  // pip exits 1 when any name is missing and still prints the ones it found.
  const byName = parseShow(r.stdout);
  return refs.map((ref) => changesFrom(byName.get(canonical(ref.name)) ?? []));
}

// pip has no distinct "update" verb — `install --upgrade` both installs and
// upgrades. Only update passes --upgrade so a plain add doesn't force an
// already-satisfied package to the latest.
function pipArgs(action: 'install' | 'update', name: string): readonly [string, readonly string[]] {
  return [PIP, action === 'update' ? ['install', '--upgrade', name] : ['install', name]];
}

const pip: Plugin = {
  manifest: {
    id: 'pip',
    displayName: 'pip (global)',
    category: 'Python',
    supportedOS: ['darwin'],
    requires: [PIP],
    configKeys: ['pip'],
    capabilities: {
      list: true,
      install: true,
      update: true,
      track: true,
      untrack: true,
      outdated: true,
      info: true,
    },
  },

  check: defaultCheck('pip', [PIP], INSTALL_HINTS),

  async list(ctx: PluginContext, opts: ListOptions): Promise<PackageStatus[]> {
    return fetchStatus(ctx, opts.onlyOutdated ?? false);
  },

  async install(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await mutateRefs(ctx, refs, opts, (ref) => pipArgs('install', ref.name));
  },

  async update(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await mutateRefs(ctx, refs, opts, (ref) => pipArgs('update', ref.name));
  },

  // `-y` only answers pip's confirmation prompt, which would hang an
  // unattended run. It widens nothing (ADR 0039).
  /** @throws ErrMutateFailed naming every ref whose removal failed. */
  async uninstall(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: UninstallOptions,
  ): Promise<void> {
    await mutateRefs(ctx, refs, opts, (ref) => [PIP, ['uninstall', '-y', ref.name]]);
  },

  /** @throws ErrMutateFailed when `pip3 install` fails. */
  async rollback(
    ctx: PluginContext,
    ref: PackageRef,
    version: string,
    opts: MutateOptions,
  ): Promise<void> {
    await mutateRefs(ctx, [ref], opts, (r) => [PIP, ['install', `${r.name}==${version}`]]);
  },

  /** `pip3 show <name>`, which fails when run for a package not installed. */
  async infoCommand(_ctx: PluginContext, ref: PackageRef): Promise<InfoCommand> {
    return { cmd: PIP, args: ['show', ref.name] };
  },

  async changes(
    ctx: PluginContext,
    refs: readonly PackageRef[],
  ): Promise<Array<PackageChanges | undefined>> {
    return fetchChanges(ctx, refs);
  },
};

export default pip;
