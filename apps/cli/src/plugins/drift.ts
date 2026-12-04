/**
 * Drift (CONTEXT.md): the one comparison between a scan and the tracked set,
 * which `macup diff` reports and bare `macup init` reads to decide what to add
 * and, under `--prune`, what to untrack (#256, #433).
 *
 * It takes the scan and a tracked store, and the store says who claims each
 * name: the literal store claims everything it lists for the applist, and the
 * bundle view names the adopted bundles as well. The callers keep the reads
 * and the warnings. This module is pure and in-process, and imports nothing
 * from `src/bundles/` or `src/commands/`.
 *
 * @module
 */

import type { ApplistKey } from '../config/schema';
import type { DetectionPlan } from './detect';
import { APPLIST_CLAIM, type TrackedStore, type UnresolvedBundle, ownName } from './operations';

/** A tracked name the scan did not find installed, with who claims it. */
export interface MissingName {
  readonly name: string;
  /** `applist` first, then adopted bundle references, as the store names them. */
  readonly claims: readonly string[];
}

/** One applist key's drift between the tracked set and the machine. */
export interface KeyDrift {
  readonly key: ApplistKey;
  /**
   * Names the scan filed under the key whose package nothing tracks. Empty
   * for a key the scan did not cover, so a report shows nothing for a backend
   * that could not answer (#127).
   */
  readonly untracked: string[];
  /**
   * Tracked names whose package the scan did not find installed. Always empty
   * for a key the scan did not cover, so an unavailable or failed backend can
   * never make its tracked names look missing (#127).
   */
  readonly missing: MissingName[];
  /** What init adds: every filed name nothing tracks, covered key or not. */
  readonly additions: string[];
  /** What `--prune` may untrack: the missing names the applist claims. */
  readonly prunable: string[];
}

/** The whole comparison: one entry per key, and the bundles that could not take part. */
export interface Drift {
  /** Each key the scan covered, then each further key it filed names under. */
  readonly perKey: KeyDrift[];
  /** Adopted bundles that contribute nothing, so their packages are in neither side. */
  readonly unresolved: readonly UnresolvedBundle[];
}

// How names under one key compare: by the package they denote (#170), so the
// applist keeps the user's spelling and a re-listed bare name is no news.
function identityOf(plan: DetectionPlan, key: ApplistKey): (name: string) => string {
  return plan.listings?.[key]?.identity ?? ownName;
}

// The names whose package is not among `others`. Both directions of the
// comparison ask this: found but not tracked, and tracked but not found.
function absentFrom(
  names: readonly string[],
  others: readonly string[],
  identity: (name: string) => string,
): string[] {
  const present = new Set(others.map(identity));
  return names.filter((n) => !present.has(identity(n)));
}

/**
 * The drift between a scan and a tracked store. For each key the scan filed
 * names under or covered: the filed names nothing tracks, and the tracked
 * names not installed, each with its claims.
 *
 * "Installed" is the key's full listing where the scan recorded one, so a
 * tracked dependency is not missing for not being a leaf (#178). Names compare
 * by identity, so a tracked `user/tap/foo` matches a listed `foo` (#170). Keys
 * the scan did not cover report nothing missing, which is the whole guard
 * against a mass untrack when a backend cannot answer (#127). A store that
 * names no claims is the applist's alone.
 */
export function driftOf(plan: DetectionPlan, tracked: TrackedStore): Drift {
  const filed = new Map<ApplistKey, readonly string[]>();
  for (const g of plan.groups) filed.set(g.key, g.names);
  const keys = new Set<ApplistKey>([...plan.scanned, ...filed.keys()]);
  const claimsOf = (key: ApplistKey, name: string): readonly string[] =>
    tracked.claims ? tracked.claims(key, name) : [APPLIST_CLAIM];

  return {
    perKey: [...keys].map((key): KeyDrift => {
      const identity = identityOf(plan, key);
      const names = tracked.list(key);
      const found = filed.get(key) ?? [];
      const covered = plan.scanned.includes(key);
      const installed = plan.listings?.[key]?.installed ?? found;
      const additions = absentFrom(found, names, identity);
      const missing = covered
        ? absentFrom(names, installed, identity).map((name) => ({
            name,
            claims: claimsOf(key, name),
          }))
        : [];
      return {
        key,
        untracked: covered ? additions : [],
        missing,
        additions,
        prunable: missing.filter((m) => m.claims.includes(APPLIST_CLAIM)).map((m) => m.name),
      };
    }),
    unresolved: tracked.unresolved?.() ?? [],
  };
}

/** What resolves a set of tracked names that are not installed, by who claims them. */
export interface Remedies {
  /**
   * The names the applist claims. Each is resolved per package through its
   * backend's own verbs: install it, or untrack it.
   */
  readonly packages: string[];
  /**
   * The bundles that claim at least one of the names, each once, in the order
   * the names first claim them. `macup bundle update <ref>` places what the
   * bundle lacks with provenance (ADR 0063), where a direct install writes
   * none (ADR 0039), and nothing drops one package from a bundle (ADR 0085).
   */
  readonly bundles: string[];
}

/**
 * The remedies for missing names, one per claim: the applist claim asks for
 * the package verbs, and a bundle claim for that bundle's update. A name both
 * claim gets both (ADR 0085).
 */
export function remediesOf(missing: readonly MissingName[]): Remedies {
  const packages: string[] = [];
  const bundles = new Set<string>();
  for (const { name, claims } of missing) {
    for (const claim of claims) {
      if (claim === APPLIST_CLAIM) packages.push(name);
      else bundles.add(claim);
    }
  }
  return { packages, bundles: [...bundles] };
}
