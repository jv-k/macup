/**
 * The plugin contract: everything a backend must expose for the host to drive
 * it, and everything the host hands back. This file and
 * `src/config/schema.ts` are the two contracts the rest of the codebase is
 * written against (see `CLAUDE.md`).
 *
 * The vocabulary here is the project's, not a synonym of it — Plugin, Backend,
 * Manifest, Capability, Subtype, Tracked, Installed. `CONTEXT.md` defines each
 * and lists the words deliberately avoided.
 *
 * @module
 */

import type { ApplistKey } from '../config/schema';

/**
 * What a package *is*, in its backend's terms: `formula`, `cask`, `npm`,
 * `appstore`, `system`, and so on. A plain string rather than a union so
 * adding a backend stays a one-file change (`CLAUDE.md`); the values in use
 * are listed under PackageKind in `CONTEXT.md`.
 */
export type PackageKind = string;

/** Identifies one package well enough to act on it. */
export interface PackageRef {
  /** @see {@link PackageKind} */
  kind: PackageKind;
  /** The name the backend answers to, and the name stored in the applist. */
  name: string;
  /**
   * Backend-assigned identifier where the name is not the handle for
   * operations — an App Store numeric id, say. Dropping this is what made
   * `mas upgrade` receive a display name and fail (#73). It holds only an id
   * the backend assigned, never a bundle identifier: a ref with no such id
   * leaves it unset and matches by name (ADR 0090, #475).
   */
  id?: string;
  /** Version ceiling from the applist's `pins`, when this package has one. */
  pinnedMaxVersion?: string;
  /**
   * The plugin subtype this package belongs to (e.g. 'casks' | 'formulas' for
   * brew), when the plugin has subtypes. Lets skip/pin scope to one subtype so
   * a formula and a cask sharing a name are treated independently (ADR 0035).
   */
  subtype?: string;
}

/**
 * A package's currency: whether the backend reports it up to date, behind a
 * newer version, or — for a degraded backend that can't tell (e.g. an App
 * Store app `mas` can't see) — undeterminable. Replaces a bare `outdated`
 * boolean so "couldn't check" is a first-class state, never a false "current"
 * (ADR 0036).
 */
export type UpdateStatus = 'current' | 'outdated' | 'unknown';

/**
 * What a plugin reports about one package. `installed` and the applist's
 * tracked set are orthogonal: a package can be tracked yet absent, or installed
 * yet untracked, and the host needs both to decide what to do.
 */
export interface PackageStatus {
  /** Which package this is about. @see {@link PackageRef} */
  ref: PackageRef;
  /** Installed on this machine, as the backend reports it. Orthogonal to tracked. */
  installed: boolean;
  /** The version on disk, when the backend reports one. */
  installedVersion?: string;
  /** Newest the backend offers; absent when it could not say. */
  latestVersion?: string;
  /** @see {@link UpdateStatus} */
  updateStatus: UpdateStatus;
  /** The ceiling in force, echoed so output can explain a withheld upgrade. */
  pinnedAt?: string;
}

/**
 * The user-facing verbs a plugin declares. The set exists to be rendered:
 * help, completions, and the dashboard's verbs are all projections of it, which
 * is why `list` is required rather than optional — a backend that cannot be
 * listed has nothing to show. Operations with no user-facing verb (`search`,
 * `uninstall`, `healthCheck`, `leaves`) are signalled by method presence
 * instead (ADR 0039).
 */
export interface PluginCapabilities {
  /** Always true: a backend that cannot be listed has nothing to show. */
  readonly list: true;
  /** Can install a package the machine does not have. */
  readonly install: boolean;
  /** Can upgrade an installed package. */
  readonly update: boolean;
  /** Can record a package in the applist. False for update-only backends like `system`. */
  readonly track: boolean;
  /** Can remove a package from the applist. Paired with {@link PluginCapabilities.track}. */
  readonly untrack: boolean;
  /** Can report which packages are behind, so this backend appears in `macup outdated`. */
  readonly outdated: boolean;
  /**
   * Can describe one package with the backend's own info command, so the
   * plugin offers `macup <plugin> info` and the Dashboard's Info sidebar runs
   * it. Absent means false, as a backend with no such command declares it.
   * Paired with {@link Plugin.info}.
   */
  readonly info?: boolean;
}

/**
 * One partition of a plugin's packages, declared once in the manifest: its
 * id (the string `--subtype=<id>` and `PackageRef.subtype` carry), the
 * PackageKind its packages carry, the applist key its tracked names live
 * under, and the CLI shortcut flag it renders as (`--cask` for brew's
 * `casks`), when it has one. Everything downstream — the command factory's
 * subtype flags, the composite's kind lookup, the completions generator, and
 * the docs metadata — reads this table instead of re-deriving brew's
 * `formulas`/`casks` mapping by hand (issue #138).
 */
export interface SubtypeEntry {
  /** The id named by `--subtype=<id>`, a search target's `subtype`, and `PackageRef.subtype`. */
  readonly id: string;
  /** The name the Dashboard's subtype control shows for it, such as `Casks` (layout H). */
  readonly displayName: string;
  /** @see {@link PackageKind} */
  readonly kind: PackageKind;
  /** The applist key track/untrack mutate for this subtype. */
  readonly configKey: ApplistKey;
  /**
   * The CLI shortcut flag (rendered as `--<flag>`), when this subtype has
   * one. brew's `casks` renders `--cask`; a subtype with no shortcut is
   * reached only via the explicit `--subtype=<id>`.
   */
  readonly flag?: string;
}

/**
 * An operation a plugin can declare as needing root in
 * {@link PluginManifest.elevates}: one of the mutating methods the host calls.
 * `uninstall` is the bundle back-out's (ADR 0039), which the App Store needs
 * root for.
 */
export type ElevatableOperation = 'install' | 'update' | 'uninstall';

/**
 * A plugin's self-declaration. Everything the host needs to build the CLI
 * surface without hard-coding per-plugin behaviour: dispatch, help,
 * completions, the dashboard, and the docs reference all read this.
 */
export interface PluginManifest {
  /** Stable identifier, and the word the user types: `macup brew list`. */
  readonly id: string;
  /** Human label for menus and reports. */
  readonly displayName: string;
  /**
   * Partitions of this plugin's packages, brew's `formulas` and `casks` are
   * the only ones today. @see {@link SubtypeEntry}
   */
  readonly subtypes?: readonly SubtypeEntry[];
  /**
   * Optional ecosystem label (e.g. "Node.js" for npm + pnpm), carried into
   * `macup plugins --json` and the docs reference.
   */
  readonly category?: string;
  /** Platforms this plugin runs on. The 1.0 built-ins are darwin-only (ADR 0008). */
  readonly supportedOS: readonly NodeJS.Platform[];
  /** Binaries that must be on PATH; the registry filters on this, and `check()` enforces it. */
  readonly requires: readonly string[];
  /**
   * Applist keys this plugin's tracked packages live under. For a plugin
   * with `subtypes`, this is the table's `configKey`s in order (derive it
   * from `subtypes`, don't hand-duplicate it); a plugin without subtypes
   * declares it directly.
   */
  readonly configKeys: readonly ApplistKey[];
  /** @see {@link PluginCapabilities} */
  readonly capabilities: PluginCapabilities;
  /**
   * The operations that need root, one name per operation (ADR 0040). The
   * host pre-authorizes once before a run that calls one of them, then runs
   * every command the operation issues as `sudo -n <command>`; the plugin
   * itself never calls `sudo`. A command that passes an `env` runs as
   * `sudo -n env KEY=VALUE <command>`, so that env is on the command line and
   * must hold no secret. Each operation is named on its own, so the whole
   * elevated surface is this list (ADR 0075). Absent means none.
   */
  readonly elevates?: readonly ElevatableOperation[];
  /**
   * How long the dashboard's check of this backend may take, in
   * milliseconds, when it needs longer than the dashboard's default. brew
   * declares 90 000, since `brew outdated` asks the network for every formula
   * and cask. Absent means the default (ADR 0084).
   */
  readonly checkTimeoutMs?: number;
  /**
   * Set on the Composite's declaration alone (`commands/composite.ts`), never
   * on a plugin. Its install and update run every plugin's packages and confirm
   * the whole run first, so the surface gives them no package names and gives
   * install `--yes` (#732). Absent on every plugin.
   */
  readonly composite?: true;
  /** Optional: plugin-specific version comparator. Default uses semver. */
  compareVersions?(a: string, b: string): -1 | 0 | 1;
  /**
   * Optional: the package a name denotes, for comparing a tracked spelling
   * with the name the backend lists. brew lists a tapped formula as `foo`
   * while the applist may track `user/tap/foo` (#170). Default: the name
   * itself. The host compares with it and never rewrites the user's spelling.
   */
  packageIdentity?(name: string): string;
}

/**
 * A finished subprocess. `exitCode` is not on its own a verdict: some backends
 * exit 0 having done nothing, which is why the system plugin also reads the
 * output (#120).
 */
export interface ExecResult {
  /** Everything the child wrote to stdout, whole, even when it was also streamed. */
  readonly stdout: string;
  /** Everything the child wrote to stderr, whole. */
  readonly stderr: string;
  /** The child's exit status. Zero does not by itself mean it did anything (#120). */
  readonly exitCode: number;
}

/**
 * Classifies an exec call by the user's perspective, which is what lets the UI
 * route output without knowing which plugin produced it:
 *
 * - `user-action` — output the user asked for (`brew install` chatter, sudo
 *   prompts). Shown in the gutter by default, traced under `--debug`.
 * - `query` — internal data fetch (`brew outdated --json`, `mas list`).
 *   Silent unless `--debug`.
 * - `check` — health probes (onPath, version checks). Silent unless `--debug`.
 *
 * Plugins tag user-actions explicitly; everything else defaults to `query`, so
 * a new code path is quiet until it opts in.
 */
export type ExecRunKind = 'user-action' | 'query' | 'check';

/** Per-call options for {@link ExecRunner}. */
export interface ExecRunOptions {
  /** Written to the child's stdin. */
  readonly input?: string;
  /** Working directory for the child. Defaults to macup's own. */
  readonly cwd?: string;
  /** Cancels the child; the CLI wires this to SIGINT so Ctrl-C reaches subprocesses. */
  readonly signal?: AbortSignal;
  /**
   * Extends the child's environment rather than replacing it: these keys are
   * added to, or override, the parent's, as execa's default `extendEnv` does,
   * and under elevation `env` adds them to root's environment the same way.
   */
  readonly env?: Readonly<Record<string, string>>;
  /** How this call's output should be treated. @see {@link ExecRunKind} */
  readonly kind?: ExecRunKind;
  /**
   * Starts the child in a session of its own, with no controlling terminal,
   * so nothing it runs can write a prompt on the screen or read the
   * keyboard: a sudo inside it fails at once rather than asking. The
   * dashboard sets it on every command but sudo's own (ADR 0101).
   */
  readonly noTerminal?: boolean;
  /**
   * Live-streaming hooks. When set, the runner forwards each stdout/stderr
   * chunk as it arrives, in addition to populating the buffered
   * {@link ExecResult}. Long `brew upgrade` runs would otherwise go silent for
   * minutes. Buffering is unchanged when unset.
   */
  readonly onStdout?: (chunk: string) => void;
  /** @see {@link ExecRunOptions.onStdout} */
  readonly onStderr?: (chunk: string) => void;
}

/**
 * The single seam every shell-out passes through (ADR 0010). Dry-run, tracing,
 * file logging, and redaction attach here as decorators, which is why nothing
 * in feature code may import `execa` directly (`CLAUDE.md`), and why the
 * hermetic tests can substitute a fixture runner for the whole subprocess
 * layer.
 *
 * Narrowed to these two methods by ADR 0048: a JSON-parsing `runJson` used to
 * live here too, deferred by ADR 0032 until this surface was next touched. The
 * free function `runJson` in `exec/json.ts` replaces it, so a runner
 * implementation or decorator only ever has `run` and `onPath` to satisfy.
 */
export interface ExecRunner {
  /** Run a command to completion. A non-zero exit is a returned result, not a throw. */
  run(cmd: string, args: readonly string[], opts?: ExecRunOptions): Promise<ExecResult>;
  /** Whether `cmd` resolves on PATH. Synchronous, and called often enough that it is never traced. */
  onPath(cmd: string): boolean;
}

/**
 * Where a plugin writes prose. Routed by the host rather than going straight to
 * the console, so a warning goes through the same print seams as every other
 * line (ADR 0043), and the dashboard can take it while it is open.
 */
export interface Logger {
  /** Neutral progress or result prose. */
  info(msg: string): void;
  /** Something the user should know that did not fail the run. */
  warn(msg: string): void;
  /** A failure, routed to stderr so piped stdout stays clean. */
  error(msg: string): void;
  /** Detail only `--debug` surfaces. */
  debug(msg: string): void;
}

/**
 * What the host lends a plugin for the duration of one call. Deliberately
 * small: a plugin gets a way to run commands, a way to talk, and a way to be
 * cancelled, and reaches for nothing else.
 */
export interface PluginContext {
  /** The only sanctioned way to start a subprocess. @see {@link ExecRunner} */
  readonly exec: ExecRunner;
  /** Where prose goes, so the host controls placement. @see {@link Logger} */
  readonly log: Logger;
  /** Trips on Ctrl-C; pass it to every exec call so cancellation reaches the child. */
  readonly signal: AbortSignal;
}

/** Scoping for {@link Plugin.list}. */
export interface ListOptions {
  /** Restrict to packages the backend reports as behind. */
  readonly onlyOutdated?: boolean;
  /** Restrict to one subtype (e.g. 'casks'). */
  readonly subtype?: string;
}

/** Scoping for the mutating verbs. */
export interface MutateOptions {
  /** Print what would run and execute nothing. First-class, no exceptions (`docs/CODING_STANDARDS.md`). */
  readonly dryRun?: boolean;
}

/** Scoping for `uninstall`, the bundle back-out's removal (ADR 0039). */
export interface UninstallOptions extends MutateOptions {
  /**
   * Remove a cask's support files too (`brew uninstall --cask --zap`), the
   * opt-in escape hatch ADR 0039's amendment allows. Only brew reads it, and
   * only for a cask: a formula and every other backend ignore it.
   */
  readonly zap?: boolean;
}

/** Scoping for {@link Plugin.search}. */
export interface SearchOptions {
  /** Scope the search to one subtype (e.g. 'formulas' | 'casks' for brew). */
  readonly subtype?: string;
}

/** Scoping for {@link Plugin.leaves}. */
export interface LeavesOptions {
  /** Restrict to one subtype (e.g. 'formulas'). */
  readonly subtype?: string;
}

/** One hit from a plugin's package search (the dashboard's search and track overlay). */
export interface SearchResult {
  /** The name to pass back to `track` or `install`. */
  readonly name: string;
  /** Short blurb when the backend provides one (npm does; brew search doesn't). */
  readonly description?: string;
}

/**
 * What a backend's own info command printed about one package, for
 * `macup <plugin> info` and the Dashboard's Info sidebar.
 */
export interface PackageInfo {
  /** The command that ran, as a person would type it: `brew info --cask iterm2`. */
  readonly command: string;
  /** What it printed on stdout, one entry a line, with the trailing blank lines dropped. */
  readonly lines: readonly string[];
}

/**
 * A backend's info command for one package, worked out and not yet run
 * (`Plugin.infoCommand`). The host runs it, so the Dashboard's Info sidebar
 * can show the command line while it runs.
 */
export interface InfoCommand {
  /** The program to run: `brew`. */
  readonly cmd: string;
  /** Its arguments: `['info', '--cask', 'iterm2']`. */
  readonly args: readonly string[];
  /** Extra environment the backend runs under, as `mas` takes its own. */
  readonly env?: Readonly<Record<string, string>>;
}

/**
 * Where to read what changed in one outdated package, for
 * `macup outdated --changes` (#12). macup shows this and fetches nothing
 * further: release notes stay on the page they link to. A backend with no page
 * to link answers a title instead (ADR 0083).
 */
export interface PackageChanges {
  /** A page to read: the releases page for a GitHub source, else the homepage or repository. */
  readonly url?: string;
  /** The backend's own one-line description of the update, shown when there is no `url`: the `softwareupdate` title. */
  readonly title?: string;
}

/** One package a backend can name by id: its name and the id it installs by (#730). */
export interface IdentifiedPackage {
  /** The name the backend shows, as `mas list` prints it. */
  readonly name: string;
  /** The id the backend installs by: an App Store app's numeric id. */
  readonly id: string;
}

/**
 * What {@link Plugin.identify} found for one input: the one package it names,
 * or the candidates when several or none match, each with its id. `reason`
 * says which: several packages have the name, none has it, or no package
 * has the id typed.
 */
export type Identified =
  | ({ readonly input: string } & IdentifiedPackage)
  | {
      readonly input: string;
      readonly reason: 'several' | 'no-name' | 'no-id';
      readonly candidates: readonly IdentifiedPackage[];
    };

/**
 * One backend, behind the host's single contract. Adding a backend is a new
 * file under `plugins/` plus one line in the registry, and nothing else
 * (`CLAUDE.md`).
 *
 * `check()` is the availability gate and must throw `ErrPluginUnavailable`
 * rather than a bare `Error` (ADR 0011), because the host's `all` fan-out
 * (`commands/composite.ts`) catches exactly that class to isolate an
 * unavailable backend and carry on (ADR 0033, ADR 0053).
 * Unavailable is a fact about the machine, not a user choice — `skip.all`
 * (ADR 0037) is the separate mechanism for the latter.
 */
export interface Plugin {
  /** What this plugin declares about itself. @see {@link PluginManifest} */
  readonly manifest: PluginManifest;
  /** @throws ErrPluginUnavailable when a required binary does not resolve on PATH here. */
  check(ctx: PluginContext): Promise<void>;
  /** Everything this backend knows about, installed or not, scoped by `opts`. */
  list(ctx: PluginContext, opts: ListOptions): Promise<PackageStatus[]>;
  /** Install the named packages. Present only when the manifest advertises it. */
  install?(ctx: PluginContext, refs: readonly PackageRef[], opts: MutateOptions): Promise<void>;
  /** Upgrade the named packages. Present only when the manifest advertises it. */
  update?(ctx: PluginContext, refs: readonly PackageRef[], opts: MutateOptions): Promise<void>;
  /**
   * Optional: remove the named packages, for the bundle back-out and the
   * dashboard's Uninstall and Reinstall (ADR 0039 and its #534 amendment).
   * There is no `macup <plugin> uninstall`, so presence of
   * this method is the capability signal and `PluginCapabilities` has no flag
   * for it. Passes no flag that widens what the backend removes (no
   * `--force`), and respects a backend's refusal: the plugin marks that
   * ref's failure `refused` (ADR 0082). Under `opts.dryRun` it prints the
   * command and removes nothing.
   * @throws ErrMutateFailed naming every ref that failed, after every ref was attempted.
   */
  uninstall?(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: UninstallOptions,
  ): Promise<void>;
  /**
   * Optional: put one package back to `version`, an earlier version the run
   * record holds, for `macup undo --run` (ADR 0078). Declared only by a
   * backend that can install a named earlier version reliably: npm, pnpm and
   * pip. A package whose plugin lacks it is reported not reverted. Under
   * `opts.dryRun` it prints the command and runs nothing, like `update`.
   * Presence of this method is the capability signal, the rule ADR 0039 sets
   * for `search`.
   * @throws ErrMutateFailed when the backend's command fails.
   */
  rollback?(
    ctx: PluginContext,
    ref: PackageRef,
    version: string,
    opts: MutateOptions,
  ): Promise<void>;
  /**
   * Optional: the kind an explicit name stands for, when the plugin lists
   * kinds its manifest's subtype table cannot name. `install` with explicit
   * names has no listing to take a ref's kind from, so the host asks here
   * first and falls back to the subtype table on `undefined`. xcode answers
   * `xcode-clt` for `Command Line Tools` (#213). Presence of this method is
   * the capability signal, the rule ADR 0039 sets for `search`.
   */
  kindForName?(name: string): PackageKind | undefined;
  /**
   * Optional: work out the backend's own info command for one package
   * (`brew info`, `npm view`, `pip show`), without running it. The host runs
   * it (`runInfoCommand` in `plugins/operations.ts`), so the Dashboard shows
   * the command before its output (ADR 0094). Any lookup the command needs,
   * as go lists its install directory, runs here, once. A query: it runs in a
   * dry run too, and changes nothing. Present exactly when the manifest
   * declares the `info` capability, as `install` is.
   * @throws ErrInfoFailed when the plugin cannot name the package to its
   * backend, as go cannot for an import path with no binary.
   */
  infoCommand?(ctx: PluginContext, ref: PackageRef): Promise<InfoCommand>;
  /**
   * Optional: search the backend's registry for packages matching `query`.
   * Powers the dashboard's search and track overlay so a user who can't recall an
   * exact name can pick from results. Presence of this method is the
   * capability signal — there is no separate capabilities flag.
   */
  search?(ctx: PluginContext, query: string, opts?: SearchOptions): Promise<SearchResult[]>;
  /**
   * Optional: where to read what changed for each of `refs`, the outdated
   * packages `macup outdated --changes` is about to show. Answers one entry
   * per ref in the same order, `undefined` where the backend knows nothing.
   * The host calls it only under that flag, so `outdated` without it runs no
   * extra subprocess, and a throw costs this plugin's rows their links, never
   * the command (#12). Presence of this method is the capability signal, the
   * rule ADR 0039 sets for `search`.
   */
  changes?(
    ctx: PluginContext,
    refs: readonly PackageRef[],
  ): Promise<ReadonlyArray<PackageChanges | undefined>>;
  /**
   * Optional: the app bundle each of `refs` puts on the machine, as an
   * absolute path (`/Applications/iTerm.app`), or `undefined` for a package
   * that installs no app. Answers one entry per ref, in order. The host asks
   * before an update and holds back a package whose app is open, matching
   * the path against the running apps (ADR 0077). A throw holds back nothing
   * for this plugin. Presence of this method is the capability signal, the
   * rule ADR 0039 sets for `search`.
   */
  appBundles?(
    ctx: PluginContext,
    refs: readonly PackageRef[],
  ): Promise<ReadonlyArray<string | undefined>>;
  /**
   * Optional: the installed packages a person chose, leaving out the ones the
   * backend pulled in as dependencies of something else (`brew leaves`). Bare
   * `macup init` files these instead of the whole closure when a plugin has
   * them (ADR 0051). A subtype the backend has no leaf notion for (brew's
   * casks) answers with everything installed under it. Presence of this method is
   * the capability signal, the rule ADR 0039 sets for `search` and `uninstall`.
   */
  leaves?(ctx: PluginContext, opts?: LeavesOptions): Promise<PackageRef[]>;
  /**
   * Optional: the backend's id for each name or id a person typed to `track`,
   * for a backend whose packages install by an id their name does not give,
   * as mas 7 installs only by App Store id (#730). Answers one entry per
   * input, in order: the name and id it found, or the candidates when it
   * found no single match. A query: it runs in a dry run too, and changes
   * nothing. The host writes the ids to the applist beside the names.
   * Presence of this method is the capability signal, the rule ADR 0039 sets
   * for `search`.
   */
  identify?(ctx: PluginContext, inputs: readonly string[]): Promise<Identified[]>;
  /**
   * Optional: run a post-mutation health check for this backend (e.g. `brew
   * doctor`). Called by the host after install and update when present, with
   * the same `opts` the mutation ran under: a dry run prints the command and
   * runs nothing, the rule every mutating verb keeps (#152). Presence of this
   * method is the capability signal — there is no separate capabilities flag,
   * the same rule ADR 0039 applies to `search` and `uninstall`.
   */
  healthCheck?(ctx: PluginContext, opts: MutateOptions): Promise<void>;
}
