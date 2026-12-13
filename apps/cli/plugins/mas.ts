/**
 * Shared helpers for the `mas` (Mac App Store) binary. Not a registered
 * plugin itself — consumed by /plugins/appstore.ts (all App Store apps)
 * and /plugins/xcode.ts (Xcode.app specifically).
 *
 * @module
 */

import { ErrMutateFailed, type MutateFailure } from '../src/errors';
import { boundFailureText, boundedFailureMessage, trackByIdCommand } from '../src/plugins/helpers';
import type { ExecResult, MutateOptions, PackageRef, PluginContext } from '../src/plugins/types';

/**
 * The environment every `mas` run takes. It suppresses mas v6's auto-indexing
 * hook: the hook walks `_MASReceipt`-bearing `.app` bundles, kicks off
 * mdimport, and prints a multi-line warning per app to stderr, without
 * fixing the Spotlight gap that makes `mas list` come back empty
 * (`discoverInstalledMasApps` covers that).
 */
export const MAS_ENV: Readonly<Record<string, string>> = { MAS_NO_AUTO_INDEX: '1' };

/** Run `mas` with its auto-indexing hook switched off (see `MAS_ENV`). */
export function runMas(ctx: PluginContext, args: readonly string[]): Promise<ExecResult> {
  return ctx.exec.run('mas', args, { signal: ctx.signal, env: MAS_ENV });
}

/** One App Store app, as `mas list` or the receipt fallback reports it. */
export interface MasEntry {
  id: string;
  name: string;
  version: string;
}

/** The `Info.plist` keys the receipt fallback reads to build a `MasEntry`. */
export interface InfoPlistMinimal {
  CFBundleIdentifier?: string;
  CFBundleName?: string;
  CFBundleShortVersionString?: string;
}

/** One app from `mas outdated`, with the version it would update to. */
export interface MasOutdatedEntry extends MasEntry {
  latest: string;
}

// "497799835 Xcode (15.2)" — name may contain spaces.
const LIST_RE = /^(\d+)\s+(.+?)\s+\(([^()]+)\)\s*$/;

// "497799835 Xcode (15.2 -> 15.4)" — current and latest separated by "->" or "→".
const OUTDATED_RE = /^(\d+)\s+(.+?)\s+\(([^()]+?)\s*(?:->|→)\s*([^()]+?)\)\s*$/;

/** Parse `mas list` output. A line that does not match is skipped. */
export function parseMasList(stdout: string): MasEntry[] {
  const result: MasEntry[] = [];
  for (const line of stdout.split('\n')) {
    const match = LIST_RE.exec(line.trim());
    if (match) {
      result.push({
        id: match[1] as string,
        name: (match[2] as string).trim(),
        version: (match[3] as string).trim(),
      });
    }
  }
  return result;
}

/**
 * Parse `mas search` output: one `<id>  <name>  (<version>)` line per app, the
 * shape `mas list` prints. A line that does not match is skipped.
 */
export const parseMasSearch = parseMasList;

// mas 7 prints one field a line, its label padded with ▁ to the value:
// "App ▁▁▁▁▁▁▁▁ Things 3".
const INFO_APP_RE = /^App[\s\u2581]+(.*\S)\s*$/;

// mas 6 and earlier head the page with "Keynote 14.2 [Free]": the name, its
// version, then the price in brackets.
const INFO_HEAD_RE = /^(.*\S)\s+\S+\s+\[[^\]]*\]\s*$/;

/**
 * The app's name from `mas info <id>` output: mas 7's `App` line, or the head
 * line of an earlier mas. Undefined when the output has neither.
 */
export function parseMasInfoName(stdout: string): string | undefined {
  const lines = stdout.split('\n').map((line) => line.trim());
  for (const line of lines) {
    const app = INFO_APP_RE.exec(line)?.[1];
    if (app !== undefined) return app;
  }
  const head = lines.find((line) => line !== '');
  return head === undefined ? undefined : INFO_HEAD_RE.exec(head)?.[1];
}

/** Parse `mas outdated` output. A line that does not match is skipped. */
export function parseMasOutdated(stdout: string): MasOutdatedEntry[] {
  const result: MasOutdatedEntry[] = [];
  for (const line of stdout.split('\n')) {
    const match = OUTDATED_RE.exec(line.trim());
    if (match) {
      result.push({
        id: match[1] as string,
        name: (match[2] as string).trim(),
        version: (match[3] as string).trim(),
        latest: (match[4] as string).trim(),
      });
    }
  }
  return result;
}

/** Build a `MasEntry` from a bundle's `Info.plist`, or null when a key is missing. */
export function masEntryFromInfoPlist(plist: InfoPlistMinimal): MasEntry | null {
  const id = plist.CFBundleIdentifier;
  const name = plist.CFBundleName;
  const version = plist.CFBundleShortVersionString;
  if (!id || !name || !version) return null;
  return { id, name, version };
}

const APP_BUNDLE_FROM_RECEIPT_RE = /^(.+\.app)\/Contents\/_MASReceipt\/?$/;

/**
 * Filesystem fallback used when `mas list` returns nothing — typically
 * because mas v6 requires Spotlight metadata (`kMDItemAppStoreAdamID`)
 * that isn't populated on every system. We enumerate `_MASReceipt`-bearing
 * `.app` bundles directly and read their `Info.plist`. The resulting
 * MasEntry uses the bundle identifier (e.g. `com.okatbest.boop`) in place
 * of the numeric Adam ID. That id finds or filters out Xcode and is shown
 * in place of an Adam ID, but it is not an App Store id: a fallback row has
 * no id and matches by name (#475). mas
 * upgrade/install take an Adam ID, not a bundle id — so a fallback-discovered
 * app's currency is undeterminable and the appstore plugin reports it as
 * `unknown` (ADR 0036), which keeps it out of the update set entirely rather
 * than shelling `mas upgrade <bundle-id>` into a guaranteed failure.
 */
export async function discoverInstalledMasApps(
  ctx: PluginContext,
  searchDirs: readonly string[],
): Promise<MasEntry[]> {
  const receiptPaths: string[] = [];
  for (const dir of searchDirs) {
    const r = await ctx.exec.run(
      'find',
      [dir, '-maxdepth', '3', '-type', 'd', '-name', '_MASReceipt'],
      { signal: ctx.signal },
    );
    for (const line of r.stdout.split('\n')) {
      const trimmed = line.trim();
      if (trimmed) receiptPaths.push(trimmed);
    }
  }
  const result: MasEntry[] = [];
  for (const receipt of receiptPaths) {
    const match = APP_BUNDLE_FROM_RECEIPT_RE.exec(receipt);
    if (!match) continue;
    const appBundle = match[1] as string;
    const r = await ctx.exec.run(
      'plutil',
      ['-convert', 'json', '-o', '-', `${appBundle}/Contents/Info.plist`],
      { signal: ctx.signal },
    );
    if (r.exitCode !== 0) continue;
    let parsed: InfoPlistMinimal;
    try {
      parsed = JSON.parse(r.stdout) as InfoPlistMinimal;
    } catch {
      continue;
    }
    const entry = masEntryFromInfoPlist(parsed);
    if (entry) result.push(entry);
  }
  return result;
}

// What `mas` is given for a ref: its Adam ID. Install and upgrade fall back to
// the display name; uninstall never does, since a name can match an app other
// than the one macup put on the machine.
function masTarget(ref: PackageRef, action: MasAction): string | undefined {
  return action === 'uninstall' ? ref.id || undefined : (ref.id ?? ref.name);
}

/** The `mas` subcommands {@link runMasAction} runs. */
export type MasAction = 'install' | 'upgrade' | 'uninstall';

/**
 * Run `mas install|upgrade|uninstall` once per ref. Not folded onto `mutateRefs` because
 * that helper cannot pass `MAS_ENV`; the loop is otherwise the same contract:
 * every ref is attempted, and the batch reports its failures together. An
 * uninstall ref with no Adam ID fails without running anything.
 * @throws {@link ErrMutateFailed} once, after every ref has been attempted,
 * when one or more exited non-zero (#160).
 */
export async function runMasAction(
  ctx: PluginContext,
  refs: readonly PackageRef[],
  action: MasAction,
  opts: MutateOptions,
): Promise<void> {
  const failures: MutateFailure[] = [];
  for (const ref of refs) {
    const target = masTarget(ref, action);
    if (target === undefined) {
      failures.push({
        ref,
        message: boundFailureText(`no App Store id for ${ref.name}, so mas cannot remove it`),
      });
      continue;
    }
    if (opts.dryRun) {
      ctx.log.info(`[dry-run] mas ${action} ${target}`);
      continue;
    }
    const r = await ctx.exec.run('mas', [action, target], {
      signal: ctx.signal,
      env: MAS_ENV,
      kind: 'user-action',
    });
    if (r.exitCode !== 0) {
      // mas 7 takes only an id, so a name-only entry fails here: say how to
      // give it one (#730).
      const fix =
        ref.id === undefined ? `. Track it by ID: ${trackByIdCommand('appstore', [ref.name])}` : '';
      failures.push({ ref, message: `${boundedFailureMessage(r)}${fix}` });
    }
  }
  if (failures.length > 0) {
    throw new ErrMutateFailed(failures);
  }
}
