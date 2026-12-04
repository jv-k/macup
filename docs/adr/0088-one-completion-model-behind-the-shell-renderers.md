# ADR 0088: One completion model behind the shell renderers

> Status: accepted · Date: 2026-12-04 · Deciders: John Valai

## Context

ADR 0059 made the CLI surface one data module and said the shells keep only shell syntax. The
zsh, bash and fish generators still walked that surface themselves, and each made every slot
decision on its own: which words follow a head word, at which positions a noun's flags apply,
and which global flags have aliases. So the three scripts disagreed about what TAB offers:

- Only zsh offered the shell names after `init`, `completions` and `install-completions`.
- bash offered a noun's flags only in the slot after the noun, so `macup outdated --json --<TAB>`
  lost `--changes` and `--notify`. zsh offered them only from the slot after that.
- Only zsh offered the one-letter global aliases `-h`, `-v`, `-V` and `-D`.

Each new slot rule had to be written three times, and 096b48a, which added the `bundle` command
noun, changed all three generators. The escaping was uneven too: zsh escaped only `'`, and fish
escaped only some of its `-d` texts, so a `]` or a `$` in a description would have broken a
script. No current text held such a character.

ADR 0053's amendment (#428) gave the completions module one entry point,
`completionScript(shell, registry)`, which appends the composite `all`. This decision is the
second of those two steps.

## Decision

**Completions offer what the parser accepts at each position, and the copy does not change.**
One shell-neutral completion model, `completionModel(plugins)` in `completions/model.ts`, holds
every slot decision. `completionScript` builds it from `withComposite(registry)` and hands it to
the renderer for the shell.

The model is a tree keyed by word path:

- The root holds the plugin ids with their display names (`all` included), the command nouns
  with their descriptions, and the global flags with their aliases and the path or words that
  follow them.
- Each head node holds what follows its word. A plugin node and a verb-noun node (`bundle`)
  hold verbs. A noun node holds its shell words, when the noun takes a shell, and its flags,
  which every shell offers at every position after the noun.
- Each verb node holds its flags and, where it has one, the `NameLookup` that fills its first
  slot (ADR 0082 decision 9).

A node carries a description only where a shell shows one today: a plugin's display name, a
noun's description, a noun verb's description and a global flag's description. The model holds
raw text and no shell syntax, and it imports nothing from the renderers. It takes the registry
it is given, which is filtered by OS and PATH, so completions name only the plugins whose tools
are on PATH (ADR 0071).

The renderers in `zsh.ts`, `bash.ts` and `fish.ts` read only the model, `boundedLookup` and
the `NameLookup` type. Each keeps its shell syntax, its lookup helpers, and the escaping for
every quoting context it writes. zsh escapes `'` in every single-quoted word, `\`, `[` and `]`
in the bracketed description of a `_values` item or an `_arguments` spec, and `\` and `:` in
each side of a `_describe` item. fish passes every `-d` text through `fishQuoted`. bash shows
no descriptions.

The tests follow the same split. `test/unit/completions/model.test.ts` checks each slot rule
once, over the built-ins, the composite and a synthetic subtyped plugin. The renderer tests in
`renderers.test.ts` check that each script dispatches every model node, and they run a
hand-built model whose every description holds `' " \ $ [ ] :` through each renderer. The
shells' own parsers (shellcheck, `zsh -n`, and `fish -n` where fish is installed) read the
shipped scripts and the fixture scripts. `bash-live.test.ts` sources the shipped bash script
and calls its real `_macup`. No golden snapshots.

The visible changes are additions, as ADR 0059 listed its three:

- bash offers the shell names after `init`, `completions` and `install-completions`, a noun's
  flags at every position after the noun, and `-h`, `-v`, `-V` and `-D`.
- zsh offers a noun's flags in the slot after the noun. Its rest state now reads the words that
  `'*::'` narrows to, so a verb's flags, a noun's flags past its first slot, and the bundle names
  after `macup bundle show` are offered again. Before, that state read the words one place too
  far right and matched no case.
- fish offers the shell names after the three shell nouns, and pairs each aliased global flag
  with its alias through `-s`.

No description text changed.

## Alternatives

- **A flat list of slot rules.** Each rule would still need a shell to interpret its position,
  and a rule list cannot show that a verb's flags follow that verb. The word-path tree is the
  shape all three scripts already dispatch on.
- **More helpers on the surface.** That keeps the slot decisions in each generator, which is the
  problem.
- **The model in `cli/surface.ts`.** `commands/composite.ts` imports the surface, and the model
  is built after the composite is appended, so the model there would make an import cycle.
- **A model that holds escaped text.** Each shell has several quoting contexts, so a pre-escaped
  string would be wrong in all but one of them.
- **Ban special characters in the copy.** A plugin's display name comes from its manifest, so
  the ban would have to hold for every plugin. It would also move a renderer's job into a rule
  that nothing checks at render time.
- **Golden snapshots of each script.** TESTING_STRATEGY 3.5 rules them out. A snapshot passes a
  wrong script that someone accepted once.
- **Value completions** for choices the surface states only in prose, such as `schedule`'s
  `install | remove` and `--interval`. That needs the surface to state the choices as data first.
- **One description copy across the shells.** That is a change to the copy, which this decision
  keeps as it is. It is a separate diff.

## Consequences

- A new slot rule is one change in `model.ts` and one model test. A renderer changes only when
  the model gains a node kind.
- A description can hold any character. The renderer tests and the parser checks fail if one
  breaks a quoting context.
- The renderers no longer import from `cli/surface.ts` or `commands/shell.ts`. They are not
  usable without a model, and only `renderers.test.ts` and `shellcheck.test.ts` call them
  directly.
- The descriptions still differ by shell: zsh and fish describe a plugin verb with its own name,
  fish describes each flag with the flag itself, and bash shows none.
- zsh and fish are tested by text and by their parsers, not by running their completion
  functions. zsh's `_macup` needs a completion widget, and fish may not be installed. A slot
  that a zsh or fish script dispatches to the wrong words is caught only where the renderer test
  reads the dispatch key.
