/**
 * Bare `macup init` (#14): scan the machine and scaffold an applist from what
 * is already installed, so a new user does not type their existing setup back
 * in by hand. `macup init <shell>` keeps its own meaning (#24) — see init.ts,
 * which owns the dispatch between the two.
 *
 * Detection is a read-only pass over the registry, and lives below the
 * commands in `src/plugins/detect.ts`, so `bundle create --all` shares it
 * without importing from here. The comparison with the tracked set is
 * `driftOf` in `src/plugins/drift.ts`, which `macup diff` reads too (#433).
 * This module previews what the pass found and writes what the drift says.
 *
 * Writing merges, so it can only grow the applist (ADR 0047). `--prune` (#127)
 * is the opt-in other half: untrack what the scan did not find, under the keys
 * it covered and no others.
 *
 * @module
 */

import type { ApplistKey } from '../config/schema';
import { type DetectionPlan, countDetected } from '../plugins/detect';
import { type KeyDrift, driftOf } from '../plugins/drift';
import type { TrackedStore, UnresolvedBundle } from '../plugins/operations';

/**
 * What the scan found, as the block shown before writing anything and under
 * `--dry-run`. Plain text rather than the column helpers: this is a preview of
 * a file, and lining it up like a table would suggest it is one.
 */
export function formatDetectionPlan(plan: DetectionPlan): string {
  const lines: string[] = [];
  const total = countDetected(plan);

  if (total === 0) {
    lines.push('Found no packages to track.');
  } else {
    lines.push(`Found ${total} installed package${total === 1 ? '' : 's'} to track:`);
    for (const g of plan.groups) {
      lines.push(`  ${g.key}: ${g.names.length}`);
    }
  }

  for (const s of plan.unavailable) {
    lines.push(`  skipped ${s.pluginId}: ${s.reason}`);
  }
  return lines.join('\n');
}

// Kept as the stdout summary; `failed` backends are reported separately on
// stderr by runInitScaffold.
const summarise = formatDetectionPlan;

/** The slice of ConfigStore scaffolding needs, so tests need no real file. */
export interface ScaffoldStore {
  list(key: ApplistKey): readonly string[];
  add(
    key: ApplistKey,
    names: readonly string[],
    ids?: ReadonlyMap<string, string>,
  ): { added: string[]; skipped: string[] };
  remove(key: ApplistKey, names: readonly string[]): { removed: string[]; missing: string[] };
  save(operation: string): Promise<{ changed: boolean; backupPath?: string }>;
}

/** @see {@link runInitScaffold} */
export interface ScaffoldInput {
  readonly plan: DetectionPlan;
  /** The literal applist, which every add and untrack writes through. */
  readonly store: ScaffoldStore;
  /**
   * The tracked set the scan is compared against: the bundle view, so a name
   * an adopted bundle claims is tracked (#433). The store when absent.
   */
  readonly tracked?: TrackedStore;
  readonly applistPath: string;
  /** How many packages the applist already tracks; 0 means nothing to lose. */
  readonly trackedAlready: number;
  readonly confirm: () => Promise<boolean>;
  readonly print: (line: string) => void;
  /** Diagnostics and refusals: errors to stderr, normal output to stdout. */
  readonly printErr: (line: string) => void;
  readonly dryRun: boolean;
  /** A person can answer a prompt (`canPrompt`), so asking is not a guess. */
  readonly interactive: boolean;
  readonly force: boolean;
  /** `--prune`: also untrack what the scan did not find, under the keys it covered (#127). */
  readonly prune: boolean;
  /** The prune's own confirmation, asked after the stale entries have been printed. */
  readonly confirmPrune: () => Promise<boolean>;
}

/**
 * What `--prune` would untrack: the keys with prunable names. Only a key the
 * scan covered can have any (#127).
 */
function staleOf(drift: readonly KeyDrift[]): KeyDrift[] {
  return drift.filter((d) => d.prunable.length > 0);
}

/** The stale entries by key, as both the live prompt and the dry run list them. */
function staleLines(stale: readonly KeyDrift[]): string[] {
  return stale.map((d) => `  ${d.key}: ${d.prunable.join(', ')}`);
}

function countStale(stale: readonly KeyDrift[]): number {
  return stale.reduce((n, d) => n + d.prunable.length, 0);
}

/**
 * Why init adds nothing this run: an adopted bundle that does not resolve has
 * no packages in the tracked set, so any name found here may be one of its own,
 * and adding it would copy a bundle's package into the applist (#433).
 */
function withheldLine(unresolved: readonly UnresolvedBundle[]): string {
  const refs = unresolved.map((b) => `"${b.ref}"`).join(', ');
  const which =
    unresolved.length === 1 ? `bundle ${refs} does not resolve` : `bundles ${refs} do not resolve`;
  return `Added nothing to the applist: ${which}, so macup cannot tell its packages from untracked ones. Fix it, then run \`macup init\` again.`;
}

/** The answer to one guarded write, with the pipe case kept apart from a plain "no". */
type Consent = 'yes' | 'no' | 'refused';

/**
 * Whether a guarded write may go ahead. `--force` is yes in advance. Under a
 * pipe there is nobody to ask, so the answer is a refusal rather than a guess
 * (docs/CODING_STANDARDS.md): failing loudly beats hanging on a prompt nobody
 * can answer, and beats silently rewriting a config inside someone's cron job.
 * On a TTY it is whatever the prompt says.
 */
async function consent(
  input: ScaffoldInput,
  ask: () => Promise<boolean>,
  refusal: string,
): Promise<Consent> {
  if (input.force) return 'yes';
  if (!input.interactive) {
    input.printErr(refusal);
    return 'refused';
  }
  return (await ask()) ? 'yes' : 'no';
}

/**
 * Write the detected packages into the applist. Returns the process exit code.
 *
 * Merges rather than replaces. An existing applist holds pins, skip lists, and
 * comments — the parts a user typed by hand — and none of that is recoverable
 * from a scan, so overwriting it would destroy the only information the machine
 * cannot regenerate. `add` skips names already present, so re-running is a
 * no-op, and the backup-before-mutate contract covers the rest.
 */
export async function runInitScaffold(input: ScaffoldInput): Promise<number> {
  const { plan, print, printErr } = input;
  print(summarise(plan));
  // A backend that is present but whose listing broke is a real fault, not the
  // ordinary absence an unavailable one is, so it goes to stderr where a script
  // will see it.
  for (const s of plan.failed) printErr(`failed ${s.pluginId}: ${s.reason}`);

  // What would actually change, computed before touching anything. An
  // unresolved bundle withholds every add, but not the prune, which only ever
  // touches names the applist claims, and the run exits 1 whatever else it
  // does (#433). The dry run compares against the store, which names none.
  const { perKey: drift, unresolved } = driftOf(plan, input.tracked ?? input.store);
  const withheld = unresolved.length > 0;
  const exitCode = withheld ? 1 : 0;
  if (withheld) printErr(withheldLine(unresolved));

  // Without --prune an empty scan has nothing to do. With it, an empty listing
  // over a covered key is still an answer: everything tracked there is stale.
  // No covered key at all is the one case a prune cannot act on, and the user
  // who asked for one is told so rather than left to infer it.
  const pruning = input.prune && plan.scanned.length > 0;
  if (countDetected(plan) === 0 && !pruning) {
    print('Nothing to write.');
    if (input.prune) print('Nothing to prune: no plugin could be scanned, so no key was covered.');
    return exitCode;
  }

  if (input.dryRun) {
    if (countDetected(plan) > 0) print(`[dry-run] would write these to ${input.applistPath}`);
    // The store here is a read that never writes (ADR 0058), so a dry run
    // names the same entries the live prompt would, by key.
    if (pruning) {
      const stale = staleOf(drift);
      if (stale.length === 0) {
        print(
          `[dry-run] nothing to untrack: everything tracked under ${plan.scanned.join(', ')} was found`,
        );
      } else {
        print(
          `[dry-run] would untrack ${countStale(stale)} tracked package(s) not found on this machine:`,
        );
        for (const line of staleLines(stale)) print(line);
      }
    }
    return 0;
  }

  // The prompts and the non-TTY refusal exist to guard a modification, so with
  // nothing to add or untrack there is nothing to guard — failing there would
  // contradict "running it again adds only what is new" (ADR 0047).
  const pending = withheld ? [] : drift.filter((d) => d.additions.length > 0);
  const stale = pruning ? staleOf(drift) : [];

  if (pending.length === 0 && stale.length === 0) {
    if (withheld) return exitCode;
    print(
      pruning
        ? 'The applist already matches what was found — nothing to add or untrack.'
        : 'The applist already tracked everything found — nothing to add.',
    );
    return 0;
  }

  let addedTotal = 0;
  if (pending.length > 0) {
    let answer: Consent = 'yes';
    // Only guard an applist that has something in it: a first run has nothing
    // to lose, and prompting anyway would tax the path everyone takes once.
    if (input.trackedAlready > 0 && !input.force) {
      print(`${input.applistPath} already tracks ${input.trackedAlready} package(s).`);
      answer = await consent(
        input,
        input.confirm,
        'Refusing to modify it without confirmation. Re-run with --force to proceed.',
      );
    }
    if (answer === 'refused') return 1;
    if (answer === 'yes') {
      for (const { key, additions } of pending) {
        // An App Store app is written with the id the scan found (#730).
        const ids = Object.entries(plan.groups.find((g) => g.key === key)?.ids ?? {});
        addedTotal += input.store.add(key, additions, new Map(ids)).added.length;
      }
    }
  }

  let removedTotal = 0;
  if (stale.length > 0) {
    // Always shown and always guarded, whatever the applist held before: a
    // tracked-but-not-installed entry may be intent rather than drift
    // (CONTEXT.md, Tracked vs Installed), and this is the moment to notice.
    print(`${countStale(stale)} tracked package(s) were not found on this machine:`);
    for (const line of staleLines(stale)) print(line);
    const answer = await consent(
      input,
      input.confirmPrune,
      'Refusing to untrack them without confirmation. Re-run with --force to proceed.',
    );
    if (answer === 'refused') return 1;
    if (answer === 'yes') {
      for (const { key, prunable } of stale) {
        removedTotal += input.store.remove(key, prunable).removed.length;
      }
    }
  }

  if (addedTotal === 0 && removedTotal === 0) {
    print('Cancelled — the applist was not modified.');
    return exitCode;
  }

  const result = await input.store.save('init');
  if (!result.changed) {
    print('The applist is unchanged.');
    return exitCode;
  }

  if (addedTotal > 0) print(`Tracked ${addedTotal} package(s) in ${input.applistPath}`);
  if (removedTotal > 0) print(`Untracked ${removedTotal} package(s) from ${input.applistPath}`);
  if (result.backupPath) print(`Backup: ${result.backupPath}`);
  return exitCode;
}
