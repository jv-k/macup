/**
 * The zsh renderer: the completion model as a zsh completion script.
 *
 * Flags are declared on `_arguments` so each carries its own value spec, with
 * positional states dispatching the plugin and command slots. The model
 * decides what each slot offers. This file keeps only the zsh syntax, the
 * lookup helpers and the escaping for each quoting context it writes.
 *
 * @module
 */

import type { NameLookup } from '../cli/surface';
import { boundedLookup } from './lookup';
import type { CompletionModel, GlobalFlagNode, NounNode, VerbNode } from './model';

// Every word is written single-quoted, where only `'` is special.
const singleQuoted = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`;

// The description inside the brackets of a `_values` item or an `_arguments`
// spec. A `]` would end it, so it and the backslash that escapes it are
// escaped. The result still goes through `singleQuoted`.
const bracketed = (s: string): string => s.replace(/[\\[\]]/g, '\\$&');

// One side of a `_describe` item. The first bare colon splits the word from its
// description, so a colon and the backslash that escapes it are escaped.
const described = (s: string): string => s.replace(/[\\:]/g, '\\$&');

/** The helper a script defines around one name lookup. */
const lookupFn = (lookup: NameLookup): string => `_macup_${lookup.id}`;

// Offers each line the lookup prints. The call is bounded, and its stderr
// goes nowhere, so a slow or failed call offers nothing and prints nothing
// over the prompt (#400).
function lookupHelper(lookup: NameLookup): string {
  return `${lookupFn(lookup)}() {
  local -a names
  names=(\${(f)"\$(${boundedLookup(lookup)})"})
  compadd -a names
}`;
}

// One `_arguments` spec per global flag: an aliased modifier excludes its own
// pair; a word-valued flag offers its words; a path flag carries a `_files`
// value spec, narrowed to the declared extensions when the model names any.
function globalSpec(f: GlobalFlagNode): string {
  const desc = `[${bracketed(f.description)}]`;
  if (f.alias)
    return `${singleQuoted(`(${f.alias} ${f.word})`)}{${f.alias},${f.word}}${singleQuoted(desc)}`;
  if (f.value)
    return singleQuoted(`${f.word}${desc}:${f.value.hint}:(${f.value.choices.join(' ')})`);
  const glob = f.path?.extensions ? ` -g "*.(${f.path.extensions.join('|')})"` : '';
  return singleQuoted(`${f.word}${desc}:${f.path?.hint ?? 'value'}:_files${glob}`);
}

// A `_values` item: the word, and its description in brackets. A plugin verb
// has no description of its own, so zsh shows its word.
const valuesItem = (word: string, description: string): string =>
  singleQuoted(`${word}[${bracketed(description)}]`);

const flagValues = (flags: readonly string[]): string =>
  `_values 'flag' ${flags.map(singleQuoted).join(' ')}`;

// What one noun offers in the slot after it: its shells, then its flags.
function nounSlot(n: NounNode): string {
  return [
    ...(n.shells.length > 0 ? [`_values 'shell' ${n.shells.map(singleQuoted).join(' ')}`] : []),
    ...(n.flags.length > 0 ? [flagValues(n.flags)] : []),
  ].join('; ');
}

// What follows a verb past its own slot: the names in the first slot after it,
// or in every later one for a verb that takes several, and its flags. The rest
// state's `*::` spec narrows `words` to the words after `macup`, so that slot
// is `CURRENT == 3`.
function verbRest(v: VerbNode): string {
  const slot = v.repeatNames ? '(( CURRENT >= 3 ))' : '(( CURRENT == 3 ))';
  return [
    ...(v.names ? [`${slot} && ${lookupFn(v.names)}`] : []),
    ...(v.flags.length > 0 ? [flagValues(v.flags)] : []),
  ].join('; ');
}

/**
 * The zsh completion script for `model`.
 */
export function renderZsh(model: CompletionModel): string {
  // Each word gets a `word:description` entry, so zsh shows the description
  // next to it in the menu. The command nouns share the plugin slot: `macup
  // restore` is spelled where a plugin id would go, so both are offered.
  const describeItem = (word: string, description: string): string =>
    singleQuoted(`${described(word)}:${described(description)}`);
  const pluginEntries = model.heads
    .filter((h) => h.kind === 'plugin')
    .map((h) => describeItem(h.word, h.description))
    .join(' ');
  const commandEntries = model.heads
    .filter((h) => h.kind !== 'plugin')
    .map((h) => describeItem(h.word, h.description))
    .join(' ');
  const globalSpecs = model.globalFlags.map((f) => `    ${globalSpec(f)} \\`).join('\n');

  // The slot after the head word: a plugin's or a verb noun's verbs, a noun's
  // shells and flags.
  const commandCases = model.heads
    .map((h) => {
      if (h.kind === 'noun') {
        const slot = nounSlot(h);
        return slot ? `      ${h.word}) ${slot} ;;` : '';
      }
      const verbs = h.verbs.map((v) => valuesItem(v.word, v.description ?? v.word)).join(' ');
      return `      ${h.word}) _values 'command' ${verbs} ;;`;
    })
    .filter((line) => line !== '')
    .join('\n');

  // `<head>:<verb>) ...` cases for what follows a verb, and `<noun>:*) ...`
  // cases for a noun's flags past its first slot.
  const restCases = model.heads
    .flatMap((h) => {
      if (h.kind === 'noun')
        return h.flags.length > 0 ? [`        ${h.word}:*) ${flagValues(h.flags)} ;;`] : [];
      return h.verbs
        .map((v) => ({ v, rest: verbRest(v) }))
        .filter((x) => x.rest !== '')
        .map((x) => `        ${h.word}:${x.v.word}) ${x.rest} ;;`);
    })
    .join('\n');

  const helpers = model.lookups.map(lookupHelper).join('\n\n');

  return `#compdef macup
# Auto-generated from plugin manifests. Do not edit.

${helpers}

_macup() {
  local -a plugins commands
  plugins=(${pluginEntries})
  commands=(${commandEntries})

  # Flags are declared on _arguments so each can carry its own value
  # spec. Positional args 1 and 2 dispatch to the plugin / command
  # states below. The rest state's '*::' narrows words to the words after
  # macup, so there the head word is $words[1] and the verb $words[2].
  _arguments -C \\
${globalSpecs}
    '1:plugin:->plugin' \\
    '2:command:->command' \\
    '*:: :->rest'

  case $state in
    (plugin)
      _describe -t plugins 'plugin' plugins
      _describe -t commands 'command' commands
      ;;
    (command)
      case $words[2] in
${commandCases}
      esac
      ;;
    (rest)
      case "$words[1]:$words[2]" in
${restCases}
        *) _message 'package name(s)' ;;
      esac
      ;;
  esac
}

_macup "$@"
`;
}
