Wave 4 of the backlog close-out plan (`PLAN.md`): theme tokens, elevation, and the dashboard behind the hidden `--dashboard` flag.

## What is in it

- #248 (PR #283): theme tokens extracted from `ui/log.ts`, and the selectable theme set.
- #119 (PR #291): the operation-scoped elevation of ADR 0040, with `elevates` on the `system` plugin.
- #249, in six slices:
  - #260 (PR #301): the shell, the tab bar and the Bun render-test harness. The pass could not commit, so the close-out session committed its work, added one `@throws` tag and merged it after a green local gate. The kryso review stage did not run on this slice.
  - #261 (PR #304): state and the package table.
  - #262 (PR #297): the system information box and the doctor tab (was #253).
  - #263 (PR #308): verbs and live output.
  - #264 (PR #311): the search and track overlay.
  - #265 (PR #314): elevation in the dashboard, and the last acceptance check.

Closes #248
Closes #119
Closes #249
Closes #260
Closes #261
Closes #262
Closes #263
Closes #264
Closes #265

#246 stays open, because #250 (bare `macup` opens the dashboard) is not done.

## Checks

`pnpm lint && pnpm typecheck && pnpm test` pass on the branch tip `a8ef282`: vitest has 125 test files passed and 1555 tests passed, and the Bun render suite has 15 tests passed.

## Not done

`macup system update` has not run against a real pending update. That check needs a person.

## Notes for landing

- The branch does not contain #247 (PR #277). It edits `.github/workflows/release.yml` and `apps/cli/scripts/build-binary.ts`, so expect a conflict there with PR #277.
- The branch adds ADR 0070. Waves 1, 2 and 3 also number their ADRs from 0070. Renumber the ADR of whichever branch lands later, and run `pnpm adr:check`.

https://claude.ai/code/session_01H9P8oHnUmJujPsWU1Rb32e
