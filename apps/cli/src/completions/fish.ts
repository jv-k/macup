/**
 * The fish renderer: the completion model as a fish completion script.
 *
 * File completion is disabled globally and re-enabled per flag that takes a
 * path, so a package name never completes to a filename. The model decides
 * what each slot offers. This file keeps only the fish syntax, the lookup
 * functions and the escaping of every `-d` text.
 *
 * @module
 */

import type { NameLookup } from '../cli/surface';
import { boundedLookup } from './lookup';
import type { CompletionModel } from './model';

/** The function a script defines around one name lookup. */
const lookupFn = (lookup: NameLookup): string => `__macup_${lookup.id}`;

/** Escapes the characters a fish double-quoted string treats specially: `\`, `"` and `$`. */
export const fishQuoted = (s: string): string => s.replace(/[\\"$]/g, '\\$&');

const described = (text: string): string => `-d "${fishQuoted(text)}"`;

// A `--`-spelled flag as fish declares it: `--json` is `-l json`.
const long = (flag: string): string => `-l ${flag.replace(/^--/, '')}`;

/**
 * The fish completion script for `model`.
 *
 * Disables file completion globally, then re-enables it per flag that takes a path.
 */
export function renderFish(model: CompletionModel): string {
  const lines: string[] = [
    '# Auto-generated from plugin manifests. Do not edit.',
    '',
    '# Disable file completions by default',
    'complete -c macup -f',
    '',
    ...model.lookups.flatMap((lookup) => [
      `function ${lookupFn(lookup)}`,
      `    ${boundedLookup(lookup)}`,
      'end',
      '',
    ]),
    '# Global flags',
    // A path flag takes an argument (-r) and re-enables file completion for
    // it (-F): the file said `complete -c macup -f` at the top, which would
    // otherwise suppress path completion for the applist too. The modifiers
    // are offered only in the subcommand position, each with its alias.
    // A word-valued flag takes an argument and offers its words, wherever a
    // path flag can go.
    ...model.globalFlags.map((f) =>
      f.anywhere && f.path
        ? `complete -c macup ${long(f.word)} -r -F ${described(f.description)}`
        : f.anywhere && f.value
          ? `complete -c macup ${long(f.word)} -x -a "${f.value.choices.join(' ')}" ${described(f.description)}`
          : `complete -c macup -n "__fish_use_subcommand"${f.alias ? ` -s ${f.alias.slice(1)}` : ''} ${long(f.word)} ${described(f.description)}`,
    ),
    '',
    // Nouns, not flags (ADR 0029), so they complete as subcommands, in the
    // same position as a plugin id.
    '# Stand-alone commands',
    ...model.heads
      .filter((h) => h.kind !== 'plugin')
      .map(
        (h) =>
          `complete -c macup -n "__fish_use_subcommand" -a "${h.word}" ${described(h.description)}`,
      ),
    '',
    '# Plugin subcommands',
  ];

  for (const h of model.heads) {
    if (h.kind !== 'plugin') continue;
    lines.push(
      `complete -c macup -n "__fish_use_subcommand" -a "${h.word}" ${described(h.description)}`,
    );
    for (const verb of h.verbs) {
      lines.push(
        `complete -c macup -n "__fish_seen_subcommand_from ${h.word}" -a "${verb.word}" ${described(verb.word)}`,
      );
      for (const flag of verb.flags) {
        lines.push(
          `complete -c macup -n "__fish_seen_subcommand_from ${h.word}; and __fish_seen_subcommand_from ${verb.word}" ${long(flag)} ${described(flag)}`,
        );
      }
    }
  }

  // A noun's verbs come after the noun and before any verb. Each verb's flags,
  // and the names its lookup prints, come after the verb. A lookup is bounded
  // and its stderr goes nowhere, so a slow or failed call offers nothing.
  for (const noun of model.heads) {
    if (noun.kind !== 'verb-noun') continue;
    const verbs = noun.verbs.map((v) => v.word).join(' ');
    lines.push('');
    lines.push(`# ${noun.word} verbs`);
    for (const verb of noun.verbs) {
      lines.push(
        `complete -c macup -n "__fish_seen_subcommand_from ${noun.word}; and not __fish_seen_subcommand_from ${verbs}" -a "${verb.word}" ${described(verb.description ?? verb.word)}`,
      );
      const gate = `__fish_seen_subcommand_from ${noun.word}; and __fish_seen_subcommand_from ${verb.word}`;
      for (const flag of verb.flags) {
        lines.push(`complete -c macup -n "${gate}" ${long(flag)} ${described(flag)}`);
      }
      // Names fill the first slot after the verb, `macup bundle show <TAB>`, and
      // no later one, unless the verb takes several.
      if (verb.names) {
        const count = verb.repeatNames ? '-ge 3' : '-eq 3';
        lines.push(
          `complete -c macup -n "${gate}; and test (count (commandline -opc)) ${count}" -a "(${lookupFn(verb.names)})"`,
        );
      }
    }
  }

  const nouns = model.heads.filter((h) => h.kind === 'noun');

  // The shells fill the first slot after a shell noun, `macup init <TAB>`, and no later one.
  lines.push('');
  lines.push('# Shells after the commands that take one');
  for (const n of nouns.filter((n) => n.shells.length > 0)) {
    lines.push(
      `complete -c macup -n "__fish_seen_subcommand_from ${n.word}; and test (count (commandline -opc)) -eq 2" -a "${n.shells.join(' ')}"`,
    );
  }

  lines.push('');
  lines.push('# Flags on the stand-alone commands');
  for (const n of nouns) {
    for (const flag of n.flags) {
      lines.push(
        `complete -c macup -n "__fish_seen_subcommand_from ${n.word}" ${long(flag)} ${described(flag)}`,
      );
    }
  }

  lines.push('');
  return lines.join('\n');
}
