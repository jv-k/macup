# ADR 0081: macup draws its own prompts and spinner, and depends on no clack package

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

ADR 0064 replaced the wizard with the dashboard and deleted the clack dependencies "nothing else
uses". After the wizard and its picker went (#250), clack still had six callers on the command line:
the `confirm` before `init`, `restore`, `undo`, `cleanup`, `all install|update` and the quit offer of
`update --no-defer`, the `select` in `restore`, and the spinner behind every query wait. `ui/theme.ts`
also took its gutter bar from clack's `S_BAR`.

Keeping clack for those calls would keep a second look on the command line. clack draws its own
gutter, bullets and colours, and ADR 0064 asks for one look from the theme tokens: inverted pills in
capitals, status icons, green values, dim hints, and no middle dot. The house stack of ADR 0026 names
clack for interactive work, so dropping it is a divergence that needs this record.

clack also gives no answer without a terminal. A probe on 2026-12-03 ran `confirm` and `select` with
stdin from `/dev/null` and from a closed pipe, and each one waited until a timeout killed it. The call
sites that mattered already skipped the prompt under a pipe, and the others relied on nobody calling
them that way.

## Decision

The maintainer decided on #250 (2026-12-02) to replace every clack prompt. macup draws its own
`confirm` and `select` in `ui/prompt.ts` and its own spinner in `ui/spinner.ts`, with the theme tokens
only, and depends on neither `@clack/core` nor `@clack/prompts`.

- **Append-only.** A prompt prints its question once and redraws only the rows under it, which settle
  to one answer line. The spinner owns one row and settles to its done or failed line. (Amended by ADR 0107: a query's
  spinner clears its row on success and settles only to a failed line.) The command
  line stays the transcript of ADR 0043.
- **Keys.** The prompts read keys in raw mode. Escape and Ctrl-C cancel, and the caller treats a
  cancel as a no, as it treated a clack cancel, so the exit code is unchanged. Raw mode and the cursor
  are restored when the prompt settles, on SIGINT, and on process exit.
- **No terminal.** When stdin or stdout is not a terminal, a prompt answers at once without drawing:
  `confirm` returns its default, and `select` returns a cancel. A caller that already skips the
  prompt under a pipe keeps doing so.
- **Testable.** Each takes its streams and its signal source as optional arguments, so the tests drive
  it with injected keys, as the pager's tests do.

## Alternatives

- **Keep `@clack/prompts` for the remaining calls.** The least code, but it keeps clack's look beside
  the theme's on the command line, and keeps a dependency for six call sites.
- **Draw the prompts with OpenTUI.** One renderer for both surfaces, but it loads OpenTUI and its
  native library for a verb, which ADR 0064 rules out, and its default screen is not append-only.
- **Another prompt library (`@inquirer/prompts`, `prompts`).** Swaps one outside look for another,
  and the theme would still not reach it.

## Consequences

- The command line has one look, drawn from the theme tokens, and the dependency list holds no clack
  package. ADR 0028 has lapsed.
- macup owns about 300 lines of key handling and redraw. They cover two prompts and a spinner, not a
  prompt framework, and a new kind of question needs a new function here.
- A prompt without a terminal now answers instead of waiting forever. `confirm` answers with its
  default. Every caller but one defaults to no. The one that defaults to yes, `all install|update`,
  already skips its prompt when stdout is not a terminal, and now proceeds the same way when only
  stdin is piped, as a scripted run should.
- A prompt no longer reads an answer from a pipe. clack's prompts read keys from any input, so
  `yes | macup cleanup` could answer one. A script that needs a yes passes `--yes` where the verb has
  it.
- This diverges from ADR 0026's house stack for interactive prompts. The dashboard covers the rich
  interactive work, and the command line needs only yes/no and pick-one.
