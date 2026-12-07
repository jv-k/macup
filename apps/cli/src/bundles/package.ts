/**
 * The Bundle package: one package a bundle contributes on this machine, with
 * the bundle pin that applies to it and the bundle that first listed it
 * (#431, ADR 0089).
 *
 * A bundle package has four spellings: the bundle file's flat package and pin,
 * the `state.yaml` record, the `PackageRef` a plugin acts on, and the
 * `PackageStatus` a backend lists. This module is the one place that
 * translates between them, so every bundle surface gets the same answers.
 *
 * {@link bundlePackages} builds the rows, from a fresh `FlatBundle` or from a
 * Last-known set standing in for a dangling bundle, through one path, so the
 * two cannot differ. Callers then ask four questions: the listed row for a
 * package ({@link listedRow}), the ref for a record ({@link refFor}), the
 * record for a listed ref ({@link recordFor}) and the applist key for a
 * record ({@link keyFor}). After an uninstall batch, {@link removalVerdict}
 * judges each ref by that listed row, for the bundle back-out and the
 * Dashboard alike (#572).
 *
 * It owns the pin rule, the Package identity rule, the App Store label and
 * id, and every read of a plugin's subtype table, which go through
 * `plugins/subtype-table.ts` (ADR 0049). `samePackage` in `./state` stays the
 * rule for two records.
 *
 * @module
 */

import type { ApplistKey } from '../config/schema';
import { type BatchResult, failureForRef, identityRule } from '../plugins/operations';
import {
  configKeyForSubtype,
  kindForConfigKey,
  manifestForConfigKey,
  packageRefForSubtype,
  subtypeForKind,
} from '../plugins/subtype-table';
import type { PackageRef, PackageStatus, Plugin, PluginManifest } from '../plugins/types';
import type { FlatBundle } from './resolve';
import type { IdentityRule, LastKnownSet, PackageRecord } from './state';

/** One pin as `state.yaml` names it: a package record with its version ceiling. */
export type PinRecord = LastKnownSet['pins'][number];

/** One package a bundle contributes on this machine. */
export interface BundlePackage {
  /** The plugin id of its bundle target. */
  readonly target: string;
  /**
   * The ref the target's plugin acts on: its kind and subtype from the
   * subtype table, and, for an App Store app, its id and its label as the name.
   */
  readonly ref: PackageRef;
  /** The package as `state.yaml` names it (ADR 0080). */
  readonly record: PackageRecord;
  /** The bundle pin that applies to it, by the one pin rule. */
  readonly pin?: string;
  /** The first bundle in traversal order that listed it (ADR 0057). */
  readonly from: string;
}

/**
 * Where the rows come from: a bundle's current definition, flattened, or its
 * Last-known set when the definition is not available. A Last-known set
 * names no bundle per package, so every row goes by `from`.
 */
export type BundlePackageSource =
  | { readonly flat: FlatBundle }
  | {
      readonly lastKnown: {
        readonly packages: readonly PackageRecord[];
        readonly pins: readonly PinRecord[];
      };
      readonly from: string;
    };

function manifestFor(plugins: readonly Plugin[], target: string): PluginManifest | undefined {
  return plugins.find((p) => p.manifest.id === target)?.manifest;
}

/**
 * The Package identity rule of a plugin set: for each target, its plugin's
 * `identityRule`, and the name itself for a target the set does not know
 * (ADR 0074).
 */
export function identityRuleFor(plugins: readonly Plugin[]): IdentityRule {
  return (target, name) => {
    const manifest = manifestFor(plugins, target);
    return manifest === undefined ? name : identityRule(manifest)(name);
  };
}

/** The plugin id an applist key belongs to, or undefined when no plugin in the set declares it. */
export function targetForKey(plugins: readonly Plugin[], key: string): string | undefined {
  return manifestForConfigKey(plugins, key)?.id;
}

// The id field to spread into a record or a ref: an App Store id, or nothing.
function withId(id: string | undefined): { id?: string } {
  return id === undefined ? {} : { id };
}

/**
 * The record for a package an applist key lists, as a bundle file or the
 * applist spells it. A kind is kept only for a key that is a subtype's, as
 * brew's `formula` and `cask` (ADR 0035, ADR 0080). An App Store app keeps its
 * id beside its label (ADR 0090). Undefined for a key no plugin in the set
 * declares.
 */
export function recordForKey(
  plugins: readonly Plugin[],
  key: string,
  name: string,
  id?: string,
): PackageRecord | undefined {
  const manifest = manifestForConfigKey(plugins, key);
  if (manifest === undefined) return undefined;
  const subtype = subtypeForKind(manifest, kindForConfigKey(manifest, key as ApplistKey));
  const kind = subtype === undefined ? {} : { kind: subtype.kind };
  return { target: manifest.id, ...kind, name, ...withId(id) };
}

/**
 * The ref a plugin acts on for a record: its kind and subtype from the
 * target's subtype table. A record whose kind names no subtype keeps that
 * kind. A record with no kind takes its target's first subtype, as
 * {@link keyFor} files it, so a kind-less brew record is a formula (#473,
 * ADR 0089); a target with no subtypes gives its id as the kind. A record's
 * App Store id goes on the ref, so the listed row matches by id (ADR 0090).
 */
export function refFor(plugins: readonly Plugin[], record: PackageRecord): PackageRef {
  const manifest = manifestFor(plugins, record.target);
  if (manifest === undefined) {
    return { kind: record.kind ?? record.target, name: record.name, ...withId(record.id) };
  }
  const kind = record.kind ?? packageRefForSubtype(manifest, record.name, undefined).kind;
  const subtype = subtypeForKind(manifest, kind);
  const ref =
    subtype === undefined
      ? { kind, name: record.name }
      : { kind: subtype.kind, name: record.name, subtype: subtype.id };
  return { ...ref, ...withId(record.id) };
}

/**
 * The subtype a bundle pin record applies to: none for a pin with no kind,
 * which is a flat pin and covers every subtype (ADR 0035), and none for a kind
 * no subtype names. A pin never takes the first subtype as {@link refFor}
 * gives a kind-less record (#473).
 */
export function pinSubtype(plugins: readonly Plugin[], pin: PinRecord): string | undefined {
  return pin.kind === undefined ? undefined : refFor(plugins, pin).subtype;
}

/**
 * The record for a ref a plugin listed or acts on. The kind is kept only when
 * it names one of the plugin's subtypes (ADR 0080). The name is the ref's, so
 * a listed ref gives the name the backend lists, and so is an App Store id
 * (ADR 0090).
 */
export function recordFor(plugin: Plugin, ref: PackageRef): PackageRecord {
  const kind = subtypeForKind(plugin.manifest, ref.kind) === undefined ? {} : { kind: ref.kind };
  return { target: plugin.manifest.id, ...kind, name: ref.name, ...withId(ref.id) };
}

/**
 * The applist key a record belongs under: its subtype's key, or the plugin's
 * first key for a record with no kind. Undefined for a target the set does
 * not know, or a kind no subtype names.
 */
export function keyFor(plugins: readonly Plugin[], record: PackageRecord): string | undefined {
  const manifest = manifestFor(plugins, record.target);
  if (manifest === undefined) return undefined;
  if (record.kind !== undefined) return subtypeForKind(manifest, record.kind)?.configKey;
  return configKeyForSubtype(manifest, undefined);
}

/**
 * The row of a listing that is this package: by the backend id where both
 * have one (an App Store app), otherwise by kind and Package identity, so
 * `user/tap/foo` finds the `foo` that brew lists (ADR 0074).
 */
export function listedRow(
  statuses: readonly PackageStatus[],
  plugin: Plugin,
  ref: PackageRef,
): PackageStatus | undefined {
  const identity = identityRule(plugin.manifest);
  return statuses.find((s) =>
    ref.id !== undefined && s.ref.id !== undefined
      ? s.ref.id === ref.id
      : s.ref.kind === ref.kind && identity(s.ref.name) === identity(ref.name),
  );
}

/** What an uninstall batch did to one ref, with the text that says why it is still there. */
export type RemovalVerdict =
  | { readonly outcome: 'removed' }
  | { readonly outcome: 'failed' | 'refused'; readonly detail: string };

/**
 * Whether an uninstall batch removed `ref`, judged by the listing after it
 * (ADR 0052 rule 2) and matched by package identity ({@link listedRow}). A
 * batch that failed as a whole failed every ref, with the backend's message
 * or the run's reason. A ref still listed as installed was `refused` where
 * the backend said so (ADR 0082), and `failed` otherwise. Any other ref is
 * gone, so it was removed whatever the backend printed for it.
 */
export function removalVerdict(
  plugin: Plugin,
  ref: PackageRef,
  { run, failures }: Pick<BatchResult, 'run' | 'failures'>,
): RemovalVerdict {
  const failure = failureForRef(failures, ref);
  if (run.kind === 'failed') return { outcome: 'failed', detail: failure?.message ?? run.reason };
  if (run.kind === 'ran' && listedRow(run.after, plugin, ref)?.installed === true) {
    return {
      outcome: failure?.refused === true ? 'refused' : 'failed',
      detail: failure?.message ?? 'still installed',
    };
  }
  return { outcome: 'removed' };
}

// The kind of a pin under a subtype map, such as `cask` for a pin under
// `casks`. The table gives a kind for any subtype id, so the answer stands only
// when that kind leads back to the same subtype. Undefined for a subtype the
// target does not declare.
function pinKind(manifest: PluginManifest, pin: FlatBundle['pins'][number]): string | undefined {
  if (pin.subtype === undefined) return undefined;
  const { kind } = packageRefForSubtype(manifest, pin.name, pin.subtype);
  return subtypeForKind(manifest, kind)?.id === pin.subtype ? kind : undefined;
}

/**
 * A flattened bundle as `state.yaml` records it: its packages and its pins,
 * each with the kind its plugin's subtype gives it. What a Last-known set
 * stores (ADR 0080). A pin under a subtype the target does not declare is
 * recorded flat.
 */
export function bundleRecords(
  plugins: readonly Plugin[],
  flat: FlatBundle,
): { packages: PackageRecord[]; pins: PinRecord[] } {
  const packages = flat.packages.flatMap((p) => recordForKey(plugins, p.key, p.name, p.id) ?? []);
  const pins = flat.pins.map((pin): PinRecord => {
    const manifest = manifestFor(plugins, pin.target);
    const kind = manifest === undefined ? undefined : pinKind(manifest, pin);
    return kind === undefined
      ? { target: pin.target, name: pin.name, version: pin.version }
      : { target: pin.target, kind, name: pin.name, version: pin.version };
  });
  return { packages, pins };
}

// A pin as the pin rule reads it: no subtype for a flat pin.
interface PinSlot {
  readonly target: string;
  readonly subtype?: string;
  readonly name: string;
  readonly version: string;
}

// One package before its row: its record and its bundle.
interface Entry {
  readonly record: PackageRecord;
  readonly from: string;
}

// The bundle pin for a package. The applist beats a bundle and a nearer bundle
// beats its parents before this: the tracked view and the resolver see to
// those (ADR 0046). Here a pin matches by Package identity, a flat pin covers
// every subtype, and a pin on the package's own subtype beats a flat one
// (ADR 0035).
function pinOf(
  pins: readonly PinSlot[],
  ref: PackageRef,
  target: string,
  identity: IdentityRule,
): string | undefined {
  const same = identity(target, ref.name);
  const matches = pins.filter(
    (p) =>
      p.target === target &&
      (p.subtype === undefined || p.subtype === ref.subtype) &&
      identity(target, p.name) === same,
  );
  return (matches.find((p) => p.subtype !== undefined) ?? matches[0])?.version;
}

// A source as entries and pin slots. A Last-known pin with no kind is flat,
// as `bundleRecords` writes it, and one whose kind names no subtype covers
// nothing.
function entriesOf(
  plugins: readonly Plugin[],
  source: BundlePackageSource,
): { entries: Entry[]; pins: PinSlot[] } {
  if ('flat' in source) {
    const entries = source.flat.packages.flatMap((p): Entry[] => {
      const record = recordForKey(plugins, p.key, p.name, p.id);
      return record === undefined ? [] : [{ record, from: p.from }];
    });
    return { entries, pins: [...source.flat.pins] };
  }
  const { lastKnown, from } = source;
  const pins = lastKnown.pins.flatMap((pin): PinSlot[] => {
    const slot = { target: pin.target, name: pin.name, version: pin.version };
    if (pin.kind === undefined) return [slot];
    const subtype = pinSubtype(plugins, pin);
    return subtype === undefined ? [] : [{ ...slot, subtype }];
  });
  return { entries: lastKnown.packages.map((record) => ({ record, from })), pins };
}

/**
 * The bundle's packages on this machine, one row each, in the order the
 * source lists them. A package whose target or kind this plugin set does not
 * know has no row.
 */
export function bundlePackages(
  plugins: readonly Plugin[],
  source: BundlePackageSource,
): BundlePackage[] {
  const identity = identityRuleFor(plugins);
  const { entries, pins } = entriesOf(plugins, source);
  return entries.flatMap(({ record, from }): BundlePackage[] => {
    if (keyFor(plugins, record) === undefined) return [];
    const ref = refFor(plugins, record);
    const pin = pinOf(pins, ref, record.target, identity);
    return [{ target: record.target, ref, record, ...(pin === undefined ? {} : { pin }), from }];
  });
}
