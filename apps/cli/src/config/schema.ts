/**
 * The applist schema: what `applist.yaml` may contain, and how a violation is
 * worded for the user.
 *
 * One of the project's two contracts (`CLAUDE.md`). Every external input is
 * validated through zod rather than parsed and cast.
 *
 * @module
 */

import { z } from 'zod';
import { bundleBodySchema } from '../bundles/body';
import { PILL_STYLES, THEME_NAMES, unknownThemeMessage } from '../ui/theme';
import { PinEntry, packageBlockShape } from './package-block';

export { PinEntry };

/**
 * The applist schema version this build reads and writes. Bump only on a
 * breaking shape change, and add a migration in the store's load path. A
 * file declaring a HIGHER version is rejected at load — it was written by
 * a newer macup. See ADR/issue #7.
 */
export const SCHEMA_VERSION = 1;

/**
 * The version at which the `version:` field was introduced. A file with no
 * `version:` predates the field and is therefore exactly this version — so
 * the schema default is this literal, NOT SCHEMA_VERSION. Keeping them
 * separate means a future SCHEMA_VERSION bump won't silently reinterpret a
 * legacy version-less file as the new schema; it stays v1 until an explicit
 * migration upgrades it.
 */
export const INITIAL_SCHEMA_VERSION = 1;

/**
 * ApplistKey identifies a list of tracked package names within applist.yaml.
 * Keys are dotted paths matching the in-file structure: top-level lists use
 * a single segment ('npm') and lists nested under a plugin block use two
 * ('brew.formulas'). The store walks at most one level when resolving these.
 */
export const ApplistKeySchema = z.enum([
  'appstore',
  'npm',
  'pnpm',
  'pip',
  'go',
  'cargo',
  'brew.formulas',
  'brew.casks',
]);
/** @see {@link ApplistKeySchema} */
export type ApplistKey = z.infer<typeof ApplistKeySchema>;

// A plugin's skip entry is EITHER a flat list of names (binds every subtype)
// OR a subtype→names map for per-subtype precision (ADR 0035). The `all`
// pseudo-plugin uses the flat form to list plugin ids to exclude (ADR 0037).
const SkipEntry = z.union([z.array(z.string()), z.record(z.string(), z.array(z.string()))]);

/**
 * The `ui` block: how the command line looks (ADR 0064). `theme` picks one of
 * the theme set and `pills` how pill ends are drawn. Both are optional, and
 * the block too, so an applist written before it existed still parses and is
 * written back without one. `--theme` outranks `theme`, and `MACUP_PILLS`
 * outranks `pills`.
 */
export const UiSchema = z.object({
  theme: z
    .enum(THEME_NAMES, { error: (issue) => unknownThemeMessage(String(issue.input)) })
    .optional(),
  pills: z.enum(PILL_STYLES).optional(),
});
/** @see {@link UiSchema} */
export type UiConfig = z.infer<typeof UiSchema>;

/**
 * The id of every plugin macup ships, in registry order. A literal set,
 * because this module cannot reach the registry; the conformance test keeps
 * it equal to the ids of `BUILTIN_PLUGINS`.
 */
export const PLUGIN_IDS = [
  'brew',
  'npm',
  'pnpm',
  'pip',
  'go',
  'cargo',
  'appstore',
  'xcode',
  'system',
] as const;

/** The wording for a `plugins.disabled` entry that names no plugin. */
export function unknownPluginMessage(input: string): string {
  return `unknown plugin \`${input}\`: expected one of ${PLUGIN_IDS.join(', ')}`;
}

/**
 * The `plugins` block: `disabled` lists the plugins a person has turned off
 * (ADR 0099). Only the exceptions are stored, so a plugin a later release adds
 * is enabled. The block is optional, so an applist written before it existed
 * still parses and is written back without one.
 */
export const PluginsSchema = z.object({
  disabled: z
    .array(z.enum(PLUGIN_IDS, { error: (issue) => unknownPluginMessage(String(issue.input)) }))
    .default([]),
});

/**
 * An inline bundle definition: the bundle body without `name`, since the map
 * key is its identity (ADR 0041). Built from the applist's literal key set,
 * because this module cannot reach the registry; the conformance test keeps
 * that set equal to the derived one.
 */
export const InlineBundleSchema = bundleBodySchema(ApplistKeySchema.options, { named: false });

/**
 * An App Store app's id as the applist holds it: the number `mas list`
 * prints, written bare as a Brewfile writes it, or quoted. Read as a string.
 */
const AppStoreId = z
  .union([z.number().int().positive(), z.string().regex(/^\d+$/)])
  .transform((id) => String(id));

/**
 * One `appstore` entry (#730): the app's name, or the name with its App Store
 * id, `{ name: Things 3, id: 904280696 }`. `mas install` takes only an id, so
 * a name-only entry cannot be installed on a new Mac. Both forms load, so an
 * applist written before the id form stays valid (ADR 0090 amendment).
 */
export const AppStoreEntrySchema = z.union([
  z.string(),
  z.object({ name: z.string().min(1), id: AppStoreId }),
]);
/** @see {@link AppStoreEntrySchema} */
export type AppStoreEntry = z.infer<typeof AppStoreEntrySchema>;

/**
 * The whole applist: which packages each machine tracks, plus the pin and skip
 * policy over them. Every list defaults to empty, so a nearly-blank file is
 * valid and macup fills it in as the user tracks things.
 *
 * This is one of the project's two contracts (`CLAUDE.md`); the shape here is
 * what the YAML on disk must match.
 */
export const ApplistSchema = z.object({
  // Absent in v1 files (the field postdates them), so it defaults to the
  // introduction version rather than being required. Load-time logic
  // rejects versions above what this build knows; zod only guarantees a
  // positive integer.
  version: z.number().int().positive().default(INITIAL_SCHEMA_VERSION),
  // The package block, shared with the bundle schema. The applist passes its
  // literal key set, so `applist.brew.formulas` stays statically typed
  // (ADR 0041).
  ...packageBlockShape(ApplistKeySchema.options),
  // An App Store app may carry its id beside its name (#730).
  appstore: z.array(AppStoreEntrySchema).default([]),
  pins: z.record(z.string(), PinEntry).default({}),
  skip: z.record(z.string(), SkipEntry).default({}),
  // The adopted bundles, as reference strings (ADR 0041).
  bundles: z.array(z.string()).default([]),
  // Inline bundle bodies by name. Defining a bundle here does not adopt it;
  // only `bundles:` does (ADR 0062).
  'bundle-definitions': z.record(z.string(), InlineBundleSchema).default({}),
  // Send one macOS notification when an install, update or outdated run
  // ends, as `--notify` does for one run (#88, ADR 0079). Absent means off.
  notify: z.boolean().optional(),
  ui: UiSchema.optional(),
  // The Disabled plugins (ADR 0099). Absent means every plugin is enabled.
  plugins: PluginsSchema.optional(),
});

/** @see {@link ApplistSchema} */
export type Applist = z.infer<typeof ApplistSchema>;

/** A top-level applist key the schema does not know, which zod drops in silence (#732). */
export interface UnknownApplistKey {
  /** The key as the file spells it. */
  readonly key: string;
  /** The known top-level key that takes the fewest edits to reach from it. */
  readonly closest: string;
}

// Every top-level key the schema declares. Each plugin's key is here whether
// the plugin is disabled or its binary is missing, so neither reads as a typo.
const KNOWN_KEYS: readonly string[] = Object.keys(ApplistSchema.shape);

// The edit distance between two keys: insertions, deletions and substitutions.
function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      next[j] = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + cost);
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/**
 * The top-level keys of a parsed applist that the schema does not know, each
 * with the known key closest to it, in file order. Anything but a map has none.
 */
export function unknownApplistKeys(doc: unknown): UnknownApplistKey[] {
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return [];
  return Object.keys(doc)
    .filter((key) => !KNOWN_KEYS.includes(key))
    .map((key) => {
      const ranked = KNOWN_KEYS.map((known) => ({ known, d: editDistance(key, known) }));
      const best = ranked.reduce((a, b) => (b.d < a.d ? b : a));
      return { key, closest: best.known };
    });
}

/** The warning for one unknown top-level key, which the run prints and doctor reports. */
export function unknownKeyMessage({ key, closest }: UnknownApplistKey): string {
  return `The applist key \`${key}\` is unknown, so macup ignores it. Did you mean \`${closest}\`?`;
}

// Renders a zod path as the dotted/indexed form the user actually sees in
// applist.yaml: ['brew','casks',0] -> `brew.casks[0]`.
function formatPath(path: ReadonlyArray<PropertyKey>): string {
  if (path.length === 0) return '(root)';
  return path.reduce<string>((acc, seg) => {
    if (typeof seg === 'number') return `${acc}[${seg}]`;
    return acc === '' ? String(seg) : `${acc}.${String(seg)}`;
  }, '');
}

/**
 * One human-readable line per problem, for callers that pick their own
 * separator: the store stacks them on newlines, `--config` inlines them
 * with `; ` into a one-line summary. Both must SPELL a path the same way,
 * which is the whole reason this isn't two `.map()`s in two files.
 */
export function formatApplistIssueLines(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${formatPath(issue.path)}: ${issue.message}`);
}

/**
 * The same problems as a block. `ZodError.message` is a JSON dump of every
 * issue — accurate, but it buries the one thing the user needs (which line
 * of their YAML is wrong) in ~10 lines of machine output.
 */
export function formatApplistIssues(error: z.ZodError): string {
  return formatApplistIssueLines(error).join('\n');
}
