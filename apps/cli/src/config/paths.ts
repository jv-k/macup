/**
 * Where config lives, and how that was decided.
 *
 * Resolution is CLI over env over default (ADR 0021, ADR 0044). Pure apart from
 * an injected existence probe, so the precedence order is unit-testable without
 * touching a real filesystem.
 *
 * @module
 */

import { dirname, isAbsolute, join, resolve } from 'node:path';

/**
 * Which rule chose the applist path, in precedence order. Reported by `macup
 * config` and `doctor` so "why is it reading that file?" has an answer, and
 * used to tell an explicitly named applist from a defaulted one.
 */
export type PathSource =
  | 'flag-applist'
  | 'env-applist'
  | 'env-macup'
  | 'env-legacy'
  | 'xdg-macup'
  | 'home-macup'
  | 'legacy-home';

/**
 * A pre-1.x config found at the predecessor tool's location. macup reads and
 * writes it in place and never moves it (ADR 0021, amended); `to` is where the
 * user can move it to adopt the current location.
 */
export interface LegacyLocation {
  /** Where the pre-1.x config is, and where macup keeps reading and writing it. */
  from: string;
  /** The current default location, for the user to move it to. */
  to: string;
}

/** Everything downstream needs about where config lives, and how that was decided. */
export interface PathResolution {
  /** The applist this run reads and writes, absolute. */
  applistPath: string;
  /** Its directory, which is also what `doctor` checks for writability. */
  configDir: string;
  /** `backups/` beside the applist. */
  backupDir: string;
  /** Which rule chose the path. @see {@link PathSource} */
  source: PathSource;
  /**
   * True when the user named this applist themselves, via `--applist` or
   * `$MACUP_APPLIST` (ADR 0044). A named applist that isn't there is a typo,
   * not a first run, so callers that would otherwise create the file refuse
   * instead. The default locations — and `$MACUP_CONFIG`, whose lenient
   * first-run behaviour predates the flag — stay implicit.
   */
  explicit: boolean;
  /** Set when the chosen source is deprecated, so the caller can say so once. */
  deprecationWarning?: string;
  /** Set when the applist is a pre-1.x config at the legacy location. @see {@link LegacyLocation} */
  legacyLocation?: LegacyLocation;
}

/**
 * How the user named this applist, for messages that have to say so. Only
 * meaningful when the resolution is `explicit`; the implicit sources are the
 * ones nobody had to ask for.
 */
export function selectorLabel(paths: Pick<Partial<PathResolution>, 'source'>): string {
  return paths.source === 'flag-applist' ? '--applist' : '$MACUP_APPLIST';
}

/**
 * Inputs to {@link resolveConfigPaths}. The environment, home directory, and
 * existence probe are all passed in rather than read, which is what makes the
 * resolution order unit-testable without touching a real filesystem.
 */
export interface ResolveOptions {
  /** The environment to read the override variables from. */
  env: Partial<Record<string, string>>;
  /** Home directory, for `~` expansion and the default locations. */
  home: string;
  /** Filesystem probe, injected so resolution is testable without a real disk. */
  exists: (path: string) => boolean;
  /** `--applist <path>`, already stripped from argv. Wins over every env var. */
  applist?: string;
  /** Base for relative paths; defaults to the process working directory. */
  cwd?: string;
}

/**
 * Absolute path for a user-supplied file location: `~` expands to home, then
 * anything relative resolves against cwd. Only a leading `~` alone or followed
 * by a separator expands — `~user` is another account's home, which we can't
 * resolve, and a mid-path `~` is an ordinary directory name.
 *
 * Shared by every path a user can name on the command line (`--applist`, #17;
 * `--log`, #16), so they cannot drift into spelling `~` differently.
 */
export function expandUserPath(input: string, home: string, cwd: string): string {
  let path = input;
  if (path === '~') path = home;
  else if (path.startsWith('~/')) path = join(home, path.slice(2));
  return isAbsolute(path) ? path : resolve(cwd, path);
}

function finalise(
  applistPath: string,
  source: PathSource,
  extra: Partial<PathResolution> = {},
): PathResolution {
  const configDir = dirname(applistPath);
  return {
    applistPath,
    configDir,
    backupDir: join(configDir, 'backups'),
    source,
    explicit: false,
    ...extra,
  };
}

/**
 * Resolve which applist this run uses, and where its backups go.
 *
 * Precedence is CLI over env over default, the invariant in
 * `docs/CODING_STANDARDS.md`: `--applist`, `$MACUP_APPLIST`, `$MACUP_CONFIG`,
 * `$MACOS_UPDATETOOL_CONFIG` (deprecated), then the XDG or home default, with
 * the pre-1.x location honoured only when nothing newer exists (ADR 0021,
 * ADR 0044).
 *
 * Pure: no filesystem access beyond the injected `exists` probe.
 */
export function resolveConfigPaths(opts: ResolveOptions): PathResolution {
  const { env, home, exists } = opts;
  const cwd = opts.cwd ?? process.cwd();

  // CLI > env > default (see docs/CODING_STANDARDS.md — config precedence is
  // invariant). `--applist` is the only CLI tier, so it leads.
  if (opts.applist) {
    return finalise(expandUserPath(opts.applist, home, cwd), 'flag-applist', { explicit: true });
  }

  if (env.MACUP_APPLIST) {
    return finalise(expandUserPath(env.MACUP_APPLIST, home, cwd), 'env-applist', {
      explicit: true,
    });
  }

  if (env.MACUP_CONFIG) {
    return finalise(env.MACUP_CONFIG, 'env-macup');
  }

  if (env.MACOS_UPDATETOOL_CONFIG) {
    return finalise(env.MACOS_UPDATETOOL_CONFIG, 'env-legacy', {
      deprecationWarning: '$MACOS_UPDATETOOL_CONFIG is deprecated; use $MACUP_CONFIG instead.',
    });
  }

  const newPath = env.XDG_CONFIG_HOME
    ? join(env.XDG_CONFIG_HOME, 'macup', 'applist.yaml')
    : join(home, '.config', 'macup', 'applist.yaml');
  const newSource: PathSource = env.XDG_CONFIG_HOME ? 'xdg-macup' : 'home-macup';

  if (exists(newPath)) {
    return finalise(newPath, newSource);
  }

  const legacyPath = join(home, '.config', 'macos-updatetool', 'applist.yaml');
  if (exists(legacyPath)) {
    return finalise(legacyPath, 'legacy-home', {
      legacyLocation: { from: legacyPath, to: newPath },
    });
  }

  return finalise(newPath, newSource);
}

/**
 * Where bundle files live: `$XDG_CONFIG_HOME/macup/bundles`, else
 * `~/.config/macup/bundles` (ADR 0061). A bare bundle name finds its file here.
 */
export function bundlesDir(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string {
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'macup', 'bundles');
}

/**
 * Where fetched remote bundles are cached: `$XDG_CACHE_HOME/macup/bundles`,
 * else `~/.cache/macup/bundles` (ADR 0082). A cache, so deleting it loses
 * nothing that `macup bundle fetch` cannot bring back.
 */
export function bundleCacheDir(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string {
  return join(env.XDG_CACHE_HOME || join(home, '.cache'), 'macup', 'bundles');
}
