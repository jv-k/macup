# Status-line wrapping with a hanging indent: what the terminal, clack, and macup's own code allow

> This note answers one question: can the per-package status lines macup prints during `install` and `update` (the `3/12 Updating <name>` counter, the streamed subprocess lines under it, and the clack spinner used for queries) soft-wrap at the terminal width with continuation rows indented to the same column as the text after the prefix, instead of hard-wrapping at column 0 or being truncated? It feeds the decision on whether to add wrapping to the `ui/log.ts` line formatters, and if so how.
>
> **Where this lives.** `docs/research/` is the repo's home for primary-source investigations that feed a decision but are not themselves a decision (an ADR) or product intent (the PRD). This file states its own scope so it is not mistaken for either.
>
> **Verification.** Code claims cite `path:line` against the working tree at the time of writing. Library claims cite the library's own source as installed under `node_modules/.pnpm/` (clack 1.2.0, fast-wrap-ansi 0.1.6) or its GitHub `main` branch (wrap-ansi, log-update, ora, cargo, pnpm), and terminal claims cite the xterm control-sequence reference and the VT510 manual. Behaviours marked "run locally" were executed in Node 26 in the scratchpad: the wrap experiments against the real `fast-wrap-ansi` and `@clack/core` builds, the `process.stdout.columns` probes under a pipe and under a `script(1)` pseudo-terminal, and the cursor and erase experiments inside `@xterm/headless` 6.0.0 (xterm.js's terminal emulator with no renderer). The agent that wrote this had no interactive terminal, so nothing here was observed on a real emulator.

## Answer

Yes, and for the lines that matter most it is cheap. The counter, activity, completion, and streamed lines during `install`/`update` are append-only `console.log` writes (ADR 0043), so nothing ever moves the cursor back over them. Wrapping them is pure string work: measure `process.stdout.columns`, wrap the message body at `columns - indent` with an ANSI-aware wrapper, and join the rows with `"\n" + " ".repeat(indent)`. `log.print` already prefixes every row of a multi-line string with the wizard gutter, so the frame comes for free. `@clack/core`, which macup already depends on, exports `wrapTextWithPrefix(output, text, prefix, startPrefix)`, which does exactly this and was verified locally to produce rows of at most `columns` cells with a hanging indent.

The clack spinner used for queries is the only line macup re-renders in place. clack already hard-wraps it at the terminal width and counts the wrapped rows before clearing, so it does not corrupt on a long message, but it gives no hanging indent and it reads the width once at `spinner()` creation, so a resize mid-spin desynchronises the clear. A hanging indent there is possible by pre-wrapping the message with embedded newlines (clack preserves them), with the same resize caveat.

Two things a wrap cannot fix: under a pipe or CI there is no width to wrap to (`process.stdout.columns` is `undefined`, observed locally), so the correct behaviour is not to wrap at all, which is what macup does today. And a terminal resize during a streamed run reflows or does not reflow already-printed rows depending on the emulator, which no software wrap can influence after the fact.

## Summary

| Line kind | Where it is built | Rendered how | Today at width overflow | Hanging-indent wrap possible? |
|---|---|---|---|---|
| Counter `3/12 Updating name` | `log.counter` (`apps/cli/src/ui/log.ts:272`) via `withUserActionSpinner` (`apps/cli/src/commands/spinner.ts:113`) | `console.log`, append-only | Terminal wraps at column 0 | Yes, string work only |
| Activity / done / failed | `log.activity`, `log.success`, `log.error` (`log.ts:324`, `303`, `313`) | same | same | Yes |
| Streamed subprocess line | `log.streamLine` (`log.ts:331`) via `StreamSink` (`apps/cli/src/ui/stream-sink.ts:50`) | same | same | Yes, though the indent is 2 cells and the content is not macup's |
| Query spinner `Checking plugins… (3/9) name` | clack `spinner()` (`spinner.ts:84`, `apps/cli/src/commands/outdated.ts:267`) | clack redraws in place every 80 ms | clack hard-wraps and clears the right number of rows | Partly: pre-wrap with `\n`, no resize handling |
| Picker rows and hint line | `clipAnsiToWidth` (`apps/cli/src/ui/picker.ts:210`, `422`) | clack prompt frame | Truncated with `…` | Out of scope, and truncation is the right call in a list |

## What macup does today

### Install and update lines are appended, never redrawn

ADR 0043 retired the pinned status bar and made activity feedback "pure append (no reserved rows, no cursor addressing, no capability probe)" (`docs/adr/0043-fold-live-output-into-the-gutter.md`, Decision). The code matches. `withUserActionSpinner` prints an activity header, hands `fn` an `update` that is `(m) => log.print(m)`, and prints one completion line (`apps/cli/src/commands/spinner.ts:113-120`). `from-manifest.ts` wraps each ref's attempt in it with `log.counter(index, total, verb, ref.name)` as the message (`apps/cli/src/commands/from-manifest.ts:179-180`). Subprocess output arrives through `StreamSink.onUserAction`, which prints each complete line with `log.print(log.streamLine(line))` (`apps/cli/src/ui/stream-sink.ts:50-57`). `log.print` is `console.log(framed(text))` (`apps/cli/src/ui/log.ts:203-205`). No cursor-movement escape is written on this path.

The composite `all install`/`all update` path calls `applyRefs` without `onAttempt` (`apps/cli/src/commands/composite-mutate.ts:190-193`), so it prints no per-package counter at all, only the header and the streamed lines.

### The prefix is fixed-width string concatenation

Every formatter hard-codes its indent: `counter` is two spaces, the dim `idx/total`, a space, the verb, a space, the green name (`log.ts:272-276`). `activity`, `success`, `error`, `info`, `warning` are two spaces, a glyph, a space, the message (`log.ts:297-327`). `streamLine` is two spaces then the dimmed line (`log.ts:331-333`). `trace` is four spaces, `↳`, a space (`log.ts:281-285`). The wizard frame is applied last: `framed` splits on `\n` and prefixes each non-empty row with the gray bar plus two spaces (`log.ts:193-200`), so a formatter that returns a multi-line string already gets the gutter on every row. Nothing on this path reads the terminal width. `process.stdout.columns` is read only by `--help` (`apps/cli/src/cli/help.ts:81-84`), `splashBlock` (`log.ts:488`), `render-list` (`apps/cli/src/commands/render-list.ts:69`), and the picker (`apps/cli/src/ui/picker.ts:71`), and no code listens for `'resize'` (a grep for `resize` finds only a comment in `picker.ts:268`).

### The width tools that exist

`ui/width.ts` has `stripAnsi` (strips CSI sequences only, not OSC hyperlinks, `apps/cli/src/ui/width.ts:14-19`), `visualWidth` (1 cell per code point, 2 for a hand-picked set of fullwidth ranges, no zero-width or combining handling, `width.ts:45-51`), and `clipAnsiToWidth`, which truncates with `…` and re-emits a reset when it cuts inside an SGR span (`width.ts:83-108`). `log.wrapText` is a plain-text word wrapper that measures with `line.length`, so it miscounts ANSI and fullwidth text (`log.ts:375-394`), which is why `ColumnRow.desc` is documented as "MUST be plain text" (`log.ts:400`). `formatColumns` already implements a hanging indent for `--help`: it wraps the description at the remaining width and prefixes continuation rows with `' '.repeat(indent + labelCol + gap)` (`log.ts:437`, `446`, `450-451`). So the shape the question asks for exists in the codebase, for plain text, on a one-shot surface.

### The spinner path is clack's

`withSpinner` creates `spinner()` from `@clack/prompts`, calls `s.message(m)` on each update, and `s.stop(...)` at the end (`spinner.ts:84-92`). `outdated` uses it with a message that grows with the plugin display name (`apps/cli/src/commands/outdated.ts:262-267`). Both spinner helpers fall through to a plain `await` when `suppressBar` is set or stdout is not a TTY (`spinner.ts:82`, `107`), and colour is gated on `NO_COLOR` and `isTTY` (`apps/cli/src/runtime.ts:15-18`).

## The mechanisms

### The terminal: DECAWM, rows, and the pending wrap

With auto-wrap mode set (DECAWM, `CSI ? 7 h`, xterm ctlseqs "Auto-Wrap Mode (DECAWM), VT100"), the VT510 manual states: "graphic characters received when the cursor is at the right border of the page appear at the beginning of the next line" (vt100.net, `docs/vt510-rm/DECAWM.html`, Description). Two consequences follow. A line longer than `columns` occupies more than one screen row, and cursor movement is in rows: `CSI Ps A` is "Cursor Up Ps Times" (ctlseqs, CUU), `CSI Ps K` erases within the current row only (EL), and `CSI Ps J` with `Ps = 0` erases from the cursor to the end of the display (ED). And the wrap happens on the character after the last column, not when the last column is filled, so a row that is exactly `columns` wide leaves the cursor on the same row.

Run locally in `@xterm/headless` at 20 columns:

- 35 characters written with no newline occupy rows 0 and 1, cursor at row 1 column 15.
- Exactly 20 characters leave the cursor at row 0 column 20. The 21st character lands at row 1 column 0. That is the pending-wrap state.
- clack's clear sequence on a 2-row line (`CSI 1 A`, `CSI 1 G`, `CSI J`) erased both rows and left the cursor at the line's first row.
- The naive clear (`\r`, `CSI 2 K`, write) on the same 2-row line erased only the second row and left the first row's 20 characters orphaned on screen above the new text. This is the failure mode that makes in-place redraw of a wrapped line wrong unless the redraw counts rows.
- Resizing the headless terminal from 20 to 40 columns did not reflow the two rows. Real emulators differ on reflow, and either way a row count stored before the resize no longer describes the screen.

`process.stdout` is a `tty.WriteStream` only when a terminal is attached (nodejs.org, `api/tty.html`, opening paragraph). `writeStream.columns` "is updated whenever the `'resize'` event is emitted", and `'resize'` fires "whenever either of the `writeStream.columns` or `writeStream.rows` properties have changed" (same page, "Event: 'resize'" and "writeStream.columns"). Run locally: `node -p "process.stdout.columns" | cat` prints `undefined`, and under `script -q /dev/null` with `stty cols 43` it prints `43` with `isTTY` `true`.

### clack's spinner

`packages/prompts/src/spinner.ts` (recovered from the shipped source map for `@clack/prompts@1.2.0`) captures `const columns = getColumns(output)` once at creation (line 57). Each tick wraps the frame with `wrapAnsi(outputMessage, columns, { hard: true, trim: false })` and writes it (lines 161-165). Before each redraw `clearPrevMessage` re-wraps the previous message the same way, moves up `prevLines.length - 1` rows, goes to column 0, and erases down (lines 104-117). So clack is correct for a wrapped spinner line at a fixed width and wrong after a resize, because it never re-reads `columns`. It exposes no wrap or indent option (`SpinnerOptions`, lines 15-23). The prompt base class does listen: `this.output.on('resize', this.render)` (`packages/core/src/prompts/prompt.ts:159`) and re-wraps at the live `process.stdout.columns` on each render (`prompt.ts:266-277`), but that is the prompt path, not the spinner.

`@clack/core` exports `getColumns` (returns `output.columns` or 80, `packages/core/src/index.ts:87-92`) and `wrapTextWithPrefix(output, text, prefix, startPrefix = prefix)` (`index.ts:101-116`), which wraps `text` at `columns - prefix.length` and prefixes the first row with `startPrefix` and every later row with `prefix`. clack's own `confirm`, `select-key`, and `multi-select` prompts use it for their messages. One quirk: it subtracts `prefix.length`, the JavaScript string length, not the cell width. A plain-space prefix is fine. A styled prefix wraps early: run locally, a gray-bar prefix of 3 cells but 13 code units wrapped a 40-column output at 27 cells.

Run locally against the installed `@clack/core` build, with a fake `{ columns: 40 }` output, `startPrefix` of `"  " + dim("3/12") + " "` (7 cells) and `prefix` of 7 spaces, the body `"Updating " + green(<70-char cask name>)` came back as three rows of 40, 40, and 20 cells, the last two starting with seven spaces and a re-opened green span.

### wrap-ansi and fast-wrap-ansi

clack uses `fast-wrap-ansi`, a fork of chalk's `wrap-ansi` with the same three options. From the `wrap-ansi` readme (github.com/chalk/wrap-ansi, API): `hard` (default `false`) "will make it hard wrap at the column width" instead of letting long words extend past it. `wordWrap` (default `true`) splits at spaces, and `false` fills each column, splitting words. `trim` (default `true`) removes whitespace on all lines. Neither library has a hanging-indent or prefix option. The hanging indent is wrap first, then re-prefix continuation rows, which is what `wrapTextWithPrefix` does.

Reading `fast-wrap-ansi/lib/main.js`: input is normalised and split on `\r?\n` and each line is wrapped separately (lines 216-222), so a message with its own newlines keeps them. A word wider than `columns` under `hard` is split by cell count (lines 134-143), with a heuristic that moves the word to a fresh row when that yields fewer breaks (lines 136-140). When a break falls inside an SGR span the library closes the span before the `\n` and re-opens it after (lines 183-200), so continuation rows are self-contained. Widths come from `fast-string-width`, which handles fullwidth and zero-width characters, unlike `visualWidth`.

Run locally against the installed build:

- `hard: true, trim: false` at 37 cells on the counter line produced rows of 19, 40 (with the 3-cell gutter added back), and 36 cells: the long-word heuristic pushed the whole name to a fresh row rather than filling the first.
- With `trim: true` (the default) a message starting with two spaces lost its indent: `"  x y z"` at 4 became `"x y\nz"`. `trim: false` kept it. Any caller must pass `trim: false` or apply the indent after wrapping.
- A break inside a green span produced `ESC[32mbbb ESC[39m\nESC[32mccc ddd ESC[39m\n...`: closed before the newline, re-opened after.
- Six CJK characters wrapped at 12 cells into rows of 12, not 6, confirming 2-cell measurement.

The re-open lands at the start of the continuation row. If the indent spaces are inserted after the `\n` (as `wrapTextWithPrefix` does) they sit inside the re-opened span. That is invisible for foreground colour and dim, and would paint the indent for `inverse` or a background colour. macup's counter and stream lines use foreground and dim only.

`fast-wrap-ansi` is a transitive dependency and is not resolvable from `apps/cli` under pnpm's strict layout (`apps/cli/node_modules` holds only the direct dependencies). `@clack/core` is direct and pinned (`apps/cli/package.json`, `"@clack/core": "1.2.0"`), so `wrapTextWithPrefix` and `getColumns` are importable today.

### How comparable tools handle it

- `log-update` (sindresorhus, `index.js` on `main`) wraps every frame with `wrapAnsi(raw, width, { trim: false, hard: true, wordWrap: false })` (line 190), reads the width on each render (`getWidth`, line 9), and erases `previousLineCount` rows of the wrapped frame (lines 215, 241). Same strategy as clack, plus re-measuring per render.
- `ora` (`index.js` on `main`) does not insert newlines. It lets the terminal wrap and counts rows as `Math.ceil(stringWidth(line) / columns)` per logical line (lines 286-292), reading `stream.columns ?? 80` at render time (line 477). This works because of the pending-wrap rule: a line of exactly `columns` cells is one row, and `ceil` agrees.
- cargo (`src/util/progress.rs` on `master`) never wraps its progress line. The message "will be truncated with `…` if it does not fit on the terminal" (line 112), the line is redrawn with `\r` (lines 293-295), and the width is re-read from the shell on every update (`try_update_max_width`, lines 314-319).
- pnpm's default reporter (`pnpm11/cli/default-reporter/src/reporterForClient/reportLifecycleScripts.ts` on `main`) truncates its live-updating lines with `cli-truncate` at `process.stdout.columns ?? 80` (`reporterForClient/index.ts:84`, `cutLine` at lines 278-284) and prints streamed script output "in full (maxLength is Infinity)" (comment at line 280). That is the split macup already has: truncate what is redrawn, append what streams.

None of these adds a hanging indent to a status line. The hanging indent in the wild lives in prompt messages (clack) and help text (macup's own `formatColumns`).

## Options

### 1. Wrap the append-only lines in `ui/log.ts` (recommended if wrapping is wanted)

Give `counter`, `activity`, `success`, `error`, `info`, `warning`, `streamLine`, and `trace` a wrap step: measure the prefix's cell width, wrap the body at `columns - frameWidth - prefixWidth` with `hard: true, trim: false`, and join rows with `"\n" + " ".repeat(prefixWidth)`. `framed` then prefixes each row with the gutter. `columns` is `process.stdout.columns` read at call time (append-only output has no redraw to desynchronise, so per-call reads are the resize handling), falling back to no wrap when it is `undefined` (pipe, CI) or when colour is off, mirroring `useColor`.

The wrapper can be `@clack/core`'s `wrapTextWithPrefix` with a `{ columns: columns - frameWidth }` shim as `output` (it accepts any object with a numeric `columns`, `index.ts:87-92`) and a plain-space `prefix`, which sidesteps its `prefix.length` quirk. Or add `fast-wrap-ansi` as a direct dependency (already in the lockfile via clack) and call `wrapAnsi` from a new `wrapAnsiToWidth` in `ui/width.ts`. Extending `log.wrapText` instead would mean reimplementing ANSI-span tracking and a real width table, which `visualWidth` does not have.

Cost: one helper plus a call in each formatter, and tests that assert every row is at most `columns` cells at 40, 60, and 80. Failure modes left open: a name longer than `columns - indent` is split mid-token at an arbitrary character (the `hard` behaviour), and a frame that is 3 cells wide plus a 7-cell counter indent leaves 30 cells at 40 columns, so a narrow terminal produces many short rows. A floor (skip the hanging indent below some width, or fall back to wrap at column 0) keeps that readable. Because rows are appended, nothing breaks when the user resizes mid-run: rows already printed reflow or not as the emulator chooses, and the next row is measured fresh.

### 2. Also pre-wrap the spinner message

`withSpinner`'s `update` could wrap the message body itself, using the same helper at `columns - 3` (clack's `◒  ` frame is 3 cells) and hand clack a string with embedded newlines and indented continuation rows. clack's `wrapAnsi` preserves those newlines and counts the resulting rows for the clear (spinner.ts lines 107-116), so the redraw stays correct at the width the message was wrapped for. The loading dots are appended to the last row (line 158).

Failure modes left open: clack's captured `columns` (line 57) and macup's per-update read can disagree after a resize, and the clear then erases the wrong number of rows. Fixing that means either restarting the spinner on `'resize'` or replacing clack's spinner with one that re-reads the width per tick (as `log-update` and `ora` do). Given how short the spinner messages are (`Checking plugins… (3/9) Homebrew`), the value here is low.

### 3. Truncate instead of wrap

Clip the counter body with the existing `clipAnsiToWidth` at `columns - indent`, as the picker does and as cargo and pnpm do for their live lines. Cheapest, never produces extra rows, and keeps a one-row-per-package rhythm. It hides the tail of a long package name, which for `3/12 Updating <name>` is the part that identifies the package. Reasonable for the spinner, poor for the counter.

### 4. Leave it to the terminal (status quo)

Zero cost, correct under pipes and resizes, and the only cost is the aesthetic one the question raises: continuation rows start at column 0, outside the gutter and under the glyph.

## Open questions

- Which lines earn the wrap. The counter and completion lines carry macup's own text and are the visible case. Streamed subprocess lines are third-party output (brew download URLs, npm warnings) that today are printed verbatim after CR folding. Wrapping those with a 2-cell hang changes how a user greps a transcript, and pnpm chose to print streamed output in full.
- Whether `hard: true` splitting mid-name is acceptable, or whether a name should be split at `/` and `-` (neither library offers that, so it would be a pre-pass that inserts break opportunities).
- The floor: below what width the hanging indent should give way to a column-0 wrap or to no wrap.
- Whether `visualWidth` should be replaced by `fast-string-width` across `ui/` at the same time, so `formatColumns`, the picker, and any new wrapper measure the same way. `visualWidth` has no zero-width or emoji handling and `stripAnsi` does not strip OSC 8 hyperlinks.
