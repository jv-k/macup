Wave 6 of the backlog close-out plan (`PLAN.md`): features.

This branch contains Wave 1 (`integration/181-hardening`, PR #294), because the plan runs Wave 6 after Wave 1. Land #294 first. This PR then shows only the Wave 6 changes.

## What is in it

- #12 (PR #300): `outdated --changes` shows a release-notes link for each outdated package, through an optional plugin lookup.
- #254 (PR #302): a cask or App Store update is deferred while its app is open, with the new outcome `deferred`. `--no-defer` offers to quit the open apps.
- #252 (PR #306): `macup undo --run` reinstalls the versions recorded before the last update run, for npm, pnpm and pip.
- #88 (PR #312): `macup schedule install|remove|status` with a launchd agent, a log and a notification. `all update` and `all install` take `--yes`.

Closes #12
Closes #254
Closes #252
Closes #88

## Checks

`pnpm lint && pnpm typecheck && pnpm test` pass on the branch tip `9c17d05`: 121 test files passed, 1596 tests passed, 8 skipped.

## Note for landing

This branch adds ADRs 0072 to 0075 after the Wave 1 ADRs 0070 and 0071. Wave 2, Wave 3 and Wave 4 also number their ADRs from 0070. Renumber the ADRs of whichever branch lands later, and run `pnpm adr:check`.

https://claude.ai/code/session_01H9P8oHnUmJujPsWU1Rb32e
