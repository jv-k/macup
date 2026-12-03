# Scripting surface

PRD goal G5: macup is scriptable, with `--json` output and stable exit codes for automation, cron, and CI. Machine-readable payloads stay clean on stdout while diagnostics go to stderr.

## Requirements

### JSON output

1. `macup outdated --json`, `macup <plugin> list --json`, `macup <plugin> install --json`, `macup <plugin> update --json` and `macup doctor --json` print pretty-printed JSON on stdout with no spinner or header bytes mixed in.
2. `--debug` trace output goes to stderr, so `macup --debug <plugin> list --json | jq` still parses.

### Exit codes

3. Exit 0 on success, including `--help`, `--version`, and empty results ("nothing tracked", "all up to date", cancelled confirmations).
4. Exit 1 on any failure: unknown top-level flag (`macup --bogus` errors instead of falling into the dashboard), usage errors, invalid config, failed saves, failed subprocesses, and every `MacupError`. `macup check` and `macup self-update --check` also exit 1, by design, when something is outdated.
5. Exit 130 on SIGINT: the handler trips a process-wide `AbortController` whose signal cancels in-flight subprocesses, then exits.

### Non-TTY behavior

6. Bare `macup` on a non-TTY stdin does not prompt: it prints a one-line hint and exits 0.
7. Interactive spinners and the TTY confirmation gate on `all install` / `all update` only engage when stdout is a TTY.

### Environment and aliases

8. `NO_COLOR` disables color; `MACUP_APPLIST` points at the applist for unattended runs (ADR 0044), with `MACUP_CONFIG` as the older spelling and `MACOS_UPDATETOOL_CONFIG` as the deprecated legacy form; `XDG_CONFIG_HOME` and `XDG_DATA_HOME` steer config and completion paths; `MACUP_LOG` names a subprocess log; `MACUP_PILLS` and `MACUP_RELEASES_URL` are documented in the environment-variables reference.
9. `macup version` is rewritten to `--version` at argv preprocessing. Only the first positional is rewritten, so `macup brew track version` keeps `version` as a package name. The other nouns (`config`, `cleanup`, `restore`, `undo`, `logo`, `plugins`, `install-completions`) are real subcommands (ADR 0029).
10. The `macup/meta` export (`docsMetadata()`) projects the registry, per-command flags, config schema, exit codes, and env vars into a JSON-serializable object consumed by the docs generator; the parts backed by live CLI data structures cannot drift, while the exit-code and env-var tables are maintained mirrors of the control flow in cli.ts.

11. `--log <path>` and `$MACUP_LOG` append one JSON-lines record per subprocess to a file: timestamp, command, redacted arguments, exit code, duration, stdout, and stderr (ADR 0045). The flag wins over the env var, `~` expands, relative paths resolve against cwd, and the file is kept 0600 (an existing looser log is tightened) and appended to across runs. Each record carries the writing process's pid, so runs sharing a file can be told apart. Each run opens with one `kind: "run"` record (version, redacted argv, resolved applist path), written before any subprocess so a run that fails early still leaves a line, and every subprocess record carries `kind: "exec"` (#124). `--debug` masks argv in its trace with the same `redactArgs` (#123). It is a side channel: terminal output is byte-identical with and without it, it composes with `--debug` and `--verbose` rather than replacing them, and a log path that cannot be written is reported once without failing the run.

## Source of truth

- apps/cli/src/cli.ts (SIGINT handler, exit paths, unknown-flag rejection)
- apps/cli/src/cli/argv.ts (alias rewriting, verbosity and value-flag extraction)
- apps/cli/src/exec/logging.ts (the log record, redaction, and the file sink)
- apps/cli/src/meta.ts (exit codes and env vars, single aggregation point)
- apps/cli/src/runtime.ts (color/TTY predicates)
- apps/cli/test/unit/commands/json-output.test.ts, apps/cli/test/unit/cli/argv.test.ts, apps/cli/test/unit/meta.test.ts
- apps/docs/content/docs/guides/scripting.mdx, apps/docs/content/docs/reference/exit-codes.mdx, apps/docs/content/docs/reference/environment-variables.mdx

## Out of scope

No stability promise for human-formatted text output; scripts should consume `--json` and exit codes.
