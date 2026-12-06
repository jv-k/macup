/**
 * The one reader of a plugin verb's command line (ADR 0092): its flags, its
 * subtype and its package names. Each run body in the command factory makes
 * one {@link readVerbArgs} call, so the rule for which subtype a verb acts on
 * lives here and on the verb catalogue, not at each call site.
 *
 * Every lookup reads `plugin.manifest.subtypes` (#138) rather than naming
 * `cask` or `formula`, and the default comes from the verb's Subtype default
 * (`cli/surface.ts`), so a new subtyped plugin needs no edit here. Every
 * argument error is a thrown `ErrUsage`, which the error boundary prints as
 * `error: <message>` with exit 1.
 *
 * @module
 */

import { type SubtypeDefault, type Verb, defaultSubtypeId } from '../cli/surface';
import { ErrUsage } from '../errors';
import type { Plugin } from '../plugins/types';

/** A verb's command line as citty hands it to a run body. */
export interface VerbCommandLine {
  /** citty's parse of `rawArgs` against the verb's args. */
  readonly args: Readonly<Record<string, unknown>>;
  /** The tokens after the verb, as typed. */
  readonly rawArgs: readonly string[];
}

/** What a verb's command line asks for. */
export interface VerbArgs {
  /** The subtype to act on; undefined lets the operation apply its own meaning (every key, or the flat entry). */
  readonly subtype: string | undefined;
  /** The package names, in the order typed. */
  readonly names: string[];
}

/**
 * Read a plugin verb's command line: the names against the flags the verb
 * declares, then the subtype against the plugin's table and the verb's
 * Subtype default. The flag check runs first, so an unknown flag wins over a
 * bad subtype.
 * @throws ErrUsage on a flag the verb does not declare, a dash-led name after
 * `--`, an unknown subtype, or two shortcut flags at once.
 */
export function readVerbArgs(plugin: Plugin, verb: Verb, cli: VerbCommandLine): VerbArgs {
  const names = verbNames(plugin.manifest.id, verb, cli.rawArgs);
  const subtype = readSubtypeArgs(plugin, cli.args, verb.subtypeDefault);
  return { subtype, names };
}

/**
 * The subtype half of {@link readVerbArgs}, for a command that is not a plugin
 * verb (`bundle add` and `bundle remove`) and so names its default itself.
 * @returns undefined for a plugin with fewer than two subtypes, and under an
 * `every` or `flat` default when no flag names one.
 * @throws ErrUsage on an unknown subtype, `--subtype` on a plugin with none,
 * or two shortcut flags at once.
 */
export function readSubtypeArgs(
  plugin: Plugin,
  args: Readonly<Record<string, unknown>>,
  subtypeDefault: SubtypeDefault,
): string | undefined {
  // An empty `--subtype` counts as no flag; a non-string (a bare boolean
  // from a hand-built bag) is not a value either.
  const explicit =
    typeof args.subtype === 'string' && args.subtype !== '' ? args.subtype : undefined;
  const shortcuts = shortcutEntries(plugin).filter((e) => Boolean(args[e.flag]));
  validate(plugin, explicit, shortcuts);
  const subtypes = plugin.manifest.subtypes ?? [];
  if (subtypes.length < 2) return undefined;
  const named = explicit ?? shortcuts[0]?.id;
  if (named !== undefined) return named;
  return defaultSubtypeId(subtypes, subtypeDefault);
}

// Every subtype entry that declared a shortcut flag, in manifest order.
function shortcutEntries(plugin: Plugin) {
  return (plugin.manifest.subtypes ?? []).filter(
    (e): e is typeof e & { flag: string } => e.flag !== undefined,
  );
}

// The subtype flags against the plugin's table: at most one shortcut, and an
// explicit value the table declares.
function validate(
  plugin: Plugin,
  explicit: string | undefined,
  shortcuts: readonly { readonly flag: string }[],
): void {
  if (shortcuts.length > 1) {
    throw new ErrUsage(
      `${shortcuts.map((e) => `--${e.flag}`).join(' and ')} are mutually exclusive`,
    );
  }
  if (explicit === undefined) return;
  const subtypes = plugin.manifest.subtypes ?? [];
  if (subtypes.length === 0) {
    throw new ErrUsage(
      `plugin "${plugin.manifest.id}" has no subtypes; --subtype=${explicit} is invalid`,
    );
  }
  if (!subtypes.some((e) => e.id === explicit)) {
    throw new ErrUsage(
      `unknown subtype "${explicit}" for ${plugin.manifest.id}. Valid: ${subtypes
        .map((e) => e.id)
        .join(', ')}`,
    );
  }
}

/**
 * The package names on a verb's command line, read against the flags the verb
 * declares (#395). A declared flag that takes a value keeps it, so
 * `--subtype casks` names no package called `casks`, and `--` ends the flags.
 * A flag the verb does not declare is a usage error: dropping it would leave
 * its value behind as a name, and `install --token SEKRET` would install the
 * secret.
 */
function verbNames(pluginId: string, verb: Verb, rawArgs: readonly string[]): string[] {
  const takesValue = new Set<string>();
  const known = new Set<string>();
  for (const [name, def] of Object.entries(verb.args)) {
    if (def.type === 'positional') continue;
    known.add(`--${name}`);
    // citty reads `--no-<name>` as false for any boolean, as `--no-defer` is.
    if (def.type === 'boolean') known.add(`--no-${name}`);
    else takesValue.add(`--${name}`);
  }
  const names: string[] = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const tok = rawArgs[i] as string;
    if (tok === '--') {
      // The end of the flags, but not a way past the check: every name goes
      // to the backend's argv, where a dash-led one is read as its flag.
      const rest = rawArgs.slice(i + 1);
      const dashed = rest.find((a) => a.startsWith('-'));
      if (dashed !== undefined) {
        throw new ErrUsage(`${dashed} is not a package name: a name cannot start with a dash`);
      }
      names.push(...rest);
      break;
    }
    if (!tok.startsWith('-')) {
      names.push(tok);
      continue;
    }
    const flag = tok.split('=')[0] as string;
    if (!known.has(flag)) {
      throw new ErrUsage(`unknown option ${flag} for \`macup ${pluginId} ${verb.name}\``);
    }
    if (takesValue.has(flag) && !tok.includes('=')) i++;
  }
  return names;
}
