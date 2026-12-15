/**
 * The `go` backend: binaries installed with `go install`, found by scanning
 * the install directory. A go binary names no registry, so its currency is
 * always `unknown` (ADR 0036).
 *
 * @module
 */

import { ErrInfoFailed, ErrMutateFailed, type MutateFailure } from '../src/errors';
import { defaultCheck } from '../src/plugins/defaults';
import { boundFailureText, filterOutdated, mutateRefs } from '../src/plugins/helpers';
import { INSTALL_HINTS } from '../src/plugins/install-hints';
import type {
  InfoCommand,
  ListOptions,
  MutateOptions,
  PackageRef,
  PackageStatus,
  Plugin,
  PluginContext,
  UninstallOptions,
} from '../src/plugins/types';

const GO = 'go';

// A go binary carries no registry and no reliable self-reported version, so
// there is nothing to check "latest" against: currency is always 'unknown'
// (ADR 0036) and `update` is a reinstall of the latest published version, not
// a diff-then-upgrade. Listing is a directory scan of the install target.

// `go install` drops binaries into GOBIN when set, otherwise `<GOPATH>/bin`.
// `go env GOBIN GOPATH` prints the two values, one per line, in that order.
async function binDir(ctx: PluginContext): Promise<string> {
  const result = await ctx.exec.run(GO, ['env', 'GOBIN', 'GOPATH'], {
    signal: ctx.signal,
    kind: 'query',
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `${GO} env exited ${result.exitCode}: ${result.stderr.trim() || result.stdout.trim()}`,
    );
  }
  const [gobin = '', gopath = ''] = result.stdout.split('\n');
  if (gobin.trim()) return gobin.trim();
  // GOPATH may be a `:`-separated list; `go install` targets the first entry's
  // bin when GOBIN is unset, so a bare join would yield an invalid `/a:/b/bin`.
  const firstGopath = gopath.trim().split(':')[0] ?? '';
  return `${firstGopath}/bin`;
}

interface GoBinary {
  // The binary's file, from the header line: what `rm` deletes on uninstall.
  // Its name is the command's, which need not be the import path's last
  // segment (`.../cmd/foo/v2` installs `foo`).
  file: string;
  // The main package import path from the `path` line — the argument
  // `go install <path>@latest` needs, and the package's stable identity.
  path: string;
  // The module version from the `mod` line. Best-effort: absent for a binary
  // that reports no module info, in which case the version is left undefined.
  version?: string;
}

// `go version -m <dir>` walks the directory and, per Go binary, prints a header
// line at column 0 (`<filepath>: go<toolchain>`) followed by tab-indented
// attributes: `path <import>`, `mod <module> <version> <hash>`, and `dep`/`build`
// lines we ignore. A non-Go file produces no output at all. A binary built
// outside module mode has a header but no `path`, so it can't be reinstalled —
// we skip it rather than surface something we can't act on.
function parseGoVersion(stdout: string): GoBinary[] {
  const binaries: GoBinary[] = [];
  let current: GoBinary | undefined;
  const flush = () => {
    if (current?.path) binaries.push(current);
    current = undefined;
  };
  for (const line of stdout.split('\n')) {
    if (line.startsWith('\t')) {
      if (!current) continue;
      const [key, ...vals] = line.slice(1).split('\t');
      if (key === 'path') current.path = vals[0] ?? '';
      else if (key === 'mod') current.version = vals[1];
    } else if (line.trim() !== '') {
      // A header line begins a new binary; finalize the previous one first.
      // The file is everything before the last `: `, which precedes the
      // toolchain version.
      flush();
      const sep = line.lastIndexOf(': ');
      current = { file: sep === -1 ? line.trim() : line.slice(0, sep), path: '' };
    }
  }
  flush();
  return binaries;
}

// `go version -m` on a bin directory that was never created (nothing has been
// `go install`ed yet) fails with a stat error. That is "nothing installed",
// not a fault, so it maps to an empty list; any other failure is surfaced.
const MISSING_DIR_RE = /no such file or directory|does not exist|cannot find/i;

// Every module-mode binary in the install directory. Two `query` calls, which
// run in a dry run too, as every `list()` does.
async function installedBinaries(ctx: PluginContext): Promise<GoBinary[]> {
  const dir = await binDir(ctx);
  const result = await ctx.exec.run(GO, ['version', '-m', dir], {
    signal: ctx.signal,
    kind: 'query',
  });
  if (result.exitCode !== 0) {
    if (MISSING_DIR_RE.test(result.stderr)) return [];
    throw new Error(
      `${GO} version -m ${dir} exited ${result.exitCode}: ${result.stderr.trim() || result.stdout.trim()}`,
    );
  }
  return parseGoVersion(result.stdout);
}

async function fetchStatus(ctx: PluginContext, onlyOutdated: boolean): Promise<PackageStatus[]> {
  const statuses: PackageStatus[] = (await installedBinaries(ctx)).map((bin) => ({
    ref: { kind: 'go', name: bin.path },
    installed: true,
    installedVersion: bin.version,
    updateStatus: 'unknown',
  }));
  return filterOutdated(statuses, onlyOutdated);
}

// go has no distinct "update" verb: `go install <pkg>@latest` installs a new
// binary and replaces an installed one with the latest published version.
// Both actions run the same argv, per the spec (#21).
function goInstallArgs(ref: PackageRef): readonly [string, readonly string[]] {
  return [GO, ['install', `${ref.name}@latest`]];
}

const go: Plugin = {
  manifest: {
    id: 'go',
    displayName: 'go (global)',
    category: 'Go',
    supportedOS: ['darwin'],
    requires: [GO],
    configKeys: ['go'],
    capabilities: {
      list: true,
      install: true,
      update: true,
      track: true,
      untrack: true,
      // No registry to diff against, so currency is never computed (ADR 0036).
      outdated: false,
      info: true,
    },
  },

  check: defaultCheck('go', [GO], INSTALL_HINTS),

  async list(ctx: PluginContext, opts: ListOptions): Promise<PackageStatus[]> {
    return fetchStatus(ctx, opts.onlyOutdated ?? false);
  },

  async install(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await mutateRefs(ctx, refs, opts, goInstallArgs);
  },

  async update(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await mutateRefs(ctx, refs, opts, goInstallArgs);
  },

  /**
   * go has no uninstall command, so this deletes the binary `go install` put
   * in the install directory, with `rm` through the runner (ADR 0082
   * decision 1). A ref whose import path has no binary there fails on its
   * own, and the rest still run.
   * @throws ErrMutateFailed naming every ref that failed, in ref order, after every ref was attempted.
   * @throws Error when `go env` or `go version -m` fails, before any ref is attempted, as `list()` does.
   */
  async uninstall(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: UninstallOptions,
  ): Promise<void> {
    const files = new Map((await installedBinaries(ctx)).map((bin) => [bin.path, bin.file]));
    const failures: MutateFailure[] = refs
      .filter((ref) => !files.has(ref.name))
      .map((ref) => ({
        ref,
        message: boundFailureText(`no binary for ${ref.name} in the go install directory`),
      }));
    const found = refs.filter((ref) => files.has(ref.name));
    try {
      await mutateRefs(ctx, found, opts, (ref) => ['rm', [files.get(ref.name) as string]]);
    } catch (err) {
      if (!(err instanceof ErrMutateFailed)) throw err;
      failures.push(...err.failures);
    }
    if (failures.length > 0) {
      failures.sort((a, b) => refs.indexOf(a.ref) - refs.indexOf(b.ref));
      throw new ErrMutateFailed(failures);
    }
  },

  /**
   * `go version -m` on the binary `go install` put in the install directory
   * for the import path: its toolchain, module and build settings. Finding
   * the binary lists the install directory, as `list()` does.
   * @throws ErrInfoFailed when no binary there has the import path; Error
   * when `go env` or the directory's listing fails, as `list()` does.
   */
  async infoCommand(ctx: PluginContext, ref: PackageRef): Promise<InfoCommand> {
    const bin = (await installedBinaries(ctx)).find((b) => b.path === ref.name);
    if (bin === undefined)
      throw new ErrInfoFailed(`No binary for ${ref.name} in the go install directory`);
    return { cmd: GO, args: ['version', '-m', bin.file] };
  },
};

export default go;
