/**
 * The `cargo` backend: crates installed with `cargo install`, listed from
 * `cargo install --list` and compared against the registry's latest version.
 *
 * @module
 */

import semver from 'semver';
import { defaultCheck } from '../src/plugins/defaults';
import { filterOutdated, mutateRefs, searchOutput } from '../src/plugins/helpers';
import { INSTALL_HINTS } from '../src/plugins/install-hints';
import type {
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

const CARGO = 'cargo';

// `cargo install --list` prints one header line per installed crate at
// column 0, followed by its binary names indented by whitespace:
//
//   cargo-audit v0.18.3:
//       cargo-audit
//   cargo-edit v0.12.2 (https://github.com/killercup/cargo-edit#abc123):
//       cargo-add
//       cargo-upgrade
//   ripgrep v14.1.0:
//       rg
//
// The header is `<name> v<version>[ (<source>)]:`. A crate installed from the
// default crates.io registry has NO source suffix; the parenthesised source
// appears only for git/path/alt-registry installs — which we can't check
// against crates.io, so we flag them so their currency is left 'unknown'.
const HEADER_RE = /^(\S+) v([^\s:]+)( \([^)]*\))?:$/;

// `cargo search <name>` prints `<name> = "<version>"    # <description>`,
// one line per matching crate ranked by relevance. Match the line whose name
// is exactly the crate we asked about (a prefix like `ripgrep-all` must not
// masquerade as `ripgrep`).
function parseSearchLatest(name: string, stdout: string): string | undefined {
  for (const line of stdout.split('\n')) {
    const eq = line.indexOf(' = "');
    if (eq === -1) continue;
    if (line.slice(0, eq).trim() !== name) continue;
    const match = /"([^"]+)"/.exec(line.slice(eq));
    if (match) return match[1];
  }
  return undefined;
}

interface CargoCrate {
  name: string;
  version: string;
  // From the default crates.io registry (no source suffix), so `cargo search`
  // can tell us its latest published version.
  fromRegistry: boolean;
}

function parseCargoList(stdout: string): CargoCrate[] {
  const crates: CargoCrate[] = [];
  for (const line of stdout.split('\n')) {
    const match = HEADER_RE.exec(line);
    if (match) {
      crates.push({
        name: match[1] as string,
        version: match[2] as string,
        fromRegistry: match[3] === undefined,
      });
    }
  }
  return crates;
}

// cargo has no bulk "outdated" view (that needs the separate
// cargo-install-update crate). We learn each registry crate's latest version
// with a `cargo search` — one network query per crate, so unlike pip and go
// (two calls each, whatever the package count) this scales with the number of
// crates installed, and fetchStatus runs them one at a time to avoid spawning
// a subprocess per crate at once. Crates from a git/path source aren't on
// crates.io, so their currency stays undeterminable ('unknown', ADR 0036)
// rather than a false 'current'.
async function fetchLatest(ctx: PluginContext, name: string): Promise<string | undefined> {
  const result = await ctx.exec.run(CARGO, ['search', name, '--limit', '5'], {
    signal: ctx.signal,
    kind: 'query',
  });
  if (result.exitCode !== 0) return undefined;
  return parseSearchLatest(name, result.stdout);
}

async function statusFor(ctx: PluginContext, crate: CargoCrate): Promise<PackageStatus> {
  const base = {
    ref: { kind: 'cargo', name: crate.name },
    installed: true,
    installedVersion: crate.version,
  };
  if (!crate.fromRegistry) {
    return { ...base, updateStatus: 'unknown' };
  }
  const latest = await fetchLatest(ctx, crate.name);
  // Search missed, or either version isn't comparable semver — currency can't
  // be determined, so report 'unknown' rather than guess (ADR 0036).
  if (latest === undefined || !semver.valid(latest) || !semver.valid(crate.version)) {
    return { ...base, updateStatus: 'unknown' };
  }
  if (semver.gt(latest, crate.version)) {
    return { ...base, updateStatus: 'outdated', latestVersion: latest };
  }
  return { ...base, updateStatus: 'current' };
}

async function fetchStatus(ctx: PluginContext, onlyOutdated: boolean): Promise<PackageStatus[]> {
  const listResult = await ctx.exec.run(CARGO, ['install', '--list'], {
    signal: ctx.signal,
    kind: 'query',
  });
  // Unlike npm/pnpm `outdated`, `cargo install --list` exits 0 on success, so
  // a non-zero code is a real failure worth surfacing rather than flattening
  // to an empty set.
  if (listResult.exitCode !== 0) {
    throw new Error(
      `${CARGO} install --list exited ${listResult.exitCode}: ${listResult.stderr.trim() || listResult.stdout.trim()}`,
    );
  }

  const crates = parseCargoList(listResult.stdout);
  const statuses: PackageStatus[] = [];
  for (const crate of crates) {
    statuses.push(await statusFor(ctx, crate));
  }
  return filterOutdated(statuses, onlyOutdated);
}

// cargo has no distinct "update" verb: `cargo install <name>` installs a new
// crate and, when a newer version exists, upgrades an installed one in place
// (it no-ops when already current). Both actions run the same argv, per the
// spec's `cargo install <pkg>` prescription (#20). Note this always resolves
// <name> from the DEFAULT crates.io registry: a crate originally installed
// from a git/path source is replaced by the crates.io crate of that name (not
// its original source) — which is also why such crates report 'unknown'
// currency above rather than being offered for auto-update.
function cargoInstallArgs(ref: PackageRef): readonly [string, readonly string[]] {
  return [CARGO, ['install', ref.name]];
}

/** How many crates a search asks crates.io for, which allows at most 100. */
const SEARCH_LIMIT = 20;

/** One crate in `cargo search` output: `name = "version"`, then `# description` when it has one. */
const CRATE_LINE = /^([A-Za-z0-9_-]+) = "[^"]*"(?:\s+#\s*(.*\S))?$/;

const cargo: Plugin = {
  manifest: {
    id: 'cargo',
    displayName: 'cargo (global)',
    category: 'Rust',
    supportedOS: ['darwin'],
    requires: [CARGO],
    configKeys: ['cargo'],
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

  check: defaultCheck('cargo', [CARGO], INSTALL_HINTS),

  async list(ctx: PluginContext, opts: ListOptions): Promise<PackageStatus[]> {
    return fetchStatus(ctx, opts.onlyOutdated ?? false);
  },

  /**
   * crates.io's hits (#778, ADR 0107). `cargo search` has no JSON, so each
   * `name = "version"    # description` line is one crate, and any other line,
   * such as the closing `... and 412 crates more`, is not.
   */
  async search(ctx: PluginContext, query: string): Promise<SearchResult[]> {
    const result = await ctx.exec.run('cargo', ['search', query, '--limit', String(SEARCH_LIMIT)], {
      signal: ctx.signal,
      kind: 'query',
    });
    return searchOutput(result)
      .split('\n')
      .flatMap((line): SearchResult[] => {
        const hit = CRATE_LINE.exec(line.trim());
        if (hit === null) return [];
        const [, name = '', description] = hit;
        return description ? [{ name, description }] : [{ name }];
      });
  },

  async install(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await mutateRefs(ctx, refs, opts, cargoInstallArgs);
  },

  async update(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await mutateRefs(ctx, refs, opts, cargoInstallArgs);
  },

  /** @throws ErrMutateFailed naming every ref whose removal failed. */
  async uninstall(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: UninstallOptions,
  ): Promise<void> {
    await mutateRefs(ctx, refs, opts, (ref) => [CARGO, ['uninstall', ref.name]]);
  },

  /** `cargo info <name>`, which fails when run for a crate the registry lacks. */
  async infoCommand(_ctx: PluginContext, ref: PackageRef): Promise<InfoCommand> {
    return { cmd: CARGO, args: ['info', ref.name] };
  },
};

export default cargo;
