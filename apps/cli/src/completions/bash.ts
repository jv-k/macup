/**
 * The bash completion script, generated from the plugin manifests.
 *
 * Carries a file-wide shellcheck directive: the `$(compgen …)` word splitting is
 * the standard bash-completion idiom, and macOS ships bash 3.2, so the
 * `mapfile` alternative is unavailable.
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

/**
 * The bash completion script, generated from the plugin manifests so a new
 * backend is completable without editing this file.
 *
 * Emitted with a file-wide shellcheck directive: the `$(compgen …)` word splitting is the standard idiom, and macOS ships bash 3.2 so the `mapfile` alternative is unavailable.
 */
export function generateBashCompletions(plugins: readonly Plugin[]): string {
  // Stand-alone commands complete where a plugin id would go — `macup
  // restore` is a noun, not a flag (ADR 0029). Only the true modifiers
  // are left on the flag list.
  const ids = [...plugins.map((p) => p.manifest.id), ...COMPLETABLE_COMMANDS.map((c) => c.name)];
  const globalFlags = GLOBAL_FLAGS.map((f) => `--${f.name}`).join(' ');
  // The path-taking flags: bash completes a file after them, and offers them
  // wherever a flag can go, since both are usable alongside plugin/action args.
  const pathFlags = GLOBAL_FLAGS.filter((f) => f.path).map((f) => `--${f.name}`);
  const prevIsPath = pathFlags.map((f) => `"$prev" == "${f}"`).join(' || ');
  // The word-valued flags: bash offers the flag's words after it.
  const valueFlags = GLOBAL_FLAGS.filter((f) => f.value);
  const valueCases = valueFlags
    .map(
      (f) =>
        `    --${f.name}) COMPREPLY=( $(compgen -W "${f.value?.choices.join(' ')}" -- "$cur") ); return ;;`,
    )
    .join('\n');
  const anywhereFlags = [...pathFlags, ...valueFlags.map((f) => `--${f.name}`)];

  const surfaces = plugins.map((p) => pluginSurface(p.manifest));
  const pluginCases = surfaces
    .map(
      (s) =>
        `      ${s.manifest.id}) COMPREPLY=( $(compgen -W "${s.verbs.map((v) => v.name).join(' ')}" -- "$cur") ) ;;`,
    )
    .join('\n');

  // `<plugin>/<command>) ...` cases offering that subcommand's flags.
  const flagCases = surfaces
    .flatMap((s) =>
      s.verbs
        .map((v) => ({ v, flags: v.flags.filter((f) => f.inCompletions).map((f) => f.flag) }))
        .filter((x) => x.flags.length > 0)
        .map(
          (x) =>
            `      ${s.manifest.id}/${x.v.name}) COMPREPLY=( $(compgen -W "${x.flags.join(' ')}" -- "$cur") ) ;;`,
        ),
    )
    .join('\n');

  // A noun's verbs, offered where a plugin's are (`macup bundle <TAB>`).
  const verbNounCases = VERB_NOUNS.map(
    (n) =>
      `      ${n.name}) COMPREPLY=( $(compgen -W "${n.verbs.map((v) => v.name).join(' ')}" -- "$cur") ) ;;`,
  ).join('\n');

  // `<noun>/<verb>) ...` cases offering the verb's flags.
  const verbNounFlagCases = VERB_NOUNS.flatMap((n) =>
    n.verbs
      .map((v) => ({ v, flags: nounVerbFlags(v).map((f) => f.flag) }))
      .filter((x) => x.flags.length > 0)
      .map(
        (x) =>
          `      ${n.name}/${x.v.name}) COMPREPLY=( $(compgen -W "${x.flags.join(' ')}" -- "$cur") ) ;;`,
      ),
  ).join('\n');

  // `<noun>/<verb>) ...` cases offering what the verb's lookup prints, for
  // its first positional.
  const nameCases = VERB_NOUNS.flatMap((n) =>
    n.verbs.flatMap((v) =>
      v.names
        ? [
            `      ${n.name}/${v.name}) COMPREPLY=( $(compgen -W "$(${lookupFn(v.names)})" -- "$cur") ) ;;`,
          ]
        : [],
    ),
  ).join('\n');

  const helpers = nameLookups().map(lookupHelper).join('\n\n');

  const nounFlagCases = COMPLETABLE_COMMANDS.map((c) => ({ c, flags: nounFlags(c) }))
    .filter((x) => x.flags.length > 0)
    .map(
      (x) =>
        `      ${x.c.name}) COMPREPLY=( $(compgen -W "${x.flags.map((f) => f.flag).join(' ')}" -- "$cur") ) ;;`,
    )
    .join('\n');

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
${pluginCases}
${verbNounCases}
${nounFlagCases}
    esac
    return
  fi

  if [[ \${COMP_CWORD} -eq 3 && "$cur" != -* ]]; then
    case "\${COMP_WORDS[1]}/\${COMP_WORDS[2]}" in
${nameCases}
    esac
    return
  fi

  if [[ \${COMP_CWORD} -ge 3 && "$cur" == -* ]]; then
    case "\${COMP_WORDS[1]}/\${COMP_WORDS[2]}" in
${flagCases}
${verbNounFlagCases}
    esac
    # --applist and --theme are usable alongside plugin/action args, so offer
    # them here too, appended rather than replacing the per-command flags above.
    COMPREPLY+=( $(compgen -W "${anywhereFlags.join(' ')}" -- "$cur") )
    return
  fi
}

complete -F _macup macup
`;
}
