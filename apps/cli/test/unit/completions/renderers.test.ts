// #438: each renderer writes the completion model in its shell's syntax. The
// model test decides what each slot offers. This file proves every node of the
// model reaches each script, and that each renderer escapes every quoting
// context it writes. Only this file and the parser checks in
// `shellcheck.test.ts` call a renderer directly.

import { describe, expect, it } from 'vitest';
import { withComposite } from '../../../src/commands/composite';
import { renderBash } from '../../../src/completions/bash';
import { fishQuoted, renderFish } from '../../../src/completions/fish';
import { type CompletionModel, completionModel } from '../../../src/completions/model';
import { renderZsh } from '../../../src/completions/zsh';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { HOSTILE, HOSTILE_MODEL } from '../../fixtures/completion-model';

const model = completionModel(withComposite(BUILTIN_PLUGINS));

const lines = (script: string): string[] => script.split('\n');
// The one line that starts with `prefix`, or '' when none does.
const arm = (script: string, prefix: string): string =>
  lines(script).find((l) => l.startsWith(prefix)) ?? '';
// The text from `marker` to the end of the `if` block it opens.
const block = (script: string, marker: string): string => {
  const start = script.indexOf(marker);
  return start < 0 ? '' : script.slice(start, script.indexOf('\n  fi\n', start));
};

type Missing = (script: string, m: CompletionModel) => string[];

// The nodes with no zsh dispatch: the root's entries and specs, a `case
// $words[2]` arm for the slot after each head, and a `case
// "$words[1]:$words[2]"` arm for what follows a verb or a noun.
const zshMissing: Missing = (zsh, m) => {
  const gaps: string[] = [];
  const plugins = arm(zsh, '  plugins=(');
  const commands = arm(zsh, '  commands=(');
  for (const f of m.globalFlags) {
    const spec = f.alias ? `{${f.alias},${f.word}}` : `'${f.word}[`;
    if (!zsh.includes(spec)) gaps.push(f.word);
  }
  for (const h of m.heads) {
    if (!(h.kind === 'plugin' ? plugins : commands).includes(`'${h.word}:`)) gaps.push(h.word);
    const second = arm(zsh, `      ${h.word}) `);
    if (h.kind === 'noun') {
      const words = [...h.shells, ...h.flags];
      if (words.some((w) => !second.includes(`'${w}'`))) gaps.push(`${h.word} <slot>`);
      const rest = arm(zsh, `        ${h.word}:*) `);
      if (h.flags.some((f) => !rest.includes(`'${f}'`))) gaps.push(`${h.word} <rest>`);
      continue;
    }
    for (const v of h.verbs) {
      if (!second.includes(`'${v.word}[`)) gaps.push(`${h.word} ${v.word}`);
      const rest = arm(zsh, `        ${h.word}:${v.word}) `);
      if (v.flags.some((f) => !rest.includes(`'${f}'`))) gaps.push(`${h.word} ${v.word} <flags>`);
      const slot = v.repeatNames ? '(( CURRENT >= 3 ))' : '(( CURRENT == 3 ))';
      if (rest.includes(`${slot} && _macup_`) !== Boolean(v.names)) {
        gaps.push(`${h.word} ${v.word} <names>`);
      }
    }
  }
  return gaps;
};

// The nodes with no bash dispatch: the root's word list, then a `case` arm per
// slot, keyed by the head word or by `<head>/<verb>`.
const bashMissing: Missing = (bash, m) => {
  const gaps: string[] = [];
  const first = block(bash, '-eq 1 ]]');
  const second = block(bash, '-eq 2 ]]');
  const names = block(bash, '-eq 3 &&');
  const flags = block(bash, '-ge 3 &&');
  const repeats = block(bash, '-ge 4 &&');
  const offered = (text: string, words: readonly string[]) =>
    words.every((w) =>
      new RegExp(`[" ]${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[" ]`).test(text),
    );
  for (const f of m.globalFlags) {
    if (!offered(first, f.alias ? [f.word, f.alias] : [f.word])) gaps.push(f.word);
  }
  for (const h of m.heads) {
    if (!offered(first, [h.word])) gaps.push(h.word);
    if (h.kind === 'noun') {
      const words = [...h.shells, ...h.flags];
      if (words.length > 0 && !offered(arm(second, `      ${h.word}) `), words)) {
        gaps.push(`${h.word} <slot>`);
      }
      if (h.flags.length > 0 && !offered(arm(flags, `      ${h.word}/*) `), h.flags)) {
        gaps.push(`${h.word} <rest>`);
      }
      continue;
    }
    if (
      !offered(
        arm(second, `      ${h.word}) `),
        h.verbs.map((v) => v.word),
      )
    )
      gaps.push(h.word);
    for (const v of h.verbs) {
      if (v.flags.length > 0 && !offered(arm(flags, `      ${h.word}/${v.word}) `), v.flags)) {
        gaps.push(`${h.word} ${v.word} <flags>`);
      }
      if (arm(names, `      ${h.word}/${v.word}) `).includes('$(_macup_') !== Boolean(v.names)) {
        gaps.push(`${h.word} ${v.word} <names>`);
      }
      if (
        arm(repeats, `      ${h.word}/${v.word}) `).includes('$(_macup_') !== Boolean(v.repeatNames)
      ) {
        gaps.push(`${h.word} ${v.word} <more names>`);
      }
    }
  }
  return gaps;
};

// The nodes with no fish `-n` gate: one `complete` line per word, gated on
// the words before it.
const fishMissing: Missing = (fish, m) => {
  const gaps: string[] = [];
  const has = (text: string) => fish.includes(text);
  const seen = (word: string) => `__fish_seen_subcommand_from ${word}`;
  for (const f of m.globalFlags) {
    const short = f.alias ? `-s ${f.alias.slice(1)} ` : '';
    if (!has(`${short}-l ${f.word.slice(2)} `)) gaps.push(f.word);
  }
  for (const h of m.heads) {
    if (!has(`-n "__fish_use_subcommand" -a "${h.word}" -d `)) gaps.push(h.word);
    if (h.kind === 'noun') {
      const slot = `-n "${seen(h.word)}; and test (count (commandline -opc)) -eq 2" -a "${h.shells.join(' ')}"`;
      if (h.shells.length > 0 && !has(slot)) gaps.push(`${h.word} <slot>`);
      for (const f of h.flags) if (!has(`-n "${seen(h.word)}" -l ${f.slice(2)} `)) gaps.push(f);
      continue;
    }
    const before =
      h.kind === 'plugin'
        ? seen(h.word)
        : `${seen(h.word)}; and not ${seen(h.verbs.map((v) => v.word).join(' '))}`;
    for (const v of h.verbs) {
      if (!has(`-n "${before}" -a "${v.word}" -d `)) gaps.push(`${h.word} ${v.word}`);
      const gate = `${seen(h.word)}; and ${seen(v.word)}`;
      for (const f of v.flags) {
        if (!has(`-n "${gate}" -l ${f.slice(2)} `)) gaps.push(`${h.word} ${v.word} ${f}`);
      }
      const count = v.repeatNames ? '-ge 3' : '-eq 3';
      const lookup = `-n "${gate}; and test (count (commandline -opc)) ${count}" -a "(__macup_`;
      if (has(lookup) !== Boolean(v.names)) gaps.push(`${h.word} ${v.word} <names>`);
    }
  }
  return gaps;
};

describe('the renderers', () => {
  const shells = [
    ['zsh', renderZsh(model), zshMissing],
    ['bash', renderBash(model), bashMissing],
    ['fish', renderFish(model), fishMissing],
  ] as const;

  it.each(shells)('%s dispatches every node of the model', (_, script, missing) => {
    expect(missing(script, model)).toEqual([]);
  });

  // #192: zsh heads the plugin group "plugin", the glossary term. CONTEXT.md
  // retires "backend" and avoids "package manager".
  it.each([
    ['zsh', renderZsh(model), ['#compdef macup\n', '_macup() {', "_describe -t plugins 'plugin'"]],
    ['bash', renderBash(model), ['_macup() {', '\ncomplete -F _macup macup\n']],
    ['fish', renderFish(model), ['\ncomplete -c macup -f\n']],
  ] as const)('%s writes its header and registers its function (#192)', (_, script, parts) => {
    for (const part of parts) expect(script).toContain(part);
    expect(script).not.toContain("'package manager'");
    expect(script).not.toContain("'backend'");
  });

  // ADR 0031: `add` and `remove` reach a plugin through an argv rewrite, so no
  // shell offers them as a plugin verb. ADR 0029: the nouns lost their flag
  // spellings, and a shell that offered one would offer a rejected flag.
  it.each(shells)('%s offers neither the retired verb aliases nor a noun as a flag', (_, s) => {
    expect(s).not.toContain("'add[add]'");
    expect(s).not.toMatch(/^ {6}brew\) .*\b(add|remove)\b/m);
    expect(s).not.toContain('-n "__fish_seen_subcommand_from brew" -a "add"');
    expect(s).not.toMatch(/--(restore|config|plugins|cleanup|doctor|undo)\b/);
  });

  // #16, #17: a flag the CLI accepts but no shell offers may as well not
  // exist, and a path flag completes a file after it.
  it.each([
    [
      'zsh',
      renderZsh(model),
      [/'--applist\[[^\]]*\]:applist:_files/, /'--log\[[^\]]*\]:logfile:_files/],
    ],
    [
      'bash',
      renderBash(model),
      [/"\$prev" == "--applist" \|\| "\$prev" == "--log"/, /COMPREPLY\+=.*--applist --log/],
    ],
    ['fish', renderFish(model), [/-l applist -r -F /, /-l log -r -F /]],
  ] as const)('%s completes a file after --applist and --log (#16, #17)', (_, script, specs) => {
    for (const spec of specs) expect(script).toMatch(spec);
  });

  // The model holds raw text. Each renderer escapes what each of its quoting
  // contexts treats specially, and the syntax tests parse the same scripts.
  it.each([
    [
      'zsh',
      renderZsh(HOSTILE_MODEL),
      [
        // A `_describe` item: `'` closes the quotes, and `\` and `:` are escaped.
        `'brew:Brew '\\'' " \\\\ $ [ ] \\:'`,
        // A `_values` item and an `_arguments` spec: `\`, `[` and `]` are escaped.
        `'show[Show '\\'' " \\\\ $ \\[ \\] :]'`,
        `'[Help '\\'' " \\\\ $ \\[ \\] :]'`,
        `'--theme[Theme '\\'' " \\\\ $ \\[ \\] :]:name:(dark light)'`,
      ],
    ],
    [
      'fish',
      renderFish(HOSTILE_MODEL),
      [
        `-a "brew" -d "Brew ' \\" \\\\ \\$ [ ] :"`,
        `-s h -l help -d "${fishQuoted(`Help ${HOSTILE}`)}"`,
        `-a "show" -d "${fishQuoted(`Show ${HOSTILE}`)}"`,
        `-l applist -r -F -d "${fishQuoted(`Applist ${HOSTILE}`)}"`,
      ],
    ],
    ['bash', renderBash(HOSTILE_MODEL), []],
  ] as const)('%s escapes every description it writes', (shell, script, escaped) => {
    for (const text of escaped) expect(script).toContain(text);
    // Every description is written escaped, and bash writes none.
    expect(script, shell).not.toContain(HOSTILE);
  });
});
