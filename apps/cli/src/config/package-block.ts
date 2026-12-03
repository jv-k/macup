/**
 * The per-plugin entries that `applist.yaml` and a bundle file share: the
 * package block and the pin entry (ADR 0041).
 *
 * A leaf. It takes its key list from the caller and imports nothing from
 * `src/plugins/`, because `plugins/types.ts` imports `ApplistKey` from
 * `config/schema.ts`, and a builder that reached for the registry would close
 * that cycle. The applist passes its literal key set, and the bundle passes
 * the set it derives from the plugin manifests.
 *
 * @module
 */

import { z } from 'zod';

const stringList = () => z.array(z.string()).default([]);
const labeledMap = () => z.record(z.string(), z.string()).default({});

type StringListSchema = ReturnType<typeof stringList>;
type LabeledMapSchema = ReturnType<typeof labeledMap>;
type Head<K extends string> = K extends `${infer H}.${string}` ? H : K;
type Leaf<K extends string, H extends string> = K extends `${H}.${infer L}` ? L : never;

/**
 * The zod shape {@link packageBlockShape} builds for the key list `K` and the
 * labelled set `L`, typed so a literal key list keeps static access such as
 * `applist.brew.formulas`.
 */
export type PackageBlockShape<K extends string, L extends string> = {
  [H in Head<K>]: H extends L
    ? LabeledMapSchema
    : H extends K
      ? StringListSchema
      : z.ZodDefault<z.ZodObject<{ [S in Leaf<K, H>]: StringListSchema }>>;
};

/**
 * Build the package block from a key list. A plain key (`npm`) is a list of
 * names. A dotted key (`brew.formulas`) nests one level, so brew's subtypes
 * need no hint. A key in `labeled` takes an `id` to `name` map, for a target
 * whose packages are opaque ids (`appstore` in a bundle). Every entry
 * defaults to empty, so a file that names a few targets still parses.
 */
export function packageBlockShape<K extends string, L extends string = never>(
  keys: readonly K[],
  labeled: readonly L[] = [],
): PackageBlockShape<K, L> {
  const leavesByHead = new Map<string, string[]>();
  const heads: string[] = [];
  for (const key of keys) {
    const dot = key.indexOf('.');
    const head = dot === -1 ? key : key.slice(0, dot);
    if (!leavesByHead.has(head)) {
      leavesByHead.set(head, []);
      heads.push(head);
    }
    if (dot !== -1) leavesByHead.get(head)?.push(key.slice(dot + 1));
  }
  const shape: Record<string, z.ZodType> = {};
  for (const head of heads) {
    const leaves = leavesByHead.get(head) ?? [];
    if (leaves.length === 0) {
      shape[head] = (labeled as readonly string[]).includes(head) ? labeledMap() : stringList();
    } else {
      const inner = Object.fromEntries(leaves.map((leaf) => [leaf, stringList()]));
      shape[head] = z
        .object(inner)
        .default(() => Object.fromEntries(leaves.map((leaf) => [leaf, [] as string[]])));
    }
  }
  // The mapped type above is what this loop builds; TypeScript cannot follow
  // a shape assembled key by key at run time.
  return shape as PackageBlockShape<K, L>;
}

/**
 * One plugin's pins: each key holds a version ceiling for a name, or a
 * subtype's map of name to ceiling (ADR 0035). The two forms can sit side by
 * side in one entry, which is what an `extends` merge produces (ADR 0046).
 */
export const PinEntry = z.record(
  z.string(),
  z.union([z.string(), z.record(z.string(), z.string())]),
);

/**
 * Where two package blocks disagree on key membership, one line per key that
 * one side has and the other lacks. Empty when they agree. The conformance
 * test reads it, so a plugin author who adds a track-capable plugin is told
 * the key to add (ADR 0041).
 */
export function packageBlockDrift(
  bundleKeys: readonly string[],
  applistKeys: readonly string[],
): string[] {
  const bundle = new Set(bundleKeys);
  const applist = new Set(applistKeys);
  return [
    ...[...bundle]
      .filter((key) => !applist.has(key))
      .map(
        (key) =>
          `${key}: a bundle target with no applist key; add it to ApplistKeySchema in src/config/schema.ts`,
      ),
    ...[...applist]
      .filter((key) => !bundle.has(key))
      .map(
        (key) => `${key}: an applist key that no track-capable plugin declares in its configKeys`,
      ),
  ];
}
