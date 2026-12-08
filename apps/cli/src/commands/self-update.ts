/**
 * `macup self-update` — upgrade macup through the channel that installed it
 * (issue #34, ADR 0069).
 *
 * macup reads where it runs from, names the package manager that owns that
 * path, and hands the upgrade to that manager, so the manager's record of what
 * is installed stays true. The one copy macup replaces itself is a release
 * binary that no manager owns (`self-update-binary.ts`). A project-local
 * install or a source checkout gets a message that says why nothing ran.
 *
 * The core ({@link runSelfUpdate}) returns data and prints nothing (ADR 0054),
 * and takes the paths, the version and the environment as inputs, so the tests
 * drive every branch against a fixture runner. {@link runSelfUpdateAction}
 * wires it to the live process and renders the result.
 *
 * @module
 */

import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineCommand } from 'citty';
import semver from 'semver';
import { z } from 'zod';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { ErrSelfUpdate, ErrUsage } from '../errors';
import { boundedFailureMessage, safeParseJson } from '../plugins/helpers';
import type { ExecResult, ExecRunner } from '../plugins/types';
import * as logui from '../ui/log';
import { getVersion } from '../version';
import { binaryDryRun, updateBinary } from './self-update-binary';

/** The package managers that can own a macup install, and so can upgrade it. */
export type InstallChannel = 'brew' | 'npm' | 'pnpm' | 'bun' | 'yarn';

/** What upgrades a copy: its install channel, or macup itself for a release binary no manager owns. */
export type UpdateRoute = InstallChannel | 'binary';

/** Where the newest published version of a channel is read from. */
type LatestSource = 'brew' | 'registry';

interface ChannelSpec {
  /** The manager's name as prose. */
  readonly label: string;
  /** The binary the upgrade runs, which must be on PATH. */
  readonly bin: string;
  /** Arguments of the upgrade command. */
  readonly upgrade: readonly string[];
  readonly latest: LatestSource;
}

// The package name is the same on every channel: the npm package, and the
// formula in the tap (and in homebrew-core, should #23 land).
const PACKAGE = 'macup';
const DEFAULT_REGISTRY = 'https://registry.npmjs.org';

const CHANNELS: Readonly<Record<InstallChannel, ChannelSpec>> = {
  brew: { label: 'Homebrew', bin: 'brew', upgrade: ['upgrade', PACKAGE], latest: 'brew' },
  npm: {
    label: 'npm',
    bin: 'npm',
    upgrade: ['install', '-g', `${PACKAGE}@latest`],
    latest: 'registry',
  },
  pnpm: {
    label: 'pnpm',
    bin: 'pnpm',
    upgrade: ['add', '-g', `${PACKAGE}@latest`],
    latest: 'registry',
  },
  bun: {
    label: 'bun',
    bin: 'bun',
    upgrade: ['add', '-g', `${PACKAGE}@latest`],
    latest: 'registry',
  },
  yarn: {
    label: 'yarn',
    bin: 'yarn',
    upgrade: ['global', 'add', `${PACKAGE}@latest`],
    latest: 'registry',
  },
};

// Each rule reads one resolved path. Order matters: the specific global
// layouts come before npm's, and a path under `node_modules` that matches none
// of them is a project-local install, which no global upgrade should touch.
// pnpm moved its global directory between major versions, so its rule asks
// only for a `pnpm` (or `.pnpm`) segment with a `global` segment after it.
// From pnpm 11 that segment survives only in the unresolved script path.
const CHANNEL_RULES: readonly (readonly [InstallChannel, RegExp])[] = [
  ['brew', /\/Cellar\/macup\//],
  ['bun', /\/\.bun\/install\/global\/node_modules\//],
  ['yarn', /\/yarn\/global\/node_modules\//],
  ['pnpm', /\/\.?pnpm\/(?:.*\/)?global\/.*\/node_modules\//],
  ['npm', /\/lib\/node_modules\//],
];

/**
 * Name the package manager that owns this copy of macup, from the paths it
 * runs from. Pure, so the layouts are testable without an install.
 * @returns the channel of the first path a rule matches, or undefined when no manager owns any of them.
 */
export function detectChannel(paths: readonly string[]): InstallChannel | undefined {
  for (const path of paths) {
    for (const [channel, rule] of CHANNEL_RULES) {
      if (rule.test(path)) return channel;
    }
  }
  return undefined;
}

/**
 * The paths this process runs from: the npm launcher's script when one started
 * it, the entry script, then the executable. Each script path is listed with
 * symlinks resolved and then as it was given, and the executable resolved. The
 * script comes before the executable because under Node the executable is
 * `node` itself. The unresolved form is kept because pnpm 11 and later link a
 * global package into the shared store, so only the path the bin shim named
 * still says "global". In the compiled binary the script path is virtual and
 * does not resolve, so the executable is the one that counts, unless the
 * launcher passed its own path on.
 */
export function runningPaths(
  argv: readonly string[] = process.argv,
  execPath: string = process.execPath,
  launcher?: string,
): string[] {
  const paths: string[] = [];
  const scripts = [launcher, argv[1]];
  for (const candidate of [...scripts, execPath]) {
    if (!candidate) continue;
    try {
      const resolved = realpathSync(candidate);
      paths.push(resolved);
      const given = resolve(candidate);
      if (scripts.includes(candidate) && given !== resolved) paths.push(given);
    } catch {
      // Not on disk (the compiled binary's virtual entry): nothing to classify.
    }
  }
  return paths;
}

/**
 * What self-update reads about the running copy. The npm launcher (ADR 0065)
 * sets `MACUP_LAUNCHER` to the path its bin shim named before it starts the
 * compiled binary. That binary is a package manager's, never an unowned one
 * for macup to replace, even where no channel rule knows the layout.
 */
export function runningCopy(
  argv: readonly string[] = process.argv,
  execPath: string = process.execPath,
  env: NodeJS.ProcessEnv = process.env,
): { paths: string[]; compiled: boolean } {
  const launcher = env.MACUP_LAUNCHER || undefined;
  return {
    paths: runningPaths(argv, execPath, launcher),
    compiled: isCompiledBinary(argv) && launcher === undefined,
  };
}

/**
 * Whether this process is the `bun build --compile` binary. Its entry script
 * lives in the virtual filesystem bun embeds, which no other way of running
 * macup produces.
 */
export function isCompiledBinary(argv: readonly string[] = process.argv): boolean {
  return argv[1]?.startsWith('/$bunfs/') === true;
}

/** Everything {@link runSelfUpdate} reads, injected so no branch needs a real install. */
export interface SelfUpdateDeps {
  readonly exec: ExecRunner;
  readonly signal: AbortSignal;
  /** Resolved paths this process runs from. @see {@link runningCopy} */
  readonly paths: readonly string[];
  /** The running version. */
  readonly currentVersion: string;
  /** Read for `npm_config_registry` and `MACUP_RELEASES_URL`, so a mirror or a test source is honoured. */
  readonly env: NodeJS.ProcessEnv;
  /** Whether this process is the compiled binary, started by no launcher. @see {@link runningCopy} */
  readonly compiled: boolean;
  /** `process.arch`, which names the release binary to download. */
  readonly arch: string;
}

/** The flags of `macup self-update`. */
export interface SelfUpdateOptions {
  /** Report whether a newer version exists, and install nothing. */
  readonly check?: boolean;
  /** Return the commands a real run would start, and start none. */
  readonly dryRun?: boolean;
}

/** What a run found or did. `available` is the `--check` answer when a newer version exists. */
export type SelfUpdateResult =
  | {
      readonly status: 'current' | 'available' | 'updated';
      readonly channel: UpdateRoute;
      readonly current: string;
      readonly latest: string;
    }
  | {
      readonly status: 'dry-run';
      readonly channel: UpdateRoute;
      /** Each command a real run would start, in order, as one line. */
      readonly commands: readonly string[];
    };

const RegistryLatest = z.object({ version: z.string() });
const BrewInfo = z.object({
  formulae: z.array(z.object({ versions: z.object({ stable: z.string() }) })).min(1),
});

function registryUrl(env: NodeJS.ProcessEnv): string {
  const base = env.npm_config_registry || env.NPM_CONFIG_REGISTRY || DEFAULT_REGISTRY;
  return `${base.replace(/\/+$/, '')}/${PACKAGE}/latest`;
}

// The commands that read the newest version, per source. Homebrew answers from
// its local copy of the tap, so that copy is refreshed first.
function lookupCommands(
  source: LatestSource,
  env: NodeJS.ProcessEnv,
): readonly (readonly [string, readonly string[]])[] {
  if (source === 'brew') {
    return [
      ['brew', ['update']],
      ['brew', ['info', '--json=v2', PACKAGE]],
    ];
  }
  // curl ships with macOS, where every channel's own `view` command does not
  // exist on every machine (and bun's needs a project directory).
  return [['curl', ['-fsSL', '--max-time', '20', registryUrl(env)]]];
}

function parseLatest(source: LatestSource, stdout: string): string | undefined {
  const json = safeParseJson<unknown>(stdout);
  if (source === 'brew') {
    const parsed = BrewInfo.safeParse(json);
    return parsed.success ? parsed.data.formulae[0]?.versions.stable : undefined;
  }
  const parsed = RegistryLatest.safeParse(json);
  return parsed.success ? parsed.data.version : undefined;
}

async function latestVersion(deps: SelfUpdateDeps, spec: ChannelSpec): Promise<string> {
  let last: ExecResult = { stdout: '', stderr: '', exitCode: 0 };
  for (const [cmd, args] of lookupCommands(spec.latest, deps.env)) {
    last = await deps.exec.run(cmd, args, { signal: deps.signal, kind: 'query' });
    if (last.exitCode !== 0) {
      throw new ErrSelfUpdate(
        `Could not read the latest macup version from ${spec.label}: \`${cmd} ${args.join(' ')}\` failed.\n${boundedFailureMessage(last)}`,
      );
    }
  }
  const latest = parseLatest(spec.latest, last.stdout);
  if (!latest || !semver.valid(latest)) {
    throw new ErrSelfUpdate(
      `Could not read the latest macup version from ${spec.label}: the answer held no version.`,
    );
  }
  return latest;
}

function commandLine(cmd: string, args: readonly string[]): string {
  return `${cmd} ${args.join(' ')}`;
}

// A copy no package manager owns. The compiled binary is a file someone
// downloaded, and macup replaces it. Anything else is a project-local install
// or a source checkout, where the project's own tooling decides the version.
async function updateUnowned(
  deps: SelfUpdateDeps,
  opts: SelfUpdateOptions,
): Promise<SelfUpdateResult> {
  const target = deps.paths[0];
  if (!deps.compiled || !target) {
    throw new ErrSelfUpdate(
      `macup cannot update this copy: it runs from ${target ?? 'an unknown location'}, which no package manager owns.\nSelf-update supports Homebrew, a global install by npm, pnpm, bun or yarn, and a downloaded release binary.\nA project-local install is updated by that project's package manager.`,
    );
  }
  if (!deps.exec.onPath('curl')) {
    throw new ErrSelfUpdate('macup downloads a release binary with `curl`, which is not on PATH.');
  }
  const binary = { ...deps, target };
  if (opts.dryRun) return { status: 'dry-run', channel: 'binary', commands: binaryDryRun(binary) };
  return { channel: 'binary', ...(await updateBinary(binary, { check: opts.check })) };
}

/**
 * Upgrade macup through the package manager that installed it, or replace a
 * release binary that no manager owns.
 *
 * A dry run starts nothing at all, the version lookup included, because the
 * lookup is a network call and Homebrew's refreshes its taps. `--check` is the
 * read-only way to ask whether a newer version exists.
 * @throws {@link ErrUsage} when `check` and `dryRun` are both set.
 * @throws {@link ErrSelfUpdate} when nothing can update this copy, the manager is not on PATH, the latest version cannot be read, or the upgrade fails.
 */
export async function runSelfUpdate(
  deps: SelfUpdateDeps,
  opts: SelfUpdateOptions = {},
): Promise<SelfUpdateResult> {
  if (opts.check && opts.dryRun) {
    throw new ErrUsage('`--check` and `--dry-run` cannot be used together: pick one.');
  }

  const channel = detectChannel(deps.paths);
  if (!channel) return updateUnowned(deps, opts);
  const spec = CHANNELS[channel];
  if (!deps.exec.onPath(spec.bin)) {
    throw new ErrSelfUpdate(
      `macup was installed with ${spec.label}, but \`${spec.bin}\` is not on PATH.`,
    );
  }

  if (opts.dryRun) {
    const lookups = spec.latest === 'brew' ? [commandLine('brew', ['update'])] : [];
    return {
      status: 'dry-run',
      channel,
      commands: [...lookups, commandLine(spec.bin, spec.upgrade)],
    };
  }

  const current = deps.currentVersion;
  const latest = await latestVersion(deps, spec);
  if (!semver.gt(latest, current)) return { status: 'current', channel, current, latest };
  if (opts.check) return { status: 'available', channel, current, latest };

  const result = await deps.exec.run(spec.bin, spec.upgrade, {
    signal: deps.signal,
    kind: 'user-action',
  });
  if (result.exitCode !== 0) {
    throw new ErrSelfUpdate(
      `\`${commandLine(spec.bin, spec.upgrade)}\` failed, so macup is still ${current}.\n${boundedFailureMessage(result)}`,
    );
  }
  return { status: 'updated', channel, current, latest };
}

/** What upgrades a copy, as prose: its package manager's name, or `release binary`. */
export const routeLabel = (route: UpdateRoute): string =>
  route === 'binary' ? 'release binary' : CHANNELS[route].label;

/** The lines the user reads for a result, without colour so they are assertable. */
export function describeSelfUpdate(result: SelfUpdateResult): string[] {
  const binary = result.channel === 'binary';
  const via = routeLabel(result.channel);
  switch (result.status) {
    case 'dry-run':
      return result.commands.map((c) => `[dry-run] ${c}`);
    case 'current':
      return [`macup ${result.current} is the latest version (${via}).`];
    case 'available':
      return [
        `macup ${result.latest} is available (installed: ${result.current}). Run \`macup self-update\` to install it ${binary ? 'in place of this binary' : `with ${via}`}.`,
      ];
    case 'updated':
      return [
        `Updated macup ${result.current} ${logui.GLYPHS.arrow} ${result.latest} ${binary ? 'in place' : `with ${via}`}.`,
      ];
  }
}

/**
 * Wires {@link runSelfUpdate} to the live process and prints the result.
 * `--check` exits 1 when a newer version exists, the same convention as
 * `macup check`, so a script can branch on it.
 */
export async function runSelfUpdateAction(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const result = await runSelfUpdate(
    {
      exec: deps.exec,
      signal: deps.signal,
      ...runningCopy(process.argv, process.execPath, deps.env),
      currentVersion: getVersion(),
      env: deps.env,
      arch: process.arch,
    },
    { check: args.check === true, dryRun: args['dry-run'] === true },
  );
  const lines = describeSelfUpdate(result);
  for (const line of lines) {
    if (result.status === 'updated') logui.print(logui.success(line));
    else if (result.status === 'available') logui.print(logui.info(line));
    else logui.print(line);
  }
  if (result.status === 'available') process.exitCode = 1;
}

/** `macup self-update`. */
export function buildSelfUpdateCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('self-update'),
    run: ({ args }) => runSelfUpdateAction(args, deps),
  });
}
