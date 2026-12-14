/**
 * The completion model: what TAB offers at each word position, as one
 * shell-neutral tree the zsh, bash and fish renderers all read (#438).
 *
 * The tree is keyed by word path. Its root holds the words that can come
 * first: the plugin ids with their display names (`all` included), the command
 * nouns with their descriptions, and the global flags. Each head node holds
 * what follows its word: a plugin's verbs, a verb noun's verbs, a shell noun's
 * shell words, or a noun's flags. Each verb node holds its flags and, where
 * it has one, the lookup that fills its first slot.
 *
 * Every slot decision lives here, so the shells cannot disagree about what
 * the command line accepts at a position: the rule is that completions offer
 * what the parser accepts. A renderer keeps only its shell's syntax, its
 * lookup helpers and its escaping. The model therefore holds raw text and no
 * shell syntax, and it imports nothing from the renderers.
 *
 * It cannot live in `cli/surface.ts`: `commands/composite.ts` imports that
 * module, and {@link completionScript} appends the composite before it builds
 * the model, so a model there would close an import cycle.
 *
 * @module
 */

import {
  COMPLETABLE_COMMANDS,
  GLOBAL_FLAGS,
  type NameLookup,
  SHELL_ARG_COMMANDS,
  nounFlags,
  nounVerbFlags,
} from '../cli/surface';
import { surfaceOf } from '../commands/composite';
import { SUPPORTED_SHELLS } from '../commands/shell';
import type { Plugin } from '../plugins/types';

/**
 * A verb: a plugin's, or a verb noun's such as `macup bundle show`.
 */
export interface VerbNode {
  /** The verb word. */
  readonly word: string;
  /** Present on a noun verb only; a shell that describes a plugin verb shows its word. */
  readonly description?: string;
  /** The `--`-spelled flags the verb accepts, offered at every position after it. */
  readonly flags: readonly string[];
  /** Where the names for the verb's first slot come from. Absent: that slot offers nothing. */
  readonly names?: NameLookup;
  /** Every slot after the verb offers the names, not only the first. */
  readonly repeatNames?: boolean;
}

/** A plugin id, and the verbs its manifest admits. */
export interface PluginNode {
  /** Tells a plugin from a command noun in the same slot. */
  readonly kind: 'plugin';
  /** The plugin id. */
  readonly word: string;
  /** The plugin's display name. */
  readonly description: string;
  /** The verbs, offered in the slot after the id. */
  readonly verbs: readonly VerbNode[];
}

/** A command noun that takes verbs of its own, such as `bundle`. */
export interface VerbNounNode {
  /** Tells a verb noun from a plugin or a plain noun in the same slot. */
  readonly kind: 'verb-noun';
  /** The noun word. */
  readonly word: string;
  /** The noun's one-line description. */
  readonly description: string;
  /** The verbs, offered in the slot after the noun. */
  readonly verbs: readonly VerbNode[];
}

/** A command noun with no verbs, such as `outdated` or `init`. */
export interface NounNode {
  /** Tells a plain noun from a plugin or a verb noun in the same slot. */
  readonly kind: 'noun';
  /** The noun word. */
  readonly word: string;
  /** The noun's one-line description. */
  readonly description: string;
  /** The shell names, offered in the slot after a noun that takes a shell. Empty for any other noun. */
  readonly shells: readonly string[];
  /** The `--`-spelled flags the noun accepts, offered at every position after it. */
  readonly flags: readonly string[];
}

/** The child of the root for one word that can come first. */
export type HeadNode = PluginNode | VerbNounNode | NounNode;

/** A global flag, with what follows it. */
export interface GlobalFlagNode {
  /** The `--`-spelled flag: `--verbose`. */
  readonly word: string;
  /** The one-dash alias: `-V`. */
  readonly alias?: string;
  /** The terse phrase a shell shows beside the flag. */
  readonly description: string;
  /** Present when a path follows: how zsh names the value, and the extensions it offers. */
  readonly path?: { readonly hint: string; readonly extensions?: readonly string[] };
  /** Present when one of a fixed set of words follows: its hint, and the words. */
  readonly value?: { readonly hint: string; readonly choices: readonly string[] } /**
   * True when the flag is offered past the head word as well as before it. A
   * flag that takes a path or a word is usable alongside a plugin's or a
   * noun's args (#17), and the modifiers are offered before the head alone.
   */;
  readonly anywhere: boolean;
}

/** What TAB offers at each word position. @see {@link completionModel} */
export interface CompletionModel {
  /** The root's words with the children they head: the plugins in registry order, then the command nouns. */
  readonly heads: readonly HeadNode[];
  /** The root's global flags, in the order the shells offer them. */
  readonly globalFlags: readonly GlobalFlagNode[];
  /** Every lookup a verb node names, each once, so a script defines one helper per entry. */
  readonly lookups: readonly NameLookup[];
}

/**
 * The completion model for `plugins`, which the caller passes with the
 * composite already appended. The registry is filtered by OS and PATH, so the
 * model names only the plugins it is given (ADR 0071). A `disabled` plugin
 * follows them, its description marked disabled, so a person can still find
 * it (ADR 0099).
 */
export function completionModel(
  plugins: readonly Plugin[],
  disabled: readonly Plugin[] = [],
): CompletionModel {
  const marked = new Set(disabled);
  const pluginHeads = [...plugins, ...disabled].map(
    (p): PluginNode => ({
      kind: 'plugin',
      word: p.manifest.id,
      description: marked.has(p) ? `${p.manifest.displayName} (disabled)` : p.manifest.displayName,
      verbs: surfaceOf(p).verbs.map((v) => ({
        word: v.name,
        // `--subtype` takes a value, and its shortcuts are what TAB offers.
        flags: v.flags.filter((f) => f.inCompletions).map((f) => f.flag),
      })),
    }),
  );
  const nounHeads = COMPLETABLE_COMMANDS.map(
    (c): HeadNode =>
      c.verbs
        ? {
            kind: 'verb-noun',
            word: c.name,
            description: c.description,
            verbs: c.verbs.map((v) => ({
              word: v.name,
              description: v.description,
              flags: nounVerbFlags(v).map((f) => f.flag),
              ...(v.names ? { names: v.names } : {}),
              ...(v.repeatNames ? { repeatNames: true } : {}),
            })),
          }
        : {
            kind: 'noun',
            word: c.name,
            description: c.description,
            shells: SHELL_ARG_COMMANDS.includes(c.name) ? SUPPORTED_SHELLS : [],
            flags: nounFlags(c).map((f) => f.flag),
          },
  );
  const heads = [...pluginHeads, ...nounHeads];

  const lookups = new Map<string, NameLookup>();
  for (const h of heads) {
    if (h.kind === 'noun') continue;
    for (const v of h.verbs) if (v.names) lookups.set(v.names.id, v.names);
  }

  return {
    heads,
    globalFlags: GLOBAL_FLAGS.map((f) => ({
      word: `--${f.name}`,
      ...(f.alias ? { alias: `-${f.alias}` } : {}),
      description: f.description,
      anywhere: Boolean(f.path || f.value),
      ...(f.path ? { path: f.path } : {}),
      ...(f.value ? { value: f.value } : {}),
    })),
    lookups: [...lookups.values()],
  };
}
