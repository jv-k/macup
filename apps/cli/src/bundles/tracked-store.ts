/**
 * The tracked set as every read and plan path sees it: the applist's literal
 * lists plus the packages of each adopted bundle (#81).
 *
 * {@link trackedView} wraps the literal store, so a verb that writes the
 * applist and reads it again sees its own write. `list(key)` gives the literal
 * names, then the bundle names for that key, deduped by package identity
 * (ADR 0074). `selectionFor` lays the bundle pins under the applist's: the
 * applist wins, then the first adopted bundle that pins the package.
 * A bundle pin on an App Store label is keyed by the id the bundle lists
 * under it (#485). Skips come from the applist alone. `marker` names a moved
 * bundle's added packages and its surplus, so `list` can mark the rows
 * instead of printing a stderr line (ADR 0063).
 * `id` gives the App Store id the applist's entry carries (#730), else the
 * one an adopted bundle lists a label under, so the host matches the app
 * `mas list` names by id (ADR 0090, #429).
 * `claims` names who holds a name, the applist first and then each adopted
 * bundle in `claimsOn` order, and `unresolved` names each dangling bundle with
 * no last-known set, so the Drift module can tell the two apart (#433).
 *
 * The verbs that edit the applist itself (`track`, `untrack`, `pin`,
 * `unpin`, `skip`, `unskip`) keep the literal store, so a bundle's package is
 * never mistaken for a literal entry. Bare `init` writes through the literal
 * store and compares against the view, so it adds no name a bundle claims
 * and prunes only names the applist claims (#433).
 *
 * {@link createTrackedOpener} is the host's one way in. It resolves the
 * adopted set once per run, offline, and prints its warnings once: the
 * damaged state file for every verb, and the moved, shadowed, pin-collision
 * and dangling lines only for the verbs that act (ADR 0062, ADR 0063).
 * {@link createRoundOpener} is the Dashboard's: it opens the set again for
 * each round, and only the first open prints (ADR 0093).
 *
 * @module
 */

import { APPLIST_CLAIM, type PolicyStore } from '../plugins/operations';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { SelectionPolicy, SelectionScope } from '../plugins/selection';
import type { Plugin } from '../plugins/types';
import {
  type AdoptedBundle,
  type AdoptedMachine,
  type AdoptedSet,
  type AdoptedSource,
  openAdoptedSet,
  recordNames,
} from './adopted';
import { identityRuleFor, keyFor, pinSubtype, recordFor, targetForKey } from './package';
import { type PackageRecord, samePackage } from './state';

/** The applist reads the view needs: the literal store, plus the adopted set's source. */
export interface AdoptingStore extends PolicyStore, AdoptedSource {}

/**
 * The literal store with the adopted bundles laid over it. Reads go through to
 * `literal` on every call.
 */
export function trackedView(
  literal: PolicyStore,
  adopted: AdoptedSet,
  plugins: readonly Plugin[] = BUILTIN_PLUGINS,
): PolicyStore {
  const identity = identityRuleFor(plugins);
  // Each adopted bundle's package names under one key, in `bundles:` order.
  const bundleNames = (key: string) =>
    adopted.bundles.map((b) => ({
      ref: b.ref,
      names: b.packages.filter((pkg) => keyFor(plugins, pkg) === key).map((p) => p.name),
    }));
  return {
    list(key) {
      const target = targetForKey(plugins, key);
      const listed = [...literal.list(key)];
      if (target === undefined) return listed;
      const seen = new Set(listed.map((n) => identity(target, n)));
      for (const { names } of bundleNames(key)) {
        for (const name of names) {
          const id = identity(target, name);
          if (seen.has(id)) continue;
          seen.add(id);
          listed.push(name);
        }
      }
      return listed;
    },
    selectionFor(pluginId) {
      return withBundlePins(literal.selectionFor(pluginId), pluginId, adopted, plugins);
    },
    marker(pluginId, ref) {
      const plugin = plugins.find((p) => p.manifest.id === pluginId);
      if (plugin === undefined) return undefined;
      const listed = recordFor(plugin, ref);
      const is = (r: PackageRecord) => samePackage(r, listed, identity);
      // Surplus first: a package another bundle added is claimed, so never surplus.
      if (adopted.bundles.some((b) => b.surplus.some(is))) return 'removed';
      if (adopted.bundles.some((b) => b.moved?.added.some(is))) return 'added';
      return undefined;
    },
    claims(key, name) {
      // claimsOn's order, but the applist claim reads the literal store live,
      // as list() does, where claimsOn reads the resolve-time snapshot.
      const target = targetForKey(plugins, key);
      const same = (n: string) =>
        target === undefined ? n === name : identity(target, n) === identity(target, name);
      const claims = literal.list(key).some(same) ? [APPLIST_CLAIM] : [];
      if (target === undefined) return claims;
      for (const { ref, names } of bundleNames(key)) if (names.some(same)) claims.push(ref);
      return claims;
    },
    id(key, name) {
      // The applist's own id first (#730), then the first adopted bundle that
      // lists the name under this key with an id, so `list` and `update`
      // match the app `mas list` names by it (#429).
      const own = literal.id?.(key, name);
      if (own !== undefined) return own;
      for (const b of adopted.bundles) {
        const pkg = b.packages.find(
          (p) => p.id !== undefined && p.name === name && keyFor(plugins, p) === key,
        );
        if (pkg !== undefined) return pkg.id;
      }
      return undefined;
    },
    unresolved() {
      return adopted.bundles.flatMap((b) =>
        b.dangling !== undefined && b.lastKnown === undefined
          ? [{ ref: b.ref, reason: b.dangling }]
          : [],
      );
    },
  };
}

function copyScope(scope: SelectionScope): { pinned: Map<string, string>; skipped: Set<string> } {
  return { pinned: new Map(scope.pinned), skipped: new Set(scope.skipped) };
}

function withBundlePins(
  base: SelectionPolicy,
  pluginId: string,
  adopted: AdoptedSet,
  plugins: readonly Plugin[],
): SelectionPolicy {
  const identity = identityRuleFor(plugins);
  const flat = copyScope(base);
  const layers = new Map([...(base.bySubtype ?? [])].map(([id, l]) => [id, copyScope(l)]));
  const ids = (names: Iterable<string>) => new Set([...names].map((n) => identity(pluginId, n)));
  // The applist's own pins, by identity, so a bundle never overrides one on
  // its key whatever the spelling, and a flat applist pin also beats a layered one.
  const applistFlat = ids(base.pinned.keys());
  const taken = new Set<string>();
  for (const bundle of adopted.bundles) {
    for (const pin of bundle.pins) {
      if (pin.target !== pluginId) continue;
      const subtype = pinSubtype(plugins, pin);
      // A pin on a label the bundle lists an App Store id under is keyed by
      // that id, so it holds the app `mas list` prints under another name (#485).
      const pinKey =
        bundle.packages.find(
          (p) => p.id !== undefined && p.target === pluginId && p.name === pin.name,
        )?.id ?? pin.name;
      // Only an applist pin on the key itself cancels the bundle pin. One on
      // the label it was re-keyed from stays keyed as written, so it holds only
      // a listed app of that name and must not cancel the id pin (#525).
      const pinIdentity = identity(pluginId, pinKey);
      const slot = `${subtype ?? ''}\0${pinIdentity}`;
      const applistLayer = subtype === undefined ? undefined : base.bySubtype?.get(subtype);
      const applistLayerIds =
        applistLayer === undefined ? new Set<string>() : ids(applistLayer.pinned.keys());
      const inApplist = applistFlat.has(pinIdentity) || applistLayerIds.has(pinIdentity);
      if (inApplist || taken.has(slot)) continue;
      taken.add(slot);
      if (subtype === undefined) {
        flat.pinned.set(pinKey, pin.version);
      } else {
        const layer = layers.get(subtype) ?? { pinned: new Map(), skipped: new Set() };
        layer.pinned.set(pinKey, pin.version);
        layers.set(subtype, layer);
      }
    }
  }
  return layers.size > 0 ? { ...flat, bySubtype: layers } : flat;
}

/**
 * The line every verb that reads the adopted set prints when `state.yaml` is
 * damaged (ADR 0080). Undefined when it is not.
 */
export function damagedStateWarning(set: Pick<AdoptedSet, 'state'>): string | undefined {
  const { read } = set.state;
  if (read.status !== 'damaged') return undefined;
  return `state.yaml is damaged, so this run skips the moved and dangling bundle checks (${read.issues.join('; ')}). Run \`macup doctor\`.`;
}

/**
 * The line a Dangling bundle gets: its last-known set stands in, or there is
 * none and it tracks nothing. Undefined when the bundle resolves.
 */
export function danglingWarning(
  bundle: Pick<AdoptedBundle, 'ref' | 'dangling' | 'lastKnown'>,
): string | undefined {
  const { ref, dangling, lastKnown } = bundle;
  if (dangling === undefined) return undefined;
  return lastKnown === undefined
    ? `bundle "${ref}" does not resolve, and this machine has no last-known set for it, so none of its packages are tracked (${dangling}). Restore the definition, or run \`macup bundle uninstall ${ref}\`.`
    : `bundle "${ref}" does not resolve, so its last-known set from ${lastKnown.resolvedAt} stands in (${dangling}). Restore the definition.`;
}

/**
 * The lines `update`, `install` and the dashboard print at resolve: each
 * shadow and pin collision once, then each dangling and moved bundle. A
 * damaged state file skips the dangling and moved lines (ADR 0080).
 */
export function resolveWarnings(set: AdoptedSet): string[] {
  const lines = new Set<string>();
  for (const bundle of set.bundles) for (const w of bundle.warnings) lines.add(w);
  if (set.state.read.status === 'damaged') return [...lines];
  for (const bundle of set.bundles) {
    const { ref, moved } = bundle;
    const dangling = danglingWarning(bundle);
    if (dangling !== undefined) {
      lines.add(dangling);
    } else if (moved !== undefined) {
      lines.add(
        `bundle "${ref}" has moved since it was last installed: adds ${recordNames(moved.added)}; surplus ${recordNames(bundle.surplus)}. Run \`macup bundle update ${ref}\`.`,
      );
    }
  }
  return [...lines];
}

/**
 * Whether the run must exit non-zero: the state file is damaged and an
 * adopted bundle is dangling, so its packages may have stopped being
 * maintained with no last-known set to say which (ADR 0080).
 */
export function failsRun(set: AdoptedSet): boolean {
  return set.state.read.status === 'damaged' && set.bundles.some((b) => b.dangling !== undefined);
}

/** Which kind of verb opens the view: a read prints only the damaged-state line. */
export type TrackedUse = 'read' | 'act';

/** Opens the tracked view over a literal store, for one kind of verb. */
export type TrackedOpener = (literal: AdoptingStore, use: TrackedUse) => Promise<PolicyStore>;

/** What {@link createTrackedOpener} reads, and where it reports. */
export interface TrackedOpenerDeps extends Omit<AdoptedMachine, 'applistPath'> {
  /** The applist this run reads, to name in messages. Read when the set opens. */
  readonly applistPath: () => string;
  /** Print one warning line to stderr. */
  readonly warn: (line: string) => void;
  /** Make the run exit non-zero. */
  readonly fail: () => void;
}

// The adopted set over a literal store, opened offline on the opener's machine.
function openOn(literal: AdoptingStore, deps: TrackedOpenerDeps): Promise<AdoptedSet> {
  return openAdoptedSet(literal, {
    applistPath: deps.applistPath(),
    env: deps.env,
    home: deps.home,
    cwd: deps.cwd,
    exec: deps.exec,
    ...(deps.plugins === undefined ? {} : { plugins: deps.plugins }),
  });
}

// The damaged-state line, and the exit code it sets, for every verb.
function warnState(set: AdoptedSet, deps: TrackedOpenerDeps): void {
  const line = damagedStateWarning(set);
  if (line !== undefined) deps.warn(line);
  if (failsRun(set)) deps.fail();
}

// The resolve lines, for a verb that acts.
function warnResolve(set: AdoptedSet, deps: TrackedOpenerDeps): void {
  for (const line of resolveWarnings(set)) deps.warn(line);
}

/**
 * The run's tracked-view opener. The first call resolves the adopted set,
 * and every later call reuses it, so each warning prints once per run. An
 * applist that adopts nothing gets its literal store back, and no state file
 * is read.
 */
export function createTrackedOpener(deps: TrackedOpenerDeps): TrackedOpener {
  let adopted: Promise<AdoptedSet | undefined> | undefined;
  let saidState = false;
  let saidResolve = false;
  return async (literal, use) => {
    adopted ??=
      literal.adoptedBundles().length === 0 ? Promise.resolve(undefined) : openOn(literal, deps);
    const set = await adopted;
    if (set === undefined) return literal;
    if (!saidState) {
      saidState = true;
      warnState(set, deps);
    }
    if (use === 'act' && !saidResolve) {
      saidResolve = true;
      warnResolve(set, deps);
    }
    return trackedView(literal, set, deps.plugins);
  };
}

/** One Dashboard round: the adopted set it reads, and the tracked view over it (ADR 0093). */
export interface TrackedRound {
  /** The set the round's tabs, tracked rows and bundle plans read. */
  readonly set: AdoptedSet;
  /** The literal store with the set laid over it, or the literal store when the applist adopts nothing. */
  readonly view: PolicyStore;
}

/** Opens one Dashboard round over a literal store. */
export type RoundOpener = (literal: AdoptingStore) => Promise<TrackedRound>;

/**
 * The Dashboard's opener: every call opens the adopted set again, so a round
 * reads what the verb before it wrote (ADR 0093). The first call warns as a
 * verb that acts does, before the screen is taken. A later call prints
 * nothing and leaves the exit code alone, because the screen is up. The set
 * opens even when the applist adopts nothing, so a bundle plan reads
 * `state.yaml` from it, but then nothing warns and the view is the literal
 * store.
 */
export function createRoundOpener(deps: TrackedOpenerDeps): RoundOpener {
  let first = true;
  return async (literal) => {
    const set = await openOn(literal, deps);
    const adopts = set.bundles.length > 0;
    if (first && adopts) {
      warnState(set, deps);
      warnResolve(set, deps);
    }
    first = false;
    return { set, view: adopts ? trackedView(literal, set, deps.plugins) : literal };
  };
}
