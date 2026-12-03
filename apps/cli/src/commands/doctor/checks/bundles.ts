/**
 * Doctor section: Bundles. The bundle drift findings of ADR 0080, one
 * `CheckResult` each, with the level and hint from its table.
 *
 * The inputs are the applist's read (which never writes), the adopted set
 * resolved offline, and `state.yaml`. The only backend calls are the full
 * `list()` probes the data-integrity section already makes, shared through
 * {@link listOnce}, which hide residue whose package is gone. Doctor repairs
 * nothing: each hint names the verb that acts on the finding.
 *
 * Only two findings are errors: a damaged state file, and a dangling
 * reference with no last-known set. A damaged file also stops the findings
 * that read it, as every other reader skips the moved and dangling checks.
 *
 * @module
 */

import { type AdoptedSet, claimsOn, resolveAdopted } from '../../../bundles/adopted';
import { createRemoteSource } from '../../../bundles/remote';
import { classifyReference, lookupName } from '../../../bundles/resolve';
import {
  type PackageRecord,
  type ResidueRecord,
  samePackage,
  statePath,
} from '../../../bundles/state';
import { bundleCacheDir, bundlesDir } from '../../../config/paths';
import { type ApplistRead, ConfigStore } from '../../../config/store';
import type { Plugin } from '../../../plugins/types';
import type { CheckDeps, CheckResult, Section } from '../report';
import { listOnce, missingBinaries } from './probe';

const TITLE = 'Bundles';

const names = (records: readonly PackageRecord[]) =>
  records.length === 0 ? 'none' : records.map((r) => r.name).join(', ');

// A shadow is a fact about the bundle sources, not the state file, so it is
// reported even when the state file is damaged.
async function shadowFindings(found: ApplistRead, deps: CheckDeps): Promise<CheckResult[]> {
  const ctx = {
    definitions: found.bundleDefinitions,
    applistPath: deps.paths.applistPath,
    bundlesDir: bundlesDir(deps.env, deps.home),
    remote: createRemoteSource({
      exec: deps.exec,
      cacheDir: bundleCacheDir(deps.env, deps.home),
      offline: true,
    }),
  };
  const results: CheckResult[] = [];
  for (const ref of found.bundles) {
    if (classifyReference(ref) !== 'name') continue;
    const { shadow } = await lookupName(ref, ctx);
    if (shadow === undefined) continue;
    results.push({
      level: 'warn',
      label: `Shadowed bundle ${ref}`,
      detail: shadow,
      hint: 'rename one definition, or name it by path',
    });
  }
  return results;
}

function danglingFindings(set: AdoptedSet): CheckResult[] {
  return set.bundles.flatMap((b): CheckResult[] => {
    if (b.dangling === undefined) return [];
    return b.lastKnown === undefined
      ? [
          {
            level: 'error',
            label: `Dangling bundle ${b.ref}`,
            detail: `does not resolve, and this machine has no last-known set for it: ${b.dangling}`,
            hint: `restore the definition, or run: macup bundle uninstall ${b.ref}`,
          },
        ]
      : [
          {
            level: 'warn',
            label: `Dangling bundle ${b.ref}`,
            detail: `does not resolve, so its last-known set from ${b.lastKnown.resolvedAt} stands in: ${b.dangling}`,
            hint: 'restore the definition',
          },
        ];
  });
}

function driftFindings(set: AdoptedSet): CheckResult[] {
  return set.bundles.flatMap((b): CheckResult[] => {
    if (b.moved === undefined) return [];
    return [
      {
        level: 'warn',
        label: `Moved bundle ${b.ref}`,
        detail: `adds ${names(b.moved.added)}; no longer lists ${names(b.moved.dropped)}`,
        hint: `run: macup bundle update ${b.ref}`,
      },
      ...b.surplus.map(
        (pkg): CheckResult => ({
          level: 'warn',
          label: 'Surplus package',
          detail: `${pkg.target}:${pkg.name} is no longer in ${b.ref}, macup installed it, and nothing else claims it`,
          hint: `run: macup bundle update ${b.ref} --prune`,
        }),
      ),
    ];
  });
}

// What a reader hides (ADR 0080): residue whose package the backend no longer
// lists, and residue that the applist or an adopted bundle claims again. A
// backend that cannot answer hides nothing, because a guess would hide drift.
async function residueStands(
  record: ResidueRecord,
  set: AdoptedSet,
  deps: CheckDeps,
): Promise<boolean> {
  if (claimsOn(set, record).length > 0) return false;
  const plugin = deps.plugins.find((p) => p.manifest.id === record.target);
  if (plugin === undefined || !listable(plugin, deps)) return true;
  const outcome = await listOnce(plugin, deps);
  if (outcome.kind !== 'ok') return true;
  const subtyped = plugin.manifest.subtypes !== undefined;
  return outcome.statuses.some((s) =>
    samePackage(
      record,
      { target: record.target, ...(subtyped ? { kind: s.ref.kind } : {}), name: s.ref.name },
      set.identity,
    ),
  );
}

function listable(plugin: Plugin, deps: CheckDeps): boolean {
  return (
    plugin.manifest.supportedOS.includes(deps.platform) &&
    missingBinaries(plugin, deps).length === 0
  );
}

async function residueFindings(set: AdoptedSet, deps: CheckDeps): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const record of set.residue) {
    if (!(await residueStands(record, set, deps))) continue;
    results.push({
      level: 'warn',
      label: 'Residue',
      detail: `${record.target}:${record.name} was left by backing out ${record.bundle} (${record.reason})`,
      hint: `run: macup bundle uninstall ${record.bundle} again, or remove it by hand`,
    });
  }
  return results;
}

function stateFindings(set: AdoptedSet): CheckResult[] {
  const dangling = new Set(set.bundles.filter((b) => b.dangling !== undefined).map((b) => b.ref));
  return [
    // A dangling reference already has its own finding.
    ...set.noState
      .filter((ref) => !dangling.has(ref))
      .map(
        (ref): CheckResult => ({
          level: 'warn',
          label: `Bundle ${ref}`,
          detail: 'adopted in the applist, with no state on this machine',
          hint: `run: macup bundle install ${ref}`,
        }),
      ),
    ...set.stateOnly.map(
      (ref): CheckResult => ({
        level: 'warn',
        label: `Bundle ${ref}`,
        detail: 'has a last-known set in state.yaml, and is gone from bundles: in the applist',
        hint: `run: macup bundle uninstall ${ref}`,
      }),
    ),
  ];
}

/** Doctor section: the bundle drift report of ADR 0080. Reads only. */
export async function check(deps: CheckDeps): Promise<Section> {
  const found = await new ConfigStore(deps.paths).read();
  if (found.issues.length > 0) {
    // The Config section carries the issue itself.
    return {
      title: TITLE,
      results: [
        {
          level: 'warn',
          label: 'Bundles',
          detail: 'not checked — applist.yaml failed validation (see Config)',
        },
      ],
    };
  }
  const set = await resolveAdopted({
    refs: found.bundles,
    literal: { list: (key) => found.tracked.filter((t) => t.key === key).map((t) => t.name) },
    definitions: found.bundleDefinitions,
    applistPath: deps.paths.applistPath,
    env: deps.env,
    home: deps.home,
    cwd: process.cwd(),
    exec: deps.exec,
    plugins: deps.plugins,
  });
  const results: CheckResult[] = [];
  if (set.state === 'damaged') {
    results.push({
      level: 'error',
      label: 'state.yaml',
      detail: `does not parse or fails its schema: ${set.stateIssues.join('; ')}`,
      hint: `delete the file: ${statePath(deps.env, deps.home)}`,
    });
  }
  results.push(...(await shadowFindings(found, deps)));
  if (set.state !== 'damaged') {
    results.push(
      ...danglingFindings(set),
      ...driftFindings(set),
      ...(await residueFindings(set, deps)),
      ...stateFindings(set),
    );
  }
  if (results.length === 0) {
    const n = set.bundles.length;
    results.push({
      level: 'ok',
      label: 'Bundles',
      detail:
        n === 0 && set.residue.length === 0
          ? 'no adopted bundles and no bundle state'
          : `${n} adopted bundle${n === 1 ? '' : 's'}, no drift`,
    });
  }
  return { title: TITLE, results };
}
