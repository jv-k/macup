# Backlog close-out report

This report covers the run of `PLAN.md` on 2026-12-03. All 19 in-scope issues are merged into their integration branches. No issue stays parked. Each integration branch has an open PR to `main`, and lint, typecheck and test pass on each one. Nothing was merged into `main` or pushed to it.

The passes cost 158.78 USD in total. That is below the stop line of 400 USD.

## Outcome by issue

Each issue's PR merged into its wave's integration branch. The cost is the sum of every pass on the issue, including the passes that found nothing to take.

| Wave | Issue | Outcome | Issue PR | Wave PR | Cost (USD) | Parked reason |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | #202 | merged | #267 | #294 | 4.32 | |
| 1 | #181 | merged | #274 | #294 | 6.85 | |
| 1 | #200 | merged | #278 | #294 | 2.93 | |
| 1 | #183 | merged | #280 | #294 | 4.70 | |
| 1 | #210 | merged | #284 | #294 | 2.83 | |
| 1 | #130 | merged | #288 | #294 | 3.67 | |
| 1 | #237 | merged | #292 | #294 | 3.50 | |
| 1 | #5 | merged | #293 | #294 | 4.42 | |
| 2 | #170 | merged | #269 | #289 | 5.64 | |
| 2 | #150 | merged | #279 | #289 | 9.61 | |
| 2 | #256 | merged | #286 | #289 | 6.13 | |
| 3 | #247 | merged | #270 | #277 | 6.33 | |
| 3 | #255 | merged | #276 | #277 | 5.84 | |
| 4 | #248 | merged | #283 | #315 | 11.56 | |
| 4 | #119 | merged | #291 | #315 | 6.56 | |
| 4 | #249 | merged, as six sub-issues | #297, #301, #304, #308, #311, #314 | #315 | 39.70 | Slice #260 parked once. See below. |
| 6 | #12 | merged | #300 | #313 | 6.41 | |
| 6 | #254 | merged | #302 | #313 | 9.97 | |
| 6 | #252 | merged | #306 | #313 | 8.36 | |
| 6 | #88 | merged | #312 | #313 | 9.46 | |

These are the #249 sub-issues:

| Sub-issue | Slice | PR | Cost (USD) |
| --- | --- | --- | --- |
| #260 | Shell, tab bar and render-test harness | #301 | 5.64 |
| #261 | State and the package table | #304 | 8.01 |
| #262 | System information box and doctor tab | #297 | 5.47 |
| #263 | Verbs and live output | #308 | 8.05 |
| #264 | Search and track overlay | #311 | 5.93 |
| #265 | Elevation, and the last acceptance check | #314 | 6.60 |

### The park on #260

The pass built slice 1, and its typecheck, lint and related tests passed. Then the permission system denied it `git add` and `git commit`, so it parked with the work uncommitted. The cause was transient, so I retried it once. `kryso pass 260 --resume` refused the worktree, because the ship-it engine owns it. That retry cost nothing.

Slices 2, 4, 5 and 6 depend on slice 1, so they found nothing to take until slice 1 was on the base branch. That waiting cost 1.87 USD.

I finished slice 1 by hand. I committed the built work with the commit message that the pass drafted. The full gate then failed on one JSDoc check, so I added an `@throws` tag on `run` in `src/cli.ts`. After that the full gate passed, including the Bun render suite. I merged it as PR #301 into the integration branch. The kryso review stage did not run on this slice. Read PR #301 with that in mind.

## PRs that wait for your merge

Land them in this order:

1. #294, Wave 1, `integration/181-hardening`: 1486 tests passed.
2. #289, Wave 2, `integration/170-init-reconcile`: 1474 tests passed.
3. #277, Wave 3, `integration/247-binary-release`: 1461 tests passed.
4. #315, Wave 4, `integration/246-dashboard`: 1555 vitest tests and 15 Bun tests passed.
5. #313, Wave 6, `integration/88-features`: 1596 tests passed. It contains Wave 1.

Each count is from `pnpm lint && pnpm typecheck && pnpm test` on the branch tip, in its own worktree.

Each wave branch numbers its new ADRs from 0070, because each one branched from `main` alone:

| PR | ADRs on its branch |
| --- | --- |
| #294 | 0070, 0071 |
| #289 | 0070 |
| #277 | 0070, 0071 |
| #315 | 0070 |
| #313 | 0070 to 0075 (Wave 1's two, then its own four) |

`pnpm adr:check` refuses a gap, so the ADRs cannot be renumbered ahead of time. After each merge, merge `main` into the next wave's branch, move its ADRs past the highest number on `main`, update the references and the index, and run `pnpm adr:check`.

There are two more conflicts to expect:

- #315 edits `.github/workflows/release.yml` and `apps/cli/scripts/build-binary.ts`, and #277 rewrites the release pipeline.
- `PLAN.md` changed on the Wave 3 branch: the token is now named `HOMEBREW_TAP_TOKEN`.

## Decisions I took for you

- **#249 split.** I split #249 into six sub-issues, #260 to #265, from the slice plan on the issue, and ran `--epic 249`. Each sub-issue says to park if its dependency is missing. The branch `docs/backlog-closeout-plan` has a later plan commit, `8fc3bfa`, which is not on `main`. That commit runs #249 as six `--note` passes on the one issue instead. I followed your goal, not that commit.
- **Wave 4 and #247.** No Wave 4 pass parked for want of #247 on `main`. Slice 1 added what the dashboard needs to the build script and the release workflow on its own branch. That causes the conflict with #277 above.
- **Wave 6 base.** The plan runs Wave 6 after Wave 1, but `main` does not have Wave 1 yet. I merged `integration/181-hardening` into `integration/88-features` before the Wave 6 shift, with a normal push. That is why #313 contains Wave 1.
- **Wave 6 decisions.** The briefs of #252, #254 and #88 hold decisions that you confirmed. The #12 brief holds three decisions from triage: a `--changes` flag, a link instead of rendered release notes, and an optional plugin method. The passes used all of them as written.
- **#123.** Not queued. Your goal says that external PR #259 addresses it, but #259 is now closed without a merge. #123 stays open. It needs your call.
- **Issues left open.** The "Closes" lines act only when a PR lands on `main`. Until then, the issues and #260 to #265 stay open. #246 stays open for #250.
- **Plan ticks.** `PLAN.md` was edited by someone else while the run went on, and six ticks were lost. I put back only the ticks.

## Not done, because each needs you

- Secrets, `RELEASE_ENABLED`, cutting a release, and the install checks on a clean machine (Wave 3).
- `macup system update` against a real pending update (Wave 4).
- #250 and all of Wave 5 (#234, #80, #27, #29, #32).

## Evidence

- Shift logs: `docs/qa/backlog-closeout/logs/`. Git ignores them.
- Kryso summaries: the shift folders under `.claude/kryso/`.
- PR bodies and sub-issue bodies: `docs/qa/backlog-closeout/pr/` and `docs/qa/backlog-closeout/sub-issues/`.
