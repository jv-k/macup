/**
 * The machine facts the system box shows (#262): macOS, the hardware, the
 * disk, the shell, macup itself, and the version of every available backend.
 *
 * Doctor draws them above its sections and carries them under `system` in
 * `--json`. The dashboard header is to read the same data once the dashboard
 * shell lands (#260); until then doctor is the only reader. Every fact is read
 * through the {@link ExecRunner} or the injected deps, so the fixture runner
 * drives the whole collection. A fact that cannot be read is `null`, which
 * the box shows as unknown: the facts are orientation for a bug report, so a
 * missing one must never fail the run that wanted the rest.
 *
 * @module
 */

import { buildRegistry } from './plugins/registry';
import type { ExecRunner, Plugin } from './plugins/types';

/** The macOS release, as `sw_vers` reports it. */
export interface OsInfo {
  /** `macOS Tahoe`: the product name and, for a release we know, its marketing name. */
  name: string | null;
  /** `26.7`. */
  version: string | null;
  /** `25G227`. */
  build: string | null;
}

/** The disk that holds `/`, in bytes. */
export interface DiskInfo {
  freeBytes: number;
  totalBytes: number;
}

/** One available backend and the version its binary reports. */
export interface BackendVersion {
  /** The binary the backend's plugin requires first: `brew`, `npm`, `mas`. */
  bin: string;
  /** The first version number in `<bin> --version`, or `null` when it gives none. */
  version: string | null;
}

/** Everything the system box shows. `null` is a fact that could not be read. */
export interface SystemInfo {
  os: OsInfo;
  /** The model identifier, `Mac16,11`. */
  model: string | null;
  /** The CPU brand, `Apple M4 Pro`. */
  chip: string | null;
  /** The architecture macup runs as, `arm64`. Always known: the process reports it. */
  arch: string;
  memoryBytes: number | null;
  disk: DiskInfo | null;
  /** `$SHELL`. */
  shell: string | null;
  macupVersion: string;
  backends: BackendVersion[];
}

/** What collecting the facts needs: a subset of doctor's `CheckDeps`, so a caller other than doctor need not build a whole one. */
export interface SystemInfoDeps {
  readonly exec: ExecRunner;
  readonly env: NodeJS.ProcessEnv;
  readonly signal: AbortSignal;
  /** The plugins whose backends to version. Only the available ones are asked. */
  readonly plugins: readonly Plugin[];
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly macupVersion: string;
}

// Marketing names by major version. A release newer than this table still
// shows its product name and number, just without the name.
const MACOS_NAMES: Readonly<Record<string, string>> = {
  '11': 'Big Sur',
  '12': 'Monterey',
  '13': 'Ventura',
  '14': 'Sonoma',
  '15': 'Sequoia',
  '26': 'Tahoe',
};

/**
 * The first line `<bin> --version` prints, or `undefined` when the call fails
 * or prints nothing on stdout. Some backends (softwareupdate) have no version
 * flag, so a miss is ordinary and never thrown.
 */
export async function versionLine(
  exec: ExecRunner,
  bin: string,
  signal: AbortSignal,
): Promise<string | undefined> {
  return (await stdoutOf(exec, signal, bin, ['--version']))?.split('\n')[0]?.trim() || undefined;
}

// Trimmed stdout, or null for any failure: a throw, a non-zero exit, or no output.
async function stdoutOf(
  exec: ExecRunner,
  signal: AbortSignal,
  cmd: string,
  args: readonly string[],
): Promise<string | null> {
  try {
    const r = await exec.run(cmd, args, { kind: 'check', signal });
    const out = r.stdout.trim();
    return r.exitCode === 0 && out !== '' ? out : null;
  } catch {
    return null;
  }
}

function parseSwVers(out: string | null): OsInfo {
  const field = (key: string): string | null =>
    out?.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))?.[1]?.trim() || null;
  const product = field('ProductName');
  const version = field('ProductVersion');
  const codename = version === null ? undefined : MACOS_NAMES[version.split('.')[0] ?? ''];
  const name = product !== null && codename ? `${product} ${codename}` : product;
  return { name, version, build: field('BuildVersion') };
}

function parseBytes(out: string | null): number | null {
  return out !== null && /^\d+$/.test(out) ? Number(out) : null;
}

// `df -k /`: a header row, then the filesystem's 1024-byte blocks: total, used, available.
function parseDf(out: string | null): DiskInfo | null {
  const fields = out?.split('\n')[1]?.trim().split(/\s+/);
  const total = Number(fields?.[1]);
  const free = Number(fields?.[3]);
  if (!Number.isFinite(total) || !Number.isFinite(free)) return null;
  return { freeBytes: free * 1024, totalBytes: total * 1024 };
}

// The first binary of each plugin the registry finds available here, once
// each: the App Store and Xcode plugins both start with `mas`.
function availableBins(deps: SystemInfoDeps): string[] {
  const available = buildRegistry(deps.plugins, {
    platform: deps.platform,
    onPath: (bin) => deps.exec.onPath(bin),
  });
  const bins = available
    .map((p) => p.manifest.requires[0])
    .filter((bin): bin is string => bin !== undefined);
  return [...new Set(bins)];
}

/** Read every fact the system box shows, in parallel. Never throws: an unreadable fact is `null`. */
export async function collectSystemInfo(deps: SystemInfoDeps): Promise<SystemInfo> {
  const run = (cmd: string, args: readonly string[]) => stdoutOf(deps.exec, deps.signal, cmd, args);
  const sysctl = (key: string) => run('sysctl', ['-n', key]);
  const [swVers, model, chip, memsize, df, backends] = await Promise.all([
    run('sw_vers', []),
    sysctl('hw.model'),
    sysctl('machdep.cpu.brand_string'),
    sysctl('hw.memsize'),
    run('df', ['-k', '/']),
    Promise.all(
      availableBins(deps).map(async (bin) => ({
        bin,
        version:
          (await versionLine(deps.exec, bin, deps.signal))?.match(/\d+(?:\.\d+)*/)?.[0] ?? null,
      })),
    ),
  ]);
  return {
    os: parseSwVers(swVers),
    model,
    chip,
    arch: deps.arch,
    memoryBytes: parseBytes(memsize),
    disk: parseDf(df),
    shell: deps.env.SHELL || null,
    macupVersion: deps.macupVersion,
    backends,
  };
}
