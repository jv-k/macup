# ADR 0045: The subprocess log is JSON lines, written synchronously

> Status: accepted · Date: 2026-07-27 · Deciders: John Valai

## Context

`--log <path>` and `$MACUP_LOG` (#16) persist what macup actually ran: the command, its arguments, its exit code, how long it took, and its output. Three uses drive it, and they pull in slightly different directions. A scheduled launchd or cron run needs a record nobody was present to watch. An audit trail needs to answer "what touched this machine, when". A bug report needs to be pasteable and complete.

ADR 0010 already put every shell-out behind `ExecRunner`, so there is one seam to attach to and no question of where the hook goes. What was open: the on-disk format, when bytes reach the file, and what happens to secrets.

The output itself is the awkward part. Subprocess stdout is arbitrary, multi-line, and occasionally enormous, so any line-oriented plain-text format has to either escape it or indent it, and a reader then has to know which. Interleaving matters too: two macup processes can point `$MACUP_LOG` at the same file, which a scheduled run beside an interactive one makes ordinary rather than exotic.

## Decision

**JSON lines.** One object per completed subprocess: `ts`, `pid`, `cmd`, `args`, `exitCode`, `durationMs`, `stdout`, `stderr`. Multi-line output is a JSON string, so it needs no escaping convention of its own and a record is always exactly one line. `jq` reads it; `grep` still works on it.

**Written synchronously, appended, one write per record.** A log exists to outlive the run that produced it, and a buffered stream loses its tail exactly when the process dies, which is when the log matters most. One small append against a subprocess that took milliseconds at minimum is not a cost worth optimising. Append rather than truncate, because an audit trail that keeps only the most recent scheduled run is not an audit trail.

Interleaving between concurrent writers is mitigated, not solved. `O_APPEND` makes a single `write(2)` atomic on a local filesystem, so small records land whole, but Node loops on partial writes and a large record can still be split. Records carry a `pid` so a reader can attribute and de-interleave them, which is the property that actually matters; byte-level exclusion would need locking that is not worth it for a log.

**0600, and argv is redacted; output is not.** The file holds whole subprocess output, so it should not be readable by other accounts. `mode` on an append applies only at creation, so an existing log is `chmod`ed on first write rather than trusted: a log touched by hand under a 022 umask, or restored from a backup, would otherwise keep receiving output at 0644. macup redacts what it can reason about: names whose suffix marks them as credentials (`--token`, `--auth-token`, `npm_config_token`) in both spellings, and passwords in URL userinfo. Single-letter flags are left alone, since `-t` says nothing about what its value is. It does not attempt to redact stdout, because there is no way to tell a secret from ordinary output without either missing some or corrupting the log, and a log you cannot trust to be complete is worse than none. The file mode is the mitigation, and the docs say so.

**A side channel, composing rather than competing.** `--debug` and `--verbose` are alternative ways to show the same output on the terminal, so they exclude each other. This writes somewhere else entirely, so it layers on top of whichever is active. Terminal output is byte-identical with and without it. A sink that cannot be written reports once and the run continues: an unwritable log is a problem with the log, not with the update the user asked for.

## Alternatives

- **Plain text mirroring `--debug`.** Most readable at a glance, and the tracer's format already exists. Rejected: multi-line stdout forces an escaping or indentation convention, which makes the file ambiguous to parse and no longer reliably one-record-per-line. Readability is recoverable from JSON with one `jq` invocation; parseability is not recoverable from an ambiguous text format.
- **A streamed write via `fs.createWriteStream`.** Fewer syscalls. Rejected: it needs lifecycle management to flush on exit, and it loses buffered records on a crash or `SIGKILL`, which is the case the log is for.
- **Log per subprocess *chunk*, live.** Would show progress inside a long `brew upgrade`. Rejected for now as more machinery than the uses need; the record lands at completion and the duration field carries what a reader wanted from it.
- **Redact stdout as well.** Safer in theory. Rejected: the patterns that catch real secrets also catch version strings and paths, and a redacted-to-uselessness bug report defeats the point. Narrow redaction plus 0600 plus documentation is the honest trade.
- **Log rotation or a size cap.** Rejected as premature: the user names the path and owns the file, and a cap would silently discard the oldest records, which is the wrong default for an audit trail. Revisit if unbounded growth shows up in practice.

## Consequences

`jq` becomes the natural way to read the log (`jq -r 'select(.exitCode != 0)'` finds every failure), and casual reading costs one pipe. Records appear only at completion, so a log tailed during a long upgrade goes quiet mid-command; the duration field is the compensation.

`args` in the log is post-redaction, so it is not always a copy-pasteable reproduction of what ran. That is deliberate, and preferable to the file being unsafe to attach to an issue.

The record shape is now a compatibility surface: anything parsing the log depends on those field names. Adding fields is safe, renaming them is not.

What the log still does not carry: the macup version, the macup invocation itself, and any failure that happens before the first subprocess. A run that dies on a bad applist or a usage error leaves an empty log, which is the least helpful moment for it to be empty. Worth adding, and out of scope here.

## Amendment: a run record, a `kind` field, and a redacted trace (2026-12-03, #123, #124)

The last paragraph above left the log without the macup version, the invocation, or any line for a run that fails before its first subprocess. Separately, `--debug` printed the argv this ADR masks in the log, so the two surfaces disagreed about whether argv is sensitive, and `--debug 2> trace.txt` is the usual way a trace reaches an issue.

**Each run opens with one run record.** It is written once at start-up, before any subprocess and before anything that can fail on a usage error or a bad applist, so a run that dies early still leaves a line:

```json
{"ts":"…","pid":4242,"kind":"run","version":"1.0.0","argv":["all","update"],"applist":"/Users/x/.config/macup/applist.yaml"}
```

It carries the resolved applist path, whether or not the file exists, because "which applist did that run read" is the first question about a run that failed on one. Its `argv` is the user's arguments as typed, through the same `redactArgs` as a subprocess's `args`. It shares the `pid` of the run's subprocess records, which is what ties them together.

**Every record gains a `kind` discriminator:** `"run"` for the run record, `"exec"` for a subprocess record. The subprocess record's other fields are unchanged. Adding a field is compatible under the rule above, and renaming one is not, so the discriminator is new rather than a rename of anything a reader already parses.

**There is no closing record.** It cannot be written on `SIGKILL`, so its absence would mean nothing, and a reader that relied on it would misread every killed run.

**`--debug` masks argv with the same `redactArgs`.** The trace header shows the command and its other arguments, with credential-shaped values replaced by `***`. The inner runner still receives the real arguments. `redactArgs` keeps its one definition in `exec/logging.ts`, and the tracer imports it.

The run record and the subprocess records share one guarded sink, so an unwritable log is still reported once per run rather than once per kind of record.

Alternatives considered for the amendment:

- A closing record with the exit code. Rejected for the reason above: absent on `SIGKILL`, so a missing one says nothing.
- A distinct record shape with no discriminator, told apart by which fields it has. Rejected: every reader would infer the kind from the presence of `cmd` or `version`, which breaks the first time either shape gains a field the other has.
- Redact once at the `ExecRunner` boundary so every decorator sees masked argv. Rejected: the base runner needs the real arguments to execute, so the masking has to live in the decorators either way.

Consequence: a `jq` filter over the log that assumed every line is a subprocess (`select(.exitCode != 0)`) now matches the run record too, and has to add `select(.kind != "run")`. The documented recipes do. `.kind != "run"` rather than `.kind == "exec"` keeps the filters working on a log that predates the field.
