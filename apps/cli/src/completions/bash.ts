/**
 * The bash renderer: the completion model as a bash completion script.
 *
 * The model decides what each slot offers. This file keeps only the bash
 * syntax and the lookup helpers. bash shows no descriptions, so it writes no
 * description text and has none to escape.
 *
 * Carries a file-wide shellcheck directive: the `$(compgen …)` word splitting is
 * the standard bash-completion idiom, and macOS ships bash 3.2, so the
 * `mapfile` alternative is unavailable.
 *
 * @module
 */

import type { NameLookup } from '../cli/surface';
import { boundedLookup } from './lookup';
import type { CompletionModel } from './model';

/** The helper a script defines around one name lookup. */
const lookupFn = (lookup: NameLookup): string => `_macup_${lookup.id}`;

// Prints each name the lookup prints. The call is bounded, and its stderr
// goes nowhere, so a slow or failed call offers nothing and prints nothing
// over the prompt (#400).
function lookupHelper(lookup: NameLookup): string {
  return `${lookupFn(lookup)}() {
  ${boundedLookup(lookup)}
}`;
}

const offer = (words: readonly string[]): string =>
  `COMPREPLY=( $(compgen -W "${words.join(' ')}" -- "$cur") )`;

/**
 * The bash completion script for `model`.
 *
 * Emitted with a file-wide shellcheck directive: the `$(compgen …)` word splitting is the standard idiom, and macOS ships bash 3.2 so the `mapfile` alternative is unavailable.
 */
export function renderBash(model: CompletionModel): string {
  // The command nouns complete where a plugin id would go: `macup restore` is
  // a noun, not a flag (ADR 0029).
  const ids = model.heads.map((h) => h.word);
  const globalFlags = model.globalFlags
    .flatMap((f) => (f.alias ? [f.word, f.alias] : [f.word]))
    .join(' ');
  // The path-taking flags: bash completes a file after them.
  const prevIsPath = model.globalFlags
    .filter((f) => f.path)
    .map((f) => `"$prev" == "${f.word}"`)
    .join(' || ');
  // The word-valued flags: bash offers the flag's words after it.
  const valueCases = model.globalFlags
    .filter((f) => f.value)
    .map((f) => `    ${f.word}) ${offer(f.value?.choices ?? [])}; return ;;`)
    .join('\n');
  const anywhereFlags = model.globalFlags.filter((f) => f.anywhere).map((f) => f.word);

  // The slot after the head word: a plugin's or a verb noun's verbs, a noun's
  // shells and flags.
  const secondCases = model.heads
    .map((h) => {
      const words = h.kind === 'noun' ? [...h.shells, ...h.flags] : h.verbs.map((v) => v.word);
      return words.length > 0 ? `      ${h.word}) ${offer(words)} ;;` : '';
    })
    .filter((line) => line !== '')
    .join('\n');

  // `<head>/<verb>) ...` cases offering what the verb's lookup prints, for
  // its first positional.
  const nameCases = model.heads
    .flatMap((h) =>
      h.kind === 'noun'
        ? []
        : h.verbs.flatMap((v) =>
            v.names
              ? [
                  `      ${h.word}/${v.word}) COMPREPLY=( $(compgen -W "$(${lookupFn(v.names)})" -- "$cur") ) ;;`,
                ]
              : [],
          ),
    )
    .join('\n');

  // The same cases for the verbs that take several names, for every slot
  // past the first.
  const repeatCases = model.heads
    .flatMap((h) =>
      h.kind === 'noun'
        ? []
        : h.verbs.flatMap((v) =>
            v.names && v.repeatNames
              ? [
                  `      ${h.word}/${v.word}) COMPREPLY=( $(compgen -W "$(${lookupFn(v.names)})" -- "$cur") ) ;;`,
                ]
              : [],
          ),
    )
    .join('\n');

  // `<head>/<verb>) ...` cases offering the verb's flags, and `<noun>/*) ...`
  // cases offering a noun's flags past its first slot.
  const flagCases = model.heads
    .flatMap((h) => {
      if (h.kind === 'noun')
        return h.flags.length > 0 ? [`      ${h.word}/*) ${offer(h.flags)} ;;`] : [];
      return h.verbs
        .filter((v) => v.flags.length > 0)
        .map((v) => `      ${h.word}/${v.word}) ${offer(v.flags)} ;;`);
    })
    .join('\n');

  const helpers = model.lookups.map(lookupHelper).join('\n\n');

  // shellcheck disable=SC2207: the $(compgen ...) word-splitting below is the
  // standard bash-completion idiom. mapfile/read -a would be cleaner but need
  // bash 4+, and macOS ships bash 3.2 — so keep the array-split and silence the
  // warning file-wide. Placed in the header (before the first command) so the
  // directive applies to the whole generated script.
  return `# Auto-generated from plugin manifests. Do not edit.
# shellcheck disable=SC2207

${helpers}

_macup() {
  local cur prev
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"

  # These take a path, and can appear anywhere before the command.
  if [[ ${prevIsPath} ]]; then
    COMPREPLY=( $(compgen -f -- "$cur") )
    return
  fi

  # These take one of a fixed set of words.
  case "$prev" in
${valueCases}
  esac

  if [[ \${COMP_CWORD} -eq 1 ]]; then
    COMPREPLY=( $(compgen -W "${ids.join(' ')} ${globalFlags}" -- "$cur") )
    return
  fi

  if [[ \${COMP_CWORD} -eq 2 ]]; then
    case "\${COMP_WORDS[1]}" in
${secondCases}
    esac
    return
  fi

  if [[ \${COMP_CWORD} -eq 3 && "$cur" != -* ]]; then
    case "\${COMP_WORDS[1]}/\${COMP_WORDS[2]}" in
${nameCases}
    esac
    return
  fi

${
  repeatCases === ''
    ? ''
    : `  if [[ \${COMP_CWORD} -ge 4 && "$cur" != -* ]]; then
    case "\${COMP_WORDS[1]}/\${COMP_WORDS[2]}" in
${repeatCases}
    esac
    return
  fi

`
}  if [[ \${COMP_CWORD} -ge 3 && "$cur" == -* ]]; then
    case "\${COMP_WORDS[1]}/\${COMP_WORDS[2]}" in
${flagCases}
    esac
    # The global flags the model offers past the head word, appended rather
    # than replacing the per-command flags above.
    COMPREPLY+=( $(compgen -W "${anywhereFlags.join(' ')}" -- "$cur") )
    return
  fi
}

complete -F _macup macup
`;
}
