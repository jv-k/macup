Wave 2 of the backlog close-out plan (`PLAN.md`): init reconciliation and the entry point.

## What is in it

- #170 (PR #269): `init` compares brew names by identity, `--prune` keeps a tracked dependency, and `--dry-run --prune` names the entries.
- #150 (PR #279): `main(argv, deps)` is exported, and the regression tests run in-process.
- #256 (PR #286): `macup diff` reports drift in both directions and writes nothing.

Closes #170
Closes #150
Closes #256

## Checks

`pnpm lint && pnpm typecheck && pnpm test` pass on the branch tip `a83e664`: 110 test files passed, 1474 tests passed, 8 skipped.

https://claude.ai/code/session_01H9P8oHnUmJujPsWU1Rb32e
