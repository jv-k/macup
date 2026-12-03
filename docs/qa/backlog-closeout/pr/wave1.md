Wave 1 of the backlog close-out plan (`PLAN.md`): hardening.

## What is in it

- #202 (PR #267): one `printMutationReport`, one table keyed by mode, one exported `refKey`.
- #181 (PR #274): a dry run emits the mutation report (ADR 0056).
- #200 (PR #278): no health spinner under `--dry-run`.
- #183 (PR #280): `update` carries the listed Xcode kind, and the `mas` calls go through `runMasAction`.
- #210 (PR #284): the docs quote the copy that the CLI prints now.
- #130 (PR #288): the JSDoc coverage test reaches `plugins/` and arrow functions.
- #237 (PR #292): the closer's counter sits at the header's column, with one `expectHangs` helper.
- #5 (PR #293): a tracked marker in `list --all`.

#123 is not in this branch. External PR #259 addresses it.

Closes #202
Closes #181
Closes #200
Closes #183
Closes #210
Closes #130
Closes #237
Closes #5

## Checks

`pnpm lint && pnpm typecheck && pnpm test` pass on the branch tip `997b47c`: 110 test files passed, 1486 tests passed, 8 skipped.

https://claude.ai/code/session_01H9P8oHnUmJujPsWU1Rb32e
