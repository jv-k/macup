# ADR 0086: JSON owns stdout at the print seam

> Status: accepted · Date: 2026-12-04 · Deciders: John Valai

## Context

ADR 0056 rule 6 and ADR 0067 set one rule: under `--json`, stdout holds one JSON document and every line for a person goes to stderr. No module owned that rule. Bootstrap, `routeOutput`, bundle-act's `printer`, bundle-confirm, `outdated`, `diff` and `undo` each applied it their own way, and each read `--json` again from citty's `args.json`. The seam broke four times (80814e9, the #188 refactor, 2c137fd, 8f706b2). The bundle verbs dropped their preview under `--json` instead of moving it, and no ADR chose that. `outdated` wrote its pill with `process.stdout.write`, and the applist-migration notice was a bare `console.log`.

## Decision

The `ui/log` print seam is the one module that places output (#436).

1. Bootstrap reads `--json` once, from the raw argv (`hasJsonFlag`), and sets the json bit at the print seam with `setJsonOutput`. A verb asks `isJsonOutput()` whether to build the document. `args.json` stays declared in `surface.ts` for help, completions and parsing, and a usage check that rejects the flag, such as `undoTarget`, still reads it, because that is parsing and not routing.
2. Under the bit, `print` writes to stderr. Every human line goes there and none is dropped: the bundle verbs' preview header, preview table and `[dry-run]` notes, `outdated`'s pill, the migration notice, and the plugin Logger's `info`.
3. `printDocument(value)` writes `JSON.stringify(value, null, 2)` to stdout, unframed, as ADR 0042's note on JSON output asks. It is the only stdout write under the bit. `printDirect` keeps stdout, because it serves the dashboard and a bare `macup --json` is a usage error, so the dashboard never runs under the bit.
4. The writes that only a terminal sees also go to stderr under the bit, even when stdout is a terminal: streamed backend lines and query notices, which reach `print` through the `StreamSink`, and the prompts, whose output stream defaults to stderr under the bit (#436 PR 3).
5. The bit is module state, like the theme, the pill style and the wrap width (ADR 0064). `CliDeps` does not change. This is the one exception to "no command reaches for a global" in `cli/types.ts`, and it holds because the bit is a fact about the whole run, set before any command prints. Every bootstrap sets it, so a run never inherits the one before it, and a test that skips bootstrap sets it and puts it back, as with `setWrapColumns`.
6. doctor's silent Logger stays outside this rule. It turns probe chatter into findings in text mode and on the dashboard too, so it is not a copy of the `--json` routing.

## Alternatives

- **A `json` field on `CliDeps`, read by each verb.** It keeps the rule out of module state, but every verb still chooses where its lines go, which is the spread that broke four times.
- **Keep `routeOutput` and give it to every verb.** It names the rule once, but a verb that forgets to call it still leaks onto stdout, and no test of the seam can catch that.
- **Drop human lines under `--json`.** A pipe gets a clean stdout either way, and the person at the terminal loses the preview that ADR 0057 makes the report before the fact, even though `authorizeBundle` can still ask for root after it.

## Consequences

- A verb chooses its document and nothing else. `routeOutput`, `printHuman`, bundle-act's `printer`, bundle-confirm's ternary and undo's print ternary are gone, and `printMutationReport` takes the report alone.
- One surface-driven test (`json-owns-stdout.test.ts`) runs every `--json` verb at a faked terminal, and one unit test (`json-seam.test.ts`) covers the bit against each write call. The per-verb tests keep their content assertions and lose their routing halves.
- A test that builds its deps by hand and passes `--json` must set the bit (`test/fixtures/json-output.ts`), or run through `runMain`. Without it the verb takes its text path.
- A stray `--json` on a verb that does not declare it sets the bit too, so that verb's human lines go to stderr, as the plugin Logger's did before. Plugin verbs and plain `undo` already reject the flag.

## Amendment: a prompt gate asks the stream the prompt draws on (2026-12-05, #460)

Point 4 moved the prompts to stderr under `--json`, but the gates that decide whether to ask still read stdout: `all update`'s confirm, `undo --run`, the `--no-defer` quit offer and the bundle removal confirm. So a gate and its prompt could read different streams. `macup all update --json 2>log` at a terminal asked, and the prompt, finding no terminal on stderr, settled at once at its default: yes for `all update`, no for `undo --run`.

The choice is that a gate asks the stream the prompt draws on. `ui/prompt.ts` exports `canPrompt()`: stdin is a terminal, and so is stderr under the bit or stdout without it. Every prompt checks it before it draws, and every gate in `commands/` that guards one of these prompts calls it in place of its own stream checks, `init`'s guard included, so the two cannot disagree. The plugin verbs' root pre-authorization in `from-manifest.ts` stays on stdin alone, because sudo asks for its password on the terminal itself, not through these prompts. A run that cannot ask then does what it does today under a piped stdout: `all update`, `undo --run` and the quit offer go ahead unasked, the bundle confirm refuses without `--yes`, and `init` refuses without `--force`. `undo --run` with stdin piped and stdout a terminal also goes ahead now, where before its prompt settled at no. The bundle verbs' root pre-authorization reads the same check, so it uses `sudo -n -v` wherever the confirm could not ask.

Alternatives considered: keep the gates on stdout and say so here. Rejected because the outcome of a `--json` run would then hang on which way stderr was redirected, with a default answer standing in for a person who was never asked.
