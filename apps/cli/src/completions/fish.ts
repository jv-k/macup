/**
 * The fish completion script, generated from the plugin manifests.
 *
 * File completion is disabled globally and re-enabled per flag that takes a
 * path, so a package name never completes to a filename.
 *
 * @module
 */

import {
  COMPLETABLE_COMMANDS,
  GLOBAL_FLAGS,
  type NameLookup,
  VERB_NOUNS,
  nameLookups,
  nounFlags,
  nounVerbFlags,
  pluginSurface,
} from '../cli/surface';
import type { Plugin } from '../plugins/types';
import { boundedLookup } from './lookup';

/** The function a script defines around one name lookup. */
const lookupFn = (lookup: NameLookup): string => `__macup_${lookup.id}`;

/** Escapes the characters a fish double-quoted string treats specially: `\`, `"` and `$`. */
export const fishQuoted = (s: string): string => s.replace(/[\\"$]/g, '\\$&');

/**
 * The fish completion script, generated from the plugin manifests so a new
 * backend is completable without editing this file.
 *
 * Disables file completion globally, then re-enables it per flag that takes a path.
 */
export function generateFishCompletions(plugins: readonly Plugin[]): string {
  const lines: string[] = [
    '# Auto-generated from plugin manifests. Do not edit.',
    '',
    '# Disable file completions by default',
    'complete -c macup -f',
    '',
    ...nameLookups().flatMap((lookup) => [
      `function ${lookupFn(lookup)}`,
      `    ${boundedLookup(lookup)}`,
      'end',
      '',
    ]),
    '# Global flags',
    // A path flag takes an argument (-r) and re-enables file completion for
    // it (-F): the file said `complete -c macup -f` at the top, which would
    // otherwise suppress path completion for the applist too. The modifiers
    // are offered only in the subcommand position.
    // A word-valued flag takes an argument and offers its words, wherever a
    // path flag can go.
    ...GLOBAL_FLAGS.map((f) =>
      f.path
        ? `complete -c macup -l ${f.name} -r -F -d "${f.description}"`
        : f.value
          ? `complete -c macup -l ${f.name} -x -a "${f.value.choices.join(' ')}" -d "${f.description}"`
          : `complete -c macup -n "__fish_use_subcommand" -l ${f.name} -d "${f.description}"`,
    ),
    '',
    // Nouns, not flags (ADR 0029) — so they complete as subcommands,
    // in the same position as a plugin id.
    '# Stand-alone commands',
    ...COMPLETABLE_COMMANDS.map(
      (c) =>
        `complete -c macup -n "__fish_use_subcommand" -a "${c.name}" -d "${c.description.replace(/"/g, '\\"')}"`,
    ),
    '',
    '# Plugin subcommands',
  ];

  for (const plugin of plugins) {
    const { id, displayName } = plugin.manifest;
    lines.push(`complete -c macup -n "__fish_use_subcommand" -a "${id}" -d "${displayName}"`);
    for (const verb of pluginSurface(plugin.manifest).verbs) {
      lines.push(
        `complete -c macup -n "__fish_seen_subcommand_from ${id}" -a "${verb.name}" -d "${verb.name}"`,
      );
      for (const { flag } of verb.flags.filter((f) => f.inCompletions)) {
        const name = flag.replace(/^--/, '');
        lines.push(
          `complete -c macup -n "__fish_seen_subcommand_from ${id}; and __fish_seen_subcommand_from ${verb.name}" -l ${name} -d "${flag}"`,
        );
      }
    }
  }

  // A noun's verbs come after the noun and before any verb. Each verb's flags,
  // and the names its lookup prints, come after the verb. A lookup is bounded
  // and its stderr goes nowhere, so a slow or failed call offers nothing.
  for (const noun of VERB_NOUNS) {
    const verbs = noun.verbs.map((v) => v.name).join(' ');
    lines.push('');
    lines.push(`# ${noun.name} verbs`);
    for (const verb of noun.verbs) {
      lines.push(
        `complete -c macup -n "__fish_seen_subcommand_from ${noun.name}; and not __fish_seen_subcommand_from ${verbs}" -a "${verb.name}" -d "${fishQuoted(verb.description)}"`,
      );
      const gate = `__fish_seen_subcommand_from ${noun.name}; and __fish_seen_subcommand_from ${verb.name}`;
      for (const { flag } of nounVerbFlags(verb)) {
        lines.push(`complete -c macup -n "${gate}" -l ${flag.replace(/^--/, '')} -d "${flag}"`);
      }
      // Names fill the first slot after the verb, `macup bundle show <TAB>`, and no later one.
      if (verb.names) {
        lines.push(
          `complete -c macup -n "${gate}; and test (count (commandline -opc)) -eq 3" -a "(${lookupFn(verb.names)})"`,
        );
      }
    }
  }

  lines.push('');
  lines.push('# Flags on the stand-alone commands');
  for (const c of COMPLETABLE_COMMANDS) {
    for (const { flag } of nounFlags(c)) {
      lines.push(
        `complete -c macup -n "__fish_seen_subcommand_from ${c.name}" -l ${flag.replace(/^--/, '')} -d "${flag}"`,
      );
    }
  }

  lines.push('');
  return lines.join('\n');
}
