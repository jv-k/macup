/**
 * The operations behind deferring an update while its app is open (#254,
 * ADR 0077): which of an update's packages have an app running now, and the
 * quit loop `--no-defer` runs once a person says yes.
 *
 * The host decides, before the batch, so no plugin's `update()` changes. A
 * plugin names the bundle each ref installs through its optional
 * `appBundles()`, and one `lsappinfo list` call for the whole run says which
 * bundles are running, matched on the bundle path. Like every operation here
 * these return data: they never print a line for a person, never prompt, and
 * never set the exit code. The command layer does that.
 *
 * @module
 */

import { errorMessage } from './probe';
import type { PackageRef, Plugin, PluginContext } from './types';

/** One package an update would replace while its app is running. */
export interface OpenApp {
  readonly pluginId: string;
  readonly ref: PackageRef;
  /** The running bundle, as `lsappinfo` and the plugin both name it. */
  readonly bundlePath: string;
}

/** One plugin and the refs it is about to update. */
export interface AppTarget {
  readonly plugin: Plugin;
  readonly refs: readonly PackageRef[];
}

const BUNDLE_PATH_RE = /^\s*bundle path="(.+)"\s*$/;

// The bundle paths `lsappinfo list` prints, one `bundle path="…"` line per
// running app. Undefined when the call fails, so the caller can tell "nothing
// is running" from "cannot tell", and holds back nothing for the second.
async function runningBundlePaths(ctx: PluginContext): Promise<ReadonlySet<string> | undefined> {
  let stdout: string;
  try {
    const result = await ctx.exec.run('lsappinfo', ['list'], { signal: ctx.signal, kind: 'query' });
    if (result.exitCode !== 0) {
      ctx.log.debug(`lsappinfo list exited ${result.exitCode}: ${result.stderr.trim()}`);
      return undefined;
    }
    stdout = result.stdout;
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    ctx.log.debug(`lsappinfo list failed: ${errorMessage(err)}`);
    return undefined;
  }
  const paths = new Set<string>();
  for (const line of stdout.split('\n')) {
    const match = BUNDLE_PATH_RE.exec(line);
    if (match) paths.add(match[1] as string);
  }
  return paths;
}

/**
 * The packages among `targets` whose app is running now. A plugin with no
 * `appBundles()`, or one whose lookup throws, contributes nothing, and so
 * does a ref it names no bundle for. `lsappinfo list` runs once for every
 * target together, and not at all when no target named a bundle. When it
 * fails, nothing is open as far as the run can tell, so the update goes on.
 * @throws whatever a call threw once `ctx.signal` has aborted.
 */
export async function findOpenApps(
  targets: readonly AppTarget[],
  ctx: PluginContext,
): Promise<OpenApp[]> {
  const candidates: OpenApp[] = [];
  for (const { plugin, refs } of targets) {
    if (!plugin.appBundles || refs.length === 0) continue;
    const pluginId = plugin.manifest.id;
    let bundles: ReadonlyArray<string | undefined>;
    try {
      bundles = await plugin.appBundles(ctx, refs);
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      ctx.log.debug(`[${pluginId}] app bundles unknown: ${errorMessage(err)}`);
      continue;
    }
    for (const [i, ref] of refs.entries()) {
      const bundlePath = bundles[i];
      if (bundlePath) candidates.push({ pluginId, ref, bundlePath });
    }
  }
  if (candidates.length === 0) return [];
  const running = await runningBundlePaths(ctx);
  return running ? candidates.filter((c) => running.has(c.bundlePath)) : [];
}

/** The name a person knows an app by: its bundle's file name without `.app`. */
export function appName(app: OpenApp): string {
  const file = app.bundlePath.split('/').pop() ?? app.bundlePath;
  return file.replace(/\.app$/, '');
}

/** The `osascript` arguments that ask one app to quit, the way its own Quit item does. */
export function quitArgs(app: OpenApp): readonly string[] {
  return ['-e', `quit app "${appName(app).replace(/["\\]/g, '\\$&')}"`];
}

/** How {@link quitApps} waits. The defaults suit a person; a test shortens them. */
export interface QuitOptions {
  /** How long to wait for every app to go, in milliseconds. 10 seconds by default. */
  readonly timeoutMs?: number;
  /** How often to ask `lsappinfo` again, in milliseconds. Half a second by default. */
  readonly pollMs?: number;
  /** Waits between asks. A real timer by default. */
  readonly sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Ask each app to quit through `osascript`, then ask `lsappinfo` until none
 * of them runs or the timeout passes. The listing is the verdict, not the
 * quit's exit code, because an app can refuse or ask its user to save first.
 * Returns the apps still running at the end, which the caller updates anyway
 * and names in a warning. An app that a failed `lsappinfo` cannot account for
 * is returned as still running. Never relaunches anything.
 * @throws whatever a call threw once `ctx.signal` has aborted.
 */
export async function quitApps(
  ctx: PluginContext,
  apps: readonly OpenApp[],
  opts: QuitOptions = {},
): Promise<OpenApp[]> {
  const { timeoutMs = 10_000, pollMs = 500, sleep = wait } = opts;
  for (const app of apps) {
    await ctx.exec.run('osascript', quitArgs(app), { signal: ctx.signal, kind: 'user-action' });
  }
  let open = [...apps];
  for (let waited = 0; ; waited += pollMs) {
    const running = await runningBundlePaths(ctx);
    if (!running) return open;
    open = open.filter((a) => running.has(a.bundlePath));
    if (open.length === 0 || waited >= timeoutMs) return open;
    await sleep(pollMs);
  }
}
