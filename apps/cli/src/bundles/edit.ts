/**
 * The operation behind `bundle add` and `bundle remove`: one package in or
 * out of one bundle file, edited through the YAML syntax tree so comments and
 * unchanged lines survive (ADR 0041, ADR 0062).
 *
 * The name resolves through the bare-name rungs of the ladder, and only a hit
 * in the bundles directory is edited. An inline definition is refused with a
 * pointer at the applist that holds it. A cached remote is refused, because
 * `bundle fetch` writes the cache again and the edit would be lost. A path,
 * URL or GitHub spec is refused, since add and remove take a name.
 *
 * Membership is by the plugin's package identity (ADR 0074), so adding
 * `user/tap/foo` beside `foo` is a duplicate, and an App Store app is matched
 * by its id. The edited text must still parse as a bundle file before it is
 * written, atomically. A dry run returns the text and writes nothing.
 *
 * The operation returns data. It prints nothing, reads no TTY, and sets no
 * exit code (ADR 0054).
 *
 * @module
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Document, YAMLMap, YAMLSeq, isScalar, parseDocument } from 'yaml';
import { atomicWriteFile } from '../config/store';
import { ErrInvalidConfig, ErrUsage } from '../errors';
import type { Plugin } from '../plugins/types';
import { isLabeled } from './document';
import { type NameContext, classifyReference, lookupName, parseBundleText } from './resolve';

/** Which way a {@link editBundle} call moves the package. */
export type BundleEditAction = 'add' | 'remove';

/** One package to add to or remove from a bundle file. */
export interface BundleEdit {
  /** The bundle name, as typed. */
  readonly name: string;
  /** The bundle target's plugin. */
  readonly plugin: Plugin;
  /** The target key the package sits under: `brew.casks`, `npm`, `appstore`. */
  readonly key: string;
  /** The package name, or an App Store app's id. */
  readonly pkg: string;
  /** An App Store app's label, which `add` writes beside its id. Asked only when the add would write. */
  readonly label?: () => Promise<string>;
}

/** What {@link editBundle} did, or under a dry run would do. */
export interface BundleEditResult {
  /** The bundle file. */
  readonly path: string;
  /** False when the package was already there (`add`) or was not there (`remove`): nothing is written. */
  readonly changed: boolean;
  /** The file's text after the edit. */
  readonly text: string;
}

// The bundle file a name lands on, or the refusal for any other rung.
async function bundleFile(name: string, ctx: NameContext): Promise<string> {
  const kind = classifyReference(name);
  if (kind !== 'name') {
    throw new ErrUsage(
      `bundle add and remove take a bundle name, and "${name}" reads as a ${kind === 'spec' ? 'GitHub spec' : kind}`,
    );
  }
  const { sources } = await lookupName(name, ctx);
  const [winner] = sources;
  if (winner === undefined) {
    throw new ErrUsage(
      `no bundle named "${name}" in ${ctx.bundlesDir}. Write one with \`macup bundle create ${name}\`.`,
    );
  }
  switch (winner.kind) {
    case 'inline':
      throw new ErrUsage(
        `"${name}" is defined inline under bundle-definitions: in ${winner.applistPath}, so edit it there. bundle add and remove edit only a file in ${ctx.bundlesDir}.`,
      );
    case 'cache':
      throw new ErrUsage(
        `"${name}" is a cached copy of ${winner.origin}, and \`macup bundle fetch\` writes the cache again, which would undo the edit. Edit the bundle at its source.`,
      );
    case 'built-in':
      throw new ErrUsage(
        `"${name}" is a starter bundle built into macup, so it cannot be edited. Copy it into a file of its name, which shadows it: \`macup bundle export ${name} > ${join(ctx.bundlesDir, `${name}.yaml`)}\`.`,
      );
    default:
      return winner.path;
  }
}

// The node at a dotted key, made when absent: a map at each step, and a map
// or a sequence at the leaf.
function ensureNode(doc: Document, key: string, leaf: 'map' | 'seq'): YAMLMap | YAMLSeq {
  if (!(doc.contents instanceof YAMLMap)) doc.contents = new YAMLMap();
  let parent = doc.contents as YAMLMap;
  const path = key.split('.');
  for (const segment of path.slice(0, -1)) {
    let child = parent.get(segment);
    if (!(child instanceof YAMLMap)) {
      child = new YAMLMap();
      parent.set(segment, child);
    }
    parent = child as YAMLMap;
  }
  const last = path[path.length - 1] as string;
  const node = parent.get(last);
  if (leaf === 'map' ? node instanceof YAMLMap : node instanceof YAMLSeq) {
    return node as YAMLMap | YAMLSeq;
  }
  const made = leaf === 'map' ? new YAMLMap() : new YAMLSeq();
  parent.set(last, made);
  return made;
}

function nodeAt(doc: Document, key: string): unknown {
  return doc.getIn(key.split('.'), true);
}

const scalarText = (node: unknown): string =>
  String(isScalar(node) ? node.value : (node as unknown));

// Make the edit on the document in memory. True when the document changed.
async function stageEdit(
  doc: Document,
  action: BundleEditAction,
  edit: BundleEdit,
): Promise<boolean> {
  const { key, pkg, plugin } = edit;
  const head = key.split('.')[0] as string;
  if (isLabeled(head)) {
    // An unquoted id parses as a number key, so ids compare as text.
    const map = nodeAt(doc, key);
    const pairs = map instanceof YAMLMap ? map.items : [];
    const has = pairs.some((pair) => scalarText(pair.key) === pkg);
    if (action === 'add') {
      if (has) return false;
      const label = edit.label === undefined ? pkg : await edit.label();
      (ensureNode(doc, key, 'map') as YAMLMap).set(pkg, label);
      return true;
    }
    if (!has || !(map instanceof YAMLMap)) return false;
    map.items = pairs.filter((pair) => scalarText(pair.key) !== pkg);
    return true;
  }
  const identity = (name: string) => plugin.manifest.packageIdentity?.(name) ?? name;
  const same = (node: unknown) => identity(scalarText(node)) === identity(pkg);
  const seq = nodeAt(doc, key);
  const has = seq instanceof YAMLSeq && seq.items.some(same);
  if (action === 'add') {
    if (has) return false;
    (ensureNode(doc, key, 'seq') as YAMLSeq).add(pkg);
    return true;
  }
  if (!has || !(seq instanceof YAMLSeq)) return false;
  seq.items = seq.items.filter((node) => !same(node));
  return true;
}

/**
 * Add a package to a bundle file, or remove one. Adding a package already
 * there, or removing one that is not, changes nothing and writes nothing.
 * @throws ErrUsage when the name is not a bare name, reaches no bundle, or
 * lands on an inline definition or a cached remote.
 * @throws ErrInvalidConfig when the file does not parse as a bundle, before
 * or after the edit. Nothing is written.
 */
export async function editBundle(
  action: BundleEditAction,
  edit: BundleEdit,
  ctx: NameContext,
  opts: { readonly dryRun?: boolean } = {},
): Promise<BundleEditResult> {
  const path = await bundleFile(edit.name, ctx);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    throw new ErrInvalidConfig(path, `cannot read the bundle file: ${(err as Error).message}`);
  }
  parseBundleText(text, path, edit.name);
  const doc = parseDocument(text);
  if (!(await stageEdit(doc, action, edit))) return { path, changed: false, text };
  const next = doc.toString();
  parseBundleText(next, path, edit.name);
  if (opts.dryRun !== true) await atomicWriteFile(path, next);
  return { path, changed: true, text: next };
}
