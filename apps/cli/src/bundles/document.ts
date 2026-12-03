/**
 * A bundle as a standalone file: the document `bundle show --resolved`,
 * `bundle export` and `bundle create` print or write (ADR 0046, ADR 0061,
 * ADR 0082 decision 10).
 *
 * Each builder returns a plain object in the key order a person would write,
 * and {@link documentText} turns it into YAML that parses as a bundle file.
 * Empty blocks are left out, and `name:` never appears, because the file name
 * is the identity (ADR 0041).
 *
 * @module
 */

import YAML from 'yaml';
import type { FlatBundle } from './resolve';
import {
  BUNDLE_FORMAT_VERSION,
  BUNDLE_TARGET_KEYS,
  type BundleBody,
  LABELED_TARGETS,
} from './schema';

/** One package a document lists, under its target key. */
export interface DocumentPackage {
  /** The target key as the applist spells it: `brew.formulas`, `npm`, `appstore`. */
  readonly key: string;
  /** The package name, or the label of an `appstore` id. */
  readonly name: string;
  /** The `appstore` id. A labelled target needs one. */
  readonly id?: string;
}

/** One pin a document carries. */
export interface DocumentPin {
  /** The plugin id the pin sits under. */
  readonly target: string;
  /** The subtype map it sits in, such as `casks`, when it is nested. */
  readonly subtype?: string;
  /** The package name. */
  readonly name: string;
  /** The version ceiling. */
  readonly version: string;
}

/** What {@link bundleDocument} builds a file from. */
export interface DocumentInput {
  readonly description?: string;
  readonly extends?: readonly string[];
  readonly packages: readonly DocumentPackage[];
  readonly pins: readonly DocumentPin[];
}

/** Whether a target key's packages are an `id` to `name` map, as `appstore`'s are. */
export const isLabeled = (head: string): boolean =>
  (LABELED_TARGETS as readonly string[]).includes(head);

/**
 * A bundle file's document: the description, `version`, `extends`, each
 * target key in the order the plugins declare them, then the pins.
 */
export function bundleDocument(input: DocumentInput): Record<string, unknown> {
  const doc: Record<string, unknown> = {};
  if (input.description !== undefined) doc.description = input.description;
  doc.version = BUNDLE_FORMAT_VERSION;
  if (input.extends !== undefined && input.extends.length > 0) doc.extends = [...input.extends];
  for (const key of BUNDLE_TARGET_KEYS) {
    const listed = input.packages.filter((p) => p.key === key);
    if (listed.length === 0) continue;
    const [head = key, leaf] = key.split('.');
    const value = isLabeled(head)
      ? Object.fromEntries(listed.map((p) => [p.id ?? p.name, p.name]))
      : listed.map((p) => p.name);
    if (leaf === undefined) doc[head] = value;
    else doc[head] = { ...(doc[head] as object | undefined), [leaf]: value };
  }
  const pins: Record<string, Record<string, unknown>> = {};
  for (const pin of input.pins) {
    const entry = pins[pin.target] ?? {};
    pins[pin.target] = entry;
    if (pin.subtype === undefined) entry[pin.name] = pin.version;
    else
      entry[pin.subtype] = {
        ...(entry[pin.subtype] as object | undefined),
        [pin.name]: pin.version,
      };
  }
  if (Object.keys(pins).length > 0) doc.pins = pins;
  return doc;
}

/** A flattened bundle as a standalone file, with no `extends` and no annotations (ADR 0046). */
export function flatDocument(flat: FlatBundle): Record<string, unknown> {
  return bundleDocument({ packages: flat.packages, pins: flat.pins });
}

const ENVELOPE = new Set(['name', 'description', 'version', 'extends', 'pins']);

// A target's block with its empty lists dropped, or undefined when nothing is left.
function compactBlock(head: string, value: unknown): unknown {
  if (Array.isArray(value)) return value.length > 0 ? value : undefined;
  if (value === null || typeof value !== 'object') return undefined;
  const entries = Object.entries(value);
  const kept = isLabeled(head)
    ? entries
    : entries.filter(([, names]) => Array.isArray(names) && names.length > 0);
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/**
 * A parsed body, such as an inline definition, as a standalone file: its
 * envelope and its blocks as written, less the empty blocks the schema's
 * defaults added (ADR 0082 decision 10).
 */
export function bodyDocument(body: BundleBody): Record<string, unknown> {
  const doc: Record<string, unknown> = {};
  if (body.description !== undefined) doc.description = body.description;
  doc.version = body.version;
  if (body.extends.length > 0) doc.extends = [...body.extends];
  for (const [head, value] of Object.entries(body)) {
    if (ENVELOPE.has(head)) continue;
    const block = compactBlock(head, value);
    if (block !== undefined) doc[head] = block;
  }
  if (Object.keys(body.pins).length > 0) doc.pins = body.pins;
  return doc;
}

/** A document as the YAML text of a bundle file. */
export function documentText(doc: Record<string, unknown>): string {
  return YAML.stringify(doc);
}
