# Architecture deepening plan

Derived from epic #427, the architecture review of 2026-12-04, the 17 issues open on 2026-12-04, and epic #444, the owner's Dashboard review of the same day. Each issue body holds its decisions, its PR slices and its full acceptance list. This plan sets the order and names the gates between the steps.

## How it runs

Two short shifts on `main` came first. Each epic then ran on its own integration branch, and so did the last six follow-ups. The triage shift of 2026-12-06 runs on `main`. Each pass builds one issue in a worktree, reviews it, and merges it through its own PR. The integration branch merges to `main` when CI is green.

- Run each `kryso shift` with `--dry-run` first. It prints the queue and the caps, and it spends nothing.
- The GitHub blockers are set: #434 waits for #431, #435 for #430, #438 for #432 and #428, and #439 for #435. Under `--sweeps`, a blocked issue waits for its blocker.
- Most epic issues have three or four PRs. The budget below is per pass, so a pass can finish a multi-PR issue.
- An issue in a queue must be unassigned and have no open blocker. Each new ADR takes the next free number when it lands, and `pnpm adr:check` gates it.

## Before the epic

- [x] You: read the recommended decisions in #425 (parts 2, 4, 5 and 6). Correct them in the issue, then change its label from `needs-triage` to `ready-for-agent`.
- [x] You: choose a direction for #429: host paths by identity, bundle pins by identity only, or leave it. Write the choice in the issue.
- [x] #428: one `completionScript` entry point, so every completion script offers `all`. It ships before the first release.
  Files: `apps/cli/src/completions/index.ts` (new), `apps/cli/src/commands/completions.ts`, `apps/cli/src/commands/install-completions.ts`, `apps/cli/src/commands/shell.ts`, `docs/adr/0053-*.md`.
  Done when `macup completions <shell>` and `macup install-completions <shell>` give the same script for each shell, and it offers `all`.
- [x] #425: six follow-up fixes. Parts 3 and 4 change the flag checks in `from-manifest.ts`, which #437 rewrites, so this runs before the epic.
  Files: as each part names.
  Done when each part is built or closed in the PR with a reason.

```sh
kryso shift --issues "428 425"
```

## Release

- [ ] You: #319. Turn on the release pipeline and cut the first release. It needs #428 on `main`.
- [ ] You: #290. Check `system` install and update elevation on real hardware.

## Epic #427

```sh
kryso shift --epic 427 --sweeps 6 --budget 60 --base "$(kryso integration 427 deepening)"
```

- [x] #430: one Backend batch (`runBatch`), so a failed listing after the batch keeps the report.
  Files: `apps/cli/src/plugins/operations.ts`, a new plugin-layer run-data file, `src/commands/mutation-report.ts`, `from-manifest.ts`, `composite.ts`, `composite-mutate.ts`, `src/dashboard/session.ts`, `src/bundles/{install,update,backout}.ts`.
  Done when `macup <plugin> install|update` prints its report and exits 1 when the listing after the batch fails, and no file under `src/plugins/` imports from `src/commands/`.
- [x] #431: one Bundle package module for every bundle surface. Four PRs, in order.
  Files: `src/bundles/package.ts` (new), `src/plugins/subtype-table.ts`, `src/bundles/*.ts`, `src/dashboard/bundles.ts`, `src/commands/doctor/checks/bundles.ts`, a new ADR, ADRs 0041, 0049 and 0080.
  Done when the BUNDLES tab, the `bundle install` preview and `macup brew update` agree on every bundle pin, and only `subtype-table.ts` reads `configKeys` or `subtypes`.
- [x] #429: the host matches a tracked package by Package identity, in the direction you chose. It is not a sub-issue, so the epic shift does not pick it up. Queue it on the integration branch after #431 PR 4 merges, because an App Store match by id needs the id in state records.
  Files: as the chosen direction needs, and an amendment to ADR 0074 if the host rule changes.
  Done when each case in the issue's "Finding" has a test that fails before the fix and passes after it.

```sh
kryso shift --issues "429" --base integration/427-deepening
```
- [x] #432: one surface entry and one run body for every command noun.
  Files: `src/cli/surface.ts`, `src/commands/nouns.ts` (new), the 16 noun modules in `src/commands/`, `src/cli/main.ts`, `src/cli/types.ts`, ADRs 0029 and 0059.
  Done when `macup <noun> --help` prints the surface's description for every dispatched noun, `macup logo 0.5` works, and a missing noun factory fails `pnpm typecheck`.
- [x] #433: one Drift module, so `init` and `diff` compare one tracked set by claim. Three PRs.
  Files: `src/plugins/drift.ts` (new), `src/bundles/tracked-store.ts`, `src/commands/{init,init-scaffold,diff}.ts`, a new ADR, ADR 0047.
  Done when bare `init` adds no name that an adopted bundle claims, and `diff` names `macup bundle update <ref>` for a bundle-only name.
- [x] #434: one adopted set, opened once per run. Four PRs. Rebase onto #433, which edits `tracked-store.ts` and `diff.ts`.
  Files: `src/bundles/{adopted,machine,state,install,backout,update,diff}.ts`, `src/config/store.ts`, `src/dashboard/{open.tsx,session.ts,app.tsx,bundles.ts}`, `src/commands/doctor/*`, `src/commands/bundle-diff.ts`, a new ADR.
  Done when a bundle verb on the Dashboard updates the ALL tab, and `macup bundle diff` on a Dangling bundle shows its Last-known set.
- [x] #435: one Install run and Update run for every surface.
  Files: `src/plugins/run.ts` (new), `from-manifest.ts`, `composite.ts`, `composite-mutate.ts` (deleted), `src/dashboard/{session.ts,open.tsx}`, `src/bundles/update.ts`, a new ADR, ADRs 0063, 0077 and 0078.
  Done when every surface starts installs and updates through `run.ts`, and each run rule has one case in `test/integration/plugins/run.test.ts`.
- [x] #436: the print seam owns stdout under `--json`, with one JSON document per run. Three PRs.
  Files: `src/ui/log.ts`, `src/ui/prompt.ts`, `bootstrap.ts`, `spinner.ts`, every `--json` verb module, `test/integration/json-owns-stdout.test.ts` (new).
  Done when `git grep -E 'routeOutput|printHuman|function printer' -- apps/cli/src` finds nothing, and the invariant test has a scene for every `--json` verb.
- [x] #437: each plugin verb declares its Subtype default, and one module reads its command line. Two PRs.
  Files: `src/cli/surface.ts`, `src/commands/verb-args.ts` (new), `src/commands/subtype.ts` (deleted), `from-manifest.ts`, `bundle-act.ts`, `src/cli/help.ts`.
  Done when the new tests replace `test/unit/subtype-from-args.test.ts`, and no regression test is deleted.
- [x] #438: one completion model behind the three shell renderers. It builds on #428 and #432.
  Files: `src/completions/model.ts` (new), `zsh.ts`, `bash.ts`, `fish.ts`, `index.ts`, `docs/TESTING_STRATEGY.md`, a new ADR.
  Done when the renderers hold only shell syntax, lookup helpers and escaping, and no description text changed.
- [x] #439: one key map for the Dashboard keys, the hint line and the help. Three PRs. It builds on #435.
  Files: `src/dashboard/keymap.ts` (new), `app.tsx`, `help.tsx`, `bundles-view.tsx`, `overlay.tsx`, `search.ts`, the gallery and hints snapshots, a new ADR.
  Done when `keymap.ts` is the one place a key, its hint and its help row are written, and no hint names a key that does nothing in its mode.
- [x] Merge `integration/427-deepening` into `main`, then close #427. Done in #495.

## After the epic

- [x] #426: four cleanup parts. Part 4 asks that no module under `src/bundles/` imports from `src/commands/`. #430 moves the run data types down, so check whether part 4 is already met, and close it with a reason if it is.
  Files: as each part names.
  Done when each part is built or closed in the PR with a reason.

- [x] #441 and #442: two follow-ups that the #425 review filed. Triage them first. #442 asks that the `MacupError` line prints through a `src/ui/` helper, which #436 may already do. #441 needs one store write for a whole Dashboard untrack, or a rollback.
  Files: `apps/cli/src/dashboard/session.ts`, `apps/cli/src/cli/error-boundary.ts`.
  Done when each issue is built or closed with a reason.
- [x] #454, #460, #461, #464, #466, #468, #471, #473, #475, #479, #480, #484, #485, #486, #487, #489 and #491: follow-ups that the epic passes filed. #450, #453 and #457 merged into others at triage. Triage the newest ones first.
  Files: as each issue names.
  Done when each issue is built or closed with a reason.

```sh
kryso shift --issues "468 487 473 442 460 464 475 484 479 489 461 466 485 480 441 426 486 491 454 471" --sweeps 2 --budget 60
```

All 20 are merged to `main` and closed (2026-12-06). 14 of them merged directly (#442, #460, #461, #464, #466, #468, #473, #475, #479, #480, #484, #485, #487, #489). They parked at the `main` merge gate and a script merged them. The other six (#426, #441, #454, #471, #486, #491) ran on an integration branch, so each pass merged its own PR (owner, 2026-12-05), and #546 merged that branch:

```sh
kryso shift --issues "441 426 486 491 454 471" --sweeps 2 --budget 60 --timeout 10800 --base integration/427-followups
```

- [x] Merge `integration/427-followups` into `main` when the six are in (PR #546, merged 2026-12-06). #441 and #486 change the Dashboard, so whichever of this branch and `integration/444-dashboard-polish-2` merges second takes the conflicts.
  Done when the PR is merged, and each of the six issues is closed.
## Epic #444

- [x] Merge `main` into `integration/444-dashboard-polish-2` in its own PR, after shift 2 ends and before shift 3 starts, so #558 builds its key map on the resolved file. PR #577 (2026-12-06). It folds the install preview's Enter into the one `enter` help row.
  Done when the PR is merged, and lint, typecheck, vitest and the Dashboard's `bun test` pass on the branch.

- [x] #445: cards in place of the outer frame, better spacing, a clear tab bar, a `Tracked` and `All installed` control, a visible way to track from the full list, scrollbars and mouse input.
  Files: `apps/cli/src/dashboard/*.tsx`, `layout.ts`, `scroll.ts`, `tabs.ts`, `keymap.ts`, `src/ui/theme.ts`, the gallery snapshots, an amendment to ADR 0064.
  Done when the gallery shows cards, the new tab bar, the section control and scroll tracks, and render tests cover each mouse action.
- [x] #446: doctor, system info and the first load in floating windows, the DOCTOR tab removed, and a new default colour scheme.
  Files: `apps/cli/src/dashboard/{doctor,overlay,app,tabs}.tsx`, a new floating-window component, `src/ui/theme.ts`, the theme docs page, an amendment to ADR 0064.
  Done when the tab bar has no DOCTOR tab, each window opens and closes by key and by mouse, and a test checks the contrast of the new theme.
- [x] #535, #536 and #543: the #445 criteria that #532 left unmet (Alt caps, theme cycling, the version tag, the loading counter, the gallery critique; floating menus; the bottom bar and the last scroll tracks). #533 and #534 hold the rest and wait for #446's windows. All five are children of #444, and #447 waits for them (2026-12-06).
  Done when each is merged into `integration/444-dashboard-polish-2` and closed.
- [x] #547, #548 and #551: the #446 criteria that #549 left unmet (the top bar buttons at small sizes, the Update window's counter, the 256-colour fallback on the command line). Children of #444; #447 waits for them (2026-12-06).
  Done when each is merged into `integration/444-dashboard-polish-2` and closed.
- [x] #558: typing filters at once, and every shortcut moves to Alt (owner, 2026-12-06). After #535.
  Done when it is merged into `integration/444-dashboard-polish-2` and closed.
- [x] #560: a divider between the Selected card's top and bottom rows (owner, 2026-12-06).
  Done when it is merged into `integration/444-dashboard-polish-2` and closed.
- [x] #555 (the `I` Info hint, after #497 and #558) and #556 (the pointed pills), from #543. #447 waits for them.
  Done when each is merged into `integration/444-dashboard-polish-2` and closed.
- [x] `--help` heads with the macup wordmark and the version, without the Apple (owner, 2026-12-06): PR #559 into the epic branch.
- [x] The loading card draws the wordmark and version above the Apple (owner, 2026-12-06): PR #563 into the epic branch.
- Design changes from 2026-12-06 on go to the epic branch, not the prototype. The prototype (`prototype/dashboard-polish`, 1583e42) was the spec until the design settled, and it stays as it is.
- [x] #564 (Star on GitHub in About, #445 Round 16), #565 (`X / Y` line counter and step headings, Round 7, after #548), #566 (the wider Info sidebar, Round 10, after #497) and #568 (three "backend" strings, Round 6, after #497): owner decisions that the builds lost, found by an audit on 2026-12-06. #447 waits for them.
  Done when each is merged into `integration/444-dashboard-polish-2` and closed.
- [x] You: decide #567. Decided 2026-12-06: add an optional detail field to the doctor report, and rename Config to Applist with a Cache group.
- [x] #567: the Doctor window's detail line and group names, as decided. #447 waits for it.
  Done when it is merged into `integration/444-dashboard-polish-2` and closed.
- [x] You: decide #561. Decided 2026-12-06: Info shows the selected package of an open bundle (the button hides on the bundle list), and the highlighted result in search.
- [x] #561: Info on the Bundles tab and in search, as decided. #447 waits for it.
  Done when it is merged into `integration/444-dashboard-polish-2` and closed.
- [x] You: decide what to do with the 79 files changed but never committed in the prototype worktree on 2026-12-05. Decided 2026-12-06: port them. The patch is `docs/qa/plan-444/prototype-rename.patch`.
- [x] #569: port the "backend" to "plugin" wording and the new product description to the epic branch. #447 waits for it.
  Done when it is merged into `integration/444-dashboard-polish-2` and closed.
- [x] A third epic shift for the issues filed after shift 2 started (#547, #548, #551, #555, #556, #558, #560, #561, #564, #565, #566, #567, #568, #569), any that shift 2 leaves open, then #447. A shift admits only the issues open when it starts.
  ```sh
  kryso shift --epic 444 --sweeps 5 --budget 60 --timeout 10800 --base integration/444-dashboard-polish-2
  ```
- [x] #497: the Info sidebar and the plugin `info` verb. Built in #562. The owner asked (2026-12-06) for two more parts, done here rather than as new issues: the sidebar under every theme in the gallery (PR #575), and the command shown before it runs, overturning that part of ADR 0094 (PR #576). Close #497 when both merge.
- [x] #533 (the top bar's pill and buttons, #571) and #534 (Reinstall and Uninstall in the Actions menu, #574). Reinstall stays on current rows only (owner, 2026-12-06).
  Done when each is merged into `integration/444-dashboard-polish-2` and closed.
- [x] #447: the final review pass against lazygit, k9s and gitui, the UX flows end to end, and the docs screenshots.
  Files: the gallery suite, the docs site's Dashboard page.
  Done when the PR's review table has a fix or a reason for every row, and `pnpm deslop:outputs` and the docs-visual job pass.
- [x] Merge `integration/444-dashboard-polish-2` into `main`, then close #444. PR #605. Shift 3 ended 13:00 UTC on 2026-12-06 with 15 passes shipped; #556 was already done by #533, and #558's last item was the untracked tour tape. #447 closed with #603 (the docs screenshots, rendered by `screenshots.yml` on `main` after the merge) left under #444.
- [x] #603: run `screenshots.yml` on `main` after #605 merges, check the Dashboard gif and still, then close #603 and #444. The first run (2026-12-06) drew only the loading card: vhs sends Alt as a plain letter, and the tape waited a fixed 3 s. PR #606 drives the keys through tmux and waits for the update; rerun the workflow after it merges. #607 ended the tape on a pause, and #608 kept the fake brew first on PATH; the run after #608 (5e38e54) is right. #603 and #444 closed 2026-12-06.
  Done when the PR is merged, and no child of #444 is open.
- [x] Record the new Dashboard on `main` as a video, then send it to the owner (asked 2026-12-05). Sent 2026-12-06: `docs/qa/dashboard-video/dashboard-tour.mp4`, driven through tmux by `drive.sh`.
  Files: `docs/qa/dashboard-video/dashboard-tour.tape`, `drive.sh`, the `.mp4` and `.gif` beside them. The video shows the loading card, the typed filter, `alt+a`, the Actions menu, the Doctor window, an update of git and jq, a recheck and the report. It leaves out the Info sidebar (the fake brew cannot answer `brew info`) and the help (vhs cannot send `alt+?`).
  Done when the video shows the #444 design and the owner has it.

## Owner asks on 2026-12-06, outside the epics

- [x] Bare `pnpm --filter macup dev` opens the Dashboard under Bun, and the Node error names Bun (#554, merged to `main`).
- [x] The kryso bug behind the stale `review-ready` rows is filed as krysoworks/kryso#741.

## Triage of the follow-ups

- [x] Triage the follow-ups that the passes filed on 2026-12-05 and 2026-12-06 (37 issues). Done 2026-12-06 with the owner: verdicts in `docs/qa/triage-followups/verdicts.md`. Closed #514, #527, #529, #538, #579, #592 and #593. The owner decided #537 (document, no move), #595 (keep "backend" in code) and #598 (show `alt+I Info` in search).
- [x] You: decide #509 and #525. Decided 2026-12-07. #525: an unmatched label pin cancels nothing (PR #671, ADR 0074 amended, merged). #509: the five answers are in its comment; it splits into #672 (starter bundles), #673 (the wizard) and #674 (`macup setup` and docs), blocked in that order.
- [x] #672, #673 and #674, one shift each on `main`, each green PR merged before the next starts (`.scratch/509/serial.sh`, log `docs/qa/triage-followups/shift-509.log`). Then triage any follow-ups.
  Done when the three are merged and #509 is closed.
- [x] #677: a Refresh button in the Dashboard's top bar that checks for updates or rescans for new packages (owner, 2026-12-07). It needs #673's scan step, so it builds after the #509 slices, with the same script.
  Done when it is merged and closed.
  Done 2026-12-07: #672 (#676), #673 (#678), #674 (#679, committed and reviewed by hand after the pass's commit was refused) and #677 (#680) merged; #509 closed. Follow-ups: #681 and #682 (refactors, building in order), and #675 (owner: do the BUNDLES tab's starter bundles show before they are adopted).
- [x] #681 then #682 (log `shift-7.log`), each green PR merged. You: decide #675.
  Done 2026-12-07: #681 (#684), #682 (#685) and #675 (#688, starters show on BUNDLES) merged.
- [x] #683 then #686 (log `shift-509.log`), each green PR merged. #687 folds into the layout H build.
  Done 2026-12-07: #683 (#689) and #686 (#692) merged. Their follow-ups #690 and #691 closed as won't fix (owner). The follow-up loop is finished.
- [x] Prototype on `prototype/plugin-controls` (owner, 2026-12-07): eight layouts for the plugin view's controls, the tabs and the top bar; H (folder tabs, breadcrumb bar, view card inside) is the current pick. Build the chosen one properly in a PR when the owner settles it. Settled on H (owner, 2026-12-10). The Actions buttons use the `risk` colour scheme (owner, 2026-12-10, from docs/qa/layout-h-buttons/buttons.png). Build it after #696 merges. Built as #710 in six PRs, #712 to #720 (2026-12-11). The worktree and the local branch were removed on 2026-12-11. `prototype/plugin-controls` stays on origin, because its 45 commits are not in `main`.
  Owner, 2026-12-08: still designing. Do not start the real build until the owner says layout H is final. Design changes go on the prototype branch.
  2026-12-08: `main` merged into the branch (b1625f0d), so it holds the stand-alone bundles of #693 and #699.
  Owner, 2026-12-08: layout H has no Selected card. Its Actions buttons are one row with no card, under both columns when the Info card or the bundle card is docked: the list's buttons (Rescan, Update all) sit under the list, and the subject's buttons (Install bundle and Back out, or Track and Update) sit under the side card. The side card ends level with the list card.
  Not committed, in the branch's worktree: that row (`apps/cli/src/dashboard/app.tsx`, `tab-bar.tsx`), and four colour schemes for its buttons to choose from, picked by `MACUP_ACTION_COLORS` (`mixed`, `quiet`, `primary`, `risk`). Frames are in `docs/qa/info-columns/` there. You: pick a scheme, then the others and the variable come out.
  The Dashboard's `bun test` fails in 19 of 20 files on the branch, and `hints.test.tsx` hangs, because the tests still draw `main`'s layout. The real build rewrites them.
- [x] The "Update macup" button in the top bar (ADR 0098, commit de57a5d0) is on `prototype/plugin-controls` only. It is not prototype work, so it needs its own PR to `main`, or it lands with the layout H build. Landed in #703 against main's top bar.
  Files: `apps/cli/src/dashboard/self-update.ts`, `session.ts`, `tab-bar.tsx`, `apps/cli/test-dashboard/self-update.test.tsx`, `apps/cli/test/unit/dashboard/self-update.test.ts`, `docs/adr/0098-*.md`.
  Done when the button and ADR 0098 are on `main`.
- [x] The triage shift over the 29 ready issues (#499, #500, #501, #502, #504, #507, #508, #510, #515, #516, #518, #521, #522, #530, #537, #541, #552, #570, #572, #573, #581, #582, #584, #586, #588, #595, #597, #598, #601), base `main`, log `docs/qa/triage-followups/shift.log`. The merge watcher merges each green PR and closes its issue.
  Order: #501 before #502, #510 before #508, #530 before #572 and #581 before #582, as GitHub blockers. #570 is a #533 review finding that was already `ready-for-agent`. Passes park at the `main` merge gate; `docs/qa/plan-427/shifts/merge-parked.sh` merges each green PR and closes its issue (log `docs/qa/triage-followups/merges.log`). A PR that conflicts with one merged before it is rebased by hand.
  ```sh
  kryso shift --issues "499 500 501 502 504 507 510 508 515 516 518 521 522 530 572 537 541 552 573 581 582 584 586 588 595 597 598 601 570" --sweeps 2 --budget 60 --timeout 43200 --base main
  ```
  2026-12-06: the first run merged #499 (#609) and #500 (#610), then stopped at 17:41 UTC on a DNS outage ("Can't reach the API server (ENOTFOUND)"). #501's pass parked on the outage and on load-sensitive completion timing tests; `kryso pass 501 --resume` refuses a ship-it engine's worktree, so its two commits were rebased onto `main`, checked by hand (lint, typecheck, vitest) and opened as PR #611. #502 waits on it; the shift's second sweep can take #502 once #501 closes. The shift restarted over the other 27 issues; the watcher runs with `merge-parked.sh docs/qa/triage-followups/shift.log 2`. Remove the merged #499 and #500 worktrees at the end.
  Done 2026-12-07 00:46 UTC: all 29 merged and closed (PRs #609 to #651; #651 merged by hand after the shift ended). The 28 pass worktrees and their branches were removed. The passes filed 14 follow-ups: #612, #614, #616, #623, #624, #625, #626, #627, #632, #634, #639, #645, #647 and #650.
- [x] Triage the 14 follow-ups from the triage shift (2026-12-07, owner approved; table in `verdicts.md`). Closed #616, #627 and #634 as won't fix and #639 as answered by #595.
- [x] The second triage shift over the 10 ready issues (#612, #614, #623, #624, #625, #626, #632, #645, #647, #650), base `main`, log `docs/qa/triage-followups/shift-2.log`, watcher log `merges-2.log`. #623 runs before #624, and #624 before #645.
  ```sh
  kryso shift --issues "612 614 623 624 645 625 626 632 647 650" --sweeps 3 --budget 60 --timeout 43200 --base main
  ```
  Then remove the merged worktrees, and triage any follow-ups these passes file.
  2026-12-07 08:59 UTC: 9 merged and closed (PRs #652 to #664; #664 merged by hand after the shift ended). #645 waited on #624, so it runs alone (log `shift-3.log`). The passes filed #657, #659, #661 and #663, which a read-only triage is checking.
- [x] Triage #657, #659, #661 and #663 (2026-12-07, owner approved). Closed #659 as won't fix.
- [x] #645 alone (log `shift-3.log`), then #657, #661 and #663 in one shift (log `shift-4.log`), each green PR merged by hand. Then remove the merged worktrees, and triage any follow-ups.
  Done 2026-12-07 10:05 UTC: #645 (#666), #657 (#667), #661 (#668) and #663 (#669) merged and closed; 13 worktrees removed.
- [x] Follow-up loop (owner, 2026-12-07: keep triaging and building each round until a shift files none). Round 4: #665 (shared unflagged-first test table), log `shift-5.log`.
  Done 2026-12-07 15:50 UTC: #665 merged (#670) and closed. Its pass filed no follow-ups, so the loop ended. No issue is `needs-triage` except #509 and #525, which wait on the owner.
  Done when each is ready-for-agent and merged, closed with a reason, or waiting on the owner.
  Done when every PR is merged or handled and each issue is closed or relabelled.

## Settings epic #694

Filed 2026-12-08, not triaged. A person can disable a plugin in the applist, and a Settings window in the Dashboard edits that and the preferences. The children build in this order: #695 (the Disabled state), #696 (`macup plugins disable` and `enable`), #697 (the Settings window with the plugin section), #698 (Settings edits the theme, the pill style and notifications).

- [x] Get ADR 0099 and its `CONTEXT.md` entries (`Disabled`, `Settings`) onto `main`. They are on `prototype/plugin-controls` only (commit f76a17fb). #694 still calls the ADR 0097, which is now the stand-alone bundles ADR, so correct the number in #694 and its children. Landed in #705, and the issues now say 0099.
  Done when `docs/adr/0099-*.md` is on `main`, `pnpm adr:check` passes, and no issue of the epic names ADR 0097.
- [x] You: triage #694 to #698, then change each label from `needs-triage` to `ready-for-agent`. #697 and #698 change the Dashboard, so decide whether they wait for the layout H build. Done 2026-12-09: all five ready-for-agent. #697 and #698 wait for the layout H build, which follows #696 (owner, 2026-12-09).
- [x] #695, #696, #697 and #698, in that order, each green PR merged before the next starts. #695 merged in #707 and #696 in #709 (2026-12-10). #697 merged in #722 and #698 in #723 (2026-12-11). The Settings window opens on `alt+,`, because bare keys type into the filter. #694 closed 2026-12-11.
  Files: as each issue names.
  Done when the four are merged and #694 is closed.

## Layout H #710

The spec is #710 (owner approved, 2026-12-10). It builds in six slices, one PR each, in the order the issue gives. Slice 6 closes #710, and slice 5 closes #687. #697 and #698 follow the last slice.

- [x] Slice 1: the ADR, the breadcrumb top bar, the folder tabs, the round ends and the window close button. Merged in #712 (2026-12-10).
- [x] Slice 2: the package card and its Display row. Merged in #713 (2026-12-10).
- [x] Slice 3: the Actions row and the run window. Merged in #714 (2026-12-11).
- [x] Slice 4: the bundle card and its floating fallback. Merged in #715 (2026-12-11).
- [x] Slice 5: the empty states and the copy cuts. Merged in #717 (2026-12-11), closed #687.
- [x] Slice 6: the shortcuts bar overlay and the guard on the close button. Merged in #720 (2026-12-11), closed #710.

Owner decisions during the build (2026-12-11): Shortcuts starts on unless the terminal reports the kitty keyboard protocol, and every quit asks while a verb runs. With Shortcuts on, the bar keeps its own row under the Actions row.

- [ ] You: triage the follow-ups #711 (the top bar and the tabs under 40 columns), #716 (the applist path on a narrow wizard window) and #721 (the small windows cut a long line on a narrow screen).
- [ ] You: decide the rank of the `enter Actions` hint in the bundle card. At 120 columns it pushes `alt+x Back out` off the hint line (slice 4 review, row 4).

## Before the first release (owner, 2026-12-13)

The owner wants the README and the docs perfect before #319. The audit of 2026-12-13 found 172 problems, in `docs/qa/docs-audit/` (readme, dashboard, guides and reference, with the brief in `brief.md`). The code fixes go first, so the docs describe what ships. Each item is one PR, built with kryso, merged after the owner says yes.

Triage of 2026-12-13 (owner): #706 closed as won't fix (the `--json` docs say a disabled plugin is left out). #711 takes a minimum width of 40 columns. #726 split: #729 ships before the release, the rest after. #724, #725, #726, #727 and #728 build after the release. Then explore one search across every package manager that can also install (owner), as an ADR and an issue.

- [x] #729: `HOMEBREW_NO_AUTOREMOVE=1` on every `brew uninstall`. Merged in #733 (2026-12-13).
- [x] #731: `outdated`, `check` and the shell notice hold back skipped and pinned packages, as the glossary says. Merged in #736 (2026-12-13).
- [ ] #730: the applist stores each App Store app's ID. Track and init write it, doctor warns about entries without one, and the Dashboard's Doctor window has a Fix IDs button.
- [ ] #732: eight small CLI fixes the audit found.
- [ ] #708: `--dry-run` never migrates the applist on disk.
- [ ] #735: `check` names a failed tracked view instead of printing `everything up to date`, and keeps the migration line out of the shell notice. A regression from #731 (owner: before the release).
- [ ] #734: the Dashboard holds back skipped and pinned packages, as `check` does (owner: before the release).
- [ ] #748: Update all on `ALL` updates only the packages its dialog lists (owner: tracked only, before the release).
- [ ] #741, #739 and #740 from the new-user epic #747 (owner, 2026-12-13: before the release). Spec #755 holds the decisions and the two test seams: the command entry point with a controlled PATH (prior art `test/integration/commands/not-on-path.test.ts`), and the wizard's DashboardSession with its gallery frames. The stories are in `docs/ux/new-user-stories.md`, the probe runs in `docs/qa/new-user-stories/`. The three have no blockers between them. One shift on `main`, AFK, log `docs/qa/new-user-stories/shift.log`. Each PR stays open until the owner says yes (no merge watcher).
  ```sh
  cd ~/Dev/jv-k/macup
  kryso shift --issues "741 739 740" --dry-run
  nohup caffeinate -ims kryso shift --issues "741 739 740" --sweeps 2 --budget 60 --timeout 43200 --base main >> docs/qa/new-user-stories/shift.log 2>&1 &
  ```
  - #741: `all install` and `all update` report each tracked package under a plugin the PATH filter dropped, with outcome `unavailable`, counted in the summary, exit code unchanged (ADR 0052). Use the dropped-by-PATH list that `diff` and `outdated` use (ADR 0099).
    Files: `apps/cli/src/commands/composite.ts`, `apps/cli/src/plugins/registry.ts` (`droppedByPath`), `apps/cli/src/plugins/mutation-report.ts`, and the entry point that builds the registry.
    Done when the `--json` plugins, packages and summary list a tracked Go package as `unavailable` with `go` off PATH, for `all install`, `all install --dry-run` and `all update`. A missing plugin that tracks nothing adds no entries. The exit code is zero.
  - #739: each unavailable plugin names how to install its missing command.
    Files: `apps/cli/src/plugins/defaults.ts`, `apps/cli/plugins/{brew,npm,pnpm,pip,go,cargo}.ts`, `apps/cli/src/commands/plugins.ts`, the wizard's Plugins step, the gallery frames.
    Done when `macup plugins` with the system PATH only shows a hint after each `missing:`, the wizard's greyed rows show it cut to the width, and `appstore` keeps `brew install mas`.
  - #740: the wizard's Scan note, the skip question's `macup setup` line, the empty ALL tab's reason line and the Review step's three-line Next block.
    Files: `apps/cli/src/dashboard/wizard.ts`, `dialog.tsx`, `blank.tsx`, the wizard and gallery tests under `apps/cli/test-dashboard/`.
    Done when Bun render tests cover the four lines at a narrow width, the gallery frames are updated, and `pnpm deslop:outputs` passes.
  Done when the three PRs pass `pnpm lint && pnpm typecheck && pnpm test`, the owner merges them, and the issues close. Triage any follow-ups the passes file. #742 to #746 wait for the owner's triage, with `/grilling` then `/to-spec` for #743 to #746.
- [x] Docs 1, the reference generator, merged in #749 (2026-12-13): flags and arguments for every stand-alone command, verb descriptions, subtype defaults, the missing env vars and schema keys. Files: `apps/docs/scripts/generate-reference.ts`, `apps/cli/src/meta.ts`.
- [ ] Docs 2, folded with #738 (the set-up guide from the new-user epic #747, owner 2026-12-13): the README as a front page of about 100 lines that links into the site, with absolute image URLs for npm. CONTRIBUTING and the getting-started pages fixed. Findings: `readme.md`.
  #738 is blocked on GitHub by #739, #740 and #741, because the guide shows their output. Start it only after those three merge. Its steps and branches are in the issue and in spec #755.
  ```sh
  kryso shift --issues "738" --dry-run
  nohup caffeinate -ims kryso shift --issues "738" --budget 60 --timeout 43200 --base main >> docs/qa/new-user-stories/shift-738.log 2>&1 &
  ```
  Files: `apps/docs/content/docs/getting-started/set-up.mdx` (new), `meta.json`, `quick-start.mdx`, `installation.mdx`, `first-run.mdx`, `apps/docs/content/docs/recipes/reproduce-a-machine.mdx`.
  Done when the set-up page covers the three branches and six steps, each command on it runs as written, Quick start and Installation recommend the same install command, `pnpm deslop:lint` passes on each changed page, and the docs site builds.
- [x] Docs 3, the Dashboard pages, merged in #737 (2026-12-13): a Settings page, a "What the Dashboard changes" section, the keys in two tables, packages ordered by task. Findings: `dashboard.md`.
- [ ] Docs 4, guides, recipes and concepts, with the structure changes in `guides.md`.
- [ ] Docs 5, troubleshooting by symptom, with the errors new users hit. Findings: `reference.md`.
- [ ] Docs 6, every image again: the README gifs and `--help` still, the docs home page image, the six Dashboard stills.
- [ ] You: #319, the release, then #290.

## Close-out

- [x] #687: the BUNDLES tab's `NO_BUNDLES` state can no longer show. Closed by #717, layout H slice 5 (2026-12-11).

- [x] You: decide whether to remove the 14 worktrees of the follow-ups that merged to `main` (#442, #460, #461, #464, #466, #468, #473, #475, #479, #480, #484, #485, #487, #489). Removed 2026-12-06 (owner's call), with their branches here and on origin, after checking each was clean and in `main`.
- [x] #693: bundles are stand-alone, `extends` removed (owner, 2026-12-08). Merged in #701. #700 closed as won't fix. #699 (rename the flat types) merged in #702, with no follow-up.
- [ ] You: triage #706 (`all list --json` and disabled plugins) and #708 (`--dry-run` can migrate the applist), filed during #695 and #696.
- [x] #718: an App Store update asked for sudo once per package. Merged in #719 (another session, 2026-12-11).
- [ ] Delete this plan in its own PR, merged last.
