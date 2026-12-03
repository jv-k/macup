# Backlog close-out plan

This plan derives from a review of the 75 open issues in `jv-k/macup` on 2026-12-02, checked against `main` at `dc21cc1`. It takes the tracker to 30 open issues with no code change, then closes all 30 in six waves.

Decisions recorded with this plan: ADR 0067 (no AI surface), ADR 0068 (applist writes return the save outcome), and the `--zap` amendment to ADR 0039.

## How a wave runs

A wave is one integration branch and one or two `kryso shift` queues. Each pass works one issue in a fresh process, opens a PR against the integration branch, and merges it there. A later pass in the queue builds on the earlier ones. You land the integration branch on `main` with one merge when the wave is done.

- Run `kryso shift --dry-run <same flags>` first. It prints the queue and the caps, and it spends nothing.
- Earlier passes in this repo cost 13 to 18 USD each. The default cap is 20 USD for each pass.
- A pass that parks does not stop the shift. Read the `summary.json` that the last line names.
- An issue in `--issues` must be unassigned and have no open blocker. It does not need the `ready-for-agent` label.
- `kryso integration <number> <slug>` cuts `integration/<number>-<slug>` from `main` and prints its name. A second run changes nothing.
- Merge the PR that carries this plan before Wave 1, so each pass sees the new ADRs and the next free ADR number.

## Wave 0: tracker housekeeping

- [x] Close 45 issues: 12 with nothing left to do, 3 as not planned, 5 wrapper epics, 20 merged into a sibling, 5 by decision.
- [x] Post the merged scope on each surviving issue as an agent brief.
- [x] Record the decisions: ADR 0067, ADR 0068, the ADR 0039 amendment, PRD section 8.

| Closed | Merged into | Unit of work |
| --- | --- | --- |
| #215, #205, #199 | #202 | Refactors of the mutation report with no behaviour change |
| #208, #174 | #181 | The dry-run report and the wording of its contract |
| #216 | #200 | The health check around the mutation loop |
| #213, #179 | #183 | Xcode ref kinds and `mas` routing |
| #124 | #123 | What the exec decorators write |
| #236 | #237 | Hang suite follow-ups |
| #178, #171 | #170 | The stale-entry computation of `init --prune` |
| #198 | #150 | In-process regression tests |
| #22, #23 | #247 | The release pipeline |
| #108 | #119 | Elevation, with `system` as the first consumer |
| #253 | #249 | The system information box |
| #30, #28 | #27 | The bundle core |
| #31, #104 | #29 | The bundle surface |
| #235 | #234 | One decision session on `state.yaml` and drift |
| #13, #18 | #88 | Scheduled runs that log and notify |

Closed with no successor: #94 to #98, #92, #93 and #38 (ADR 0067), #169, #227, #231, #232, #36, #25, #222, #223, and the epics #89, #91, #241, #242, #243.

## The 30 open issues

| Wave | Issues |
| --- | --- |
| 1 Hardening | #202, #181, #200, #183, #123, #210, #130, #218, #237, #5 |
| 2 Init and entry point | #170, #150, #256 |
| 3 Release | #247, #255, #34 |
| 4 Dashboard | #246, #248, #119, #249, #250 |
| 5 Bundles | #32, #80, #234, #27, #29 |
| 6 Features | #12, #88, #252, #254 |

Waves 1 and 2 have no dependency on each other. Wave 4 needs #247 from Wave 3. Wave 5 needs #249 from Wave 4 for the bundle pane only. Wave 6 can run at any time after Wave 1.

## Wave 1: hardening

```sh
BASE="$(kryso integration 181 hardening)"
kryso shift --issues "202 181 200 183 123" --base "$BASE"
kryso shift --issues "210 130 237 5" --base "$BASE"
```

- [x] #202: one `printMutationReport`, one table keyed by mode, one exported `refKey`, no local `installFake`, an `Argv` type.
  - Files: `apps/cli/src/commands/mutation-report.ts`, `commands/from-manifest.ts`, `commands/composite.ts`, `plugins/operations.ts`, `plugins/helpers.ts`, `test/integration/commands/composite-mutate.test.ts`.
  - Accept: no snapshot or assertion changes. No `mode === 'update' ?` ternary is left in the command layer.
- [x] #181: a dry run emits the mutation report (ADR 0056). `CONTEXT.md` and the `exitCodeFor` JSDoc point at ADR 0052 rule 4.
  - Files: `commands/mutation-report.ts`, `commands/from-manifest.ts`, `commands/composite.ts`, `CONTEXT.md`, the scripting and safe-updates guides.
  - Accept: `update --all --json --dry-run` puts exactly one document on stdout with `dryRun: true`.
- [x] #200: no health spinner under `--dry-run`, and a test pins the health check before the Verifying probe.
  - Files: `plugins/operations.ts`, `commands/spinner.ts`.
- [x] #183: `update` carries the listed kind, `xcode install "Command Line Tools"` reaches `xcode-clt`, and the `mas` calls go through `runMasAction`.
  - Files: `commands/from-manifest.ts`, `plugins/subtype-table.ts`, `plugins/xcode.ts`.
  - Accept: a failed Xcode update reports `failed` and exits 1.
- [x] #123: the `--debug` trace header goes through `redactArgs`. The log gains a run record at start-up, with an amendment to ADR 0045. Merged in PR #323.
  - Files: `exec/tracing.ts`, `exec/logging.ts`, `docs/adr/0045-*.md`.
- [x] #210: the docs quote the copy that the CLI prints now.
  - Accept: `grep -rn "All package managers\|across all managers\|Which package manager" docs/ apps/docs/content` returns nothing.
- [x] #130: the JSDoc coverage test reaches `plugins/` and arrow functions.
  - Files: `test/unit/jsdoc-coverage.test.ts`, `apps/cli/plugins/*.ts`, `docs/CODING_STANDARDS.md`.
- [x] #237: the closer's counter sits at the header's column, and one `expectHangs` helper serves the hang suite.
  - Files: `commands/spinner.ts`, `test/unit/ui/hang.test.ts`.
- [x] #5: a tracked marker in `list --all`.
  - Files: `commands/from-manifest.ts`.
- [x] #218: closes when the PR that carries this plan merges. ADR 0068 is the record it asked for.
- [x] Merge `integration/181-hardening` into `main`. Merged in PR #294.

## Wave 2: init and the entry point

```sh
kryso shift --issues "170 150 256" --base "$(kryso integration 170 init-reconcile)"
```

- [x] #170: `init` compares brew names by identity, `--prune` keeps a tracked dependency, and `--dry-run --prune` names the entries.
  - Files: `commands/init-scaffold.ts`, `plugins/brew.ts`, `docs/adr/0047-*.md`.
  - Accept: the applist directory is byte-identical after a dry run.
- [x] #150: `main(argv, deps)` is exported and the six regression tests run in-process.
  - Files: `src/cli.ts`, `src/cli/bootstrap.ts`, `test/regression/`.
  - Accept: no test under `test/regression/` starts a real backend.
- [x] #256: `macup diff` reports drift in both directions, read-only. It reuses the reconciliation that #170 corrects, so it runs last.
  - Accept: exit 0 with no drift, exit 1 with drift, and no write to the applist.
- [x] Merge `integration/170-init-reconcile` into `main`. Merged in PR #289.

## Wave 3: release

```sh
kryso shift --issues "247 255" --base "$(kryso integration 247 binary-release)"
```

- [x] #247: the compiled binary is the only artefact, with an npm launcher (ADR 0065).
  - Files: `apps/cli/package.json`, `.github/workflows/release.yml`, `apps/cli/scripts/`, `scripts/npm-placeholder/`.
  - Accept: the end-to-end smoke test passes against the launcher.
- [x] #255: the tap formula, and the release step that updates it.
- [x] Merge `integration/247-binary-release` into `main`. Merged in PR #277.
- [ ] You, #319: add `NPM_TOKEN` and `HOMEBREW_TAP_TOKEN` (write access to `jv-k/homebrew-tap`, ADR 0071), set the repository variable `RELEASE_ENABLED=true`, cut a release, and check `npm install -g macup` and `brew install jv-k/tap/macup` on a clean machine. This stays open after the plan closes.
- [x] #34: `macup self-update`. Merged in PR #257.

## Wave 4: dashboard

```sh
BASE="$(kryso integration 246 dashboard)"
kryso shift --issues "248 119" --base "$BASE"
```

- [x] #248: theme tokens and the theme set.
  - Files: `apps/cli/src/ui/log.ts`, a new tokens module, `config/schema.ts`.
  - Accept: output under a pipe is byte-identical.
- [x] #119: the elevation mechanism of ADR 0040, with `elevates: ['install']` on the `system` plugin.
  - Files: `plugins/types.ts`, `exec/run.ts`, `plugins/system.ts`, the host confirmation step.
  - Accept: the fixture tests cover a declined elevation and a run with no terminal.
- [ ] You, #290: run `macup system update` once against a real pending update. This is the check that #108 asked for. This stays open after the plan closes.
- [x] #249: the dashboard behind a hidden flag, with the system information box. The issue says to split it before work starts, and one pass cannot hold it. Split it into sub-issues in a session with `/to-tickets`, then run:

```sh
kryso shift --epic 249 --sweeps 3 --base integration/246-dashboard
```

- [x] #250: bare `macup` opens the dashboard and the wizard is deleted. Decided on 2026-12-02: macup draws its own prompts and spinner, and both clack packages go (ADR 0081). Merged in PR #336.

```sh
kryso shift --issues "250" --base main
```

- [x] Merge `integration/246-dashboard` into `main`. Merged in PR #315.

## Wave 4b: dashboard polish

Added on 2026-12-03. Epic #325 (part of #246) has eight slices in five layers, one layer for each sweep. The decisions were made before the run: key caps and a `?` help overlay (#307, #310), `/` filter with `a` all and `s` search (#309), a dashboard-only timeout (#303), and no middle dot anywhere (#281).

```sh
kryso shift --epic 325 --sweeps 5 --budget 30 --base "$(kryso integration 325 dashboard-polish)"
```

- [x] #326: style-aware render snapshots and named spacing. It waits for #250. PR #341.
- [x] #327: key caps, a hint line that fits, and a help overlay. PR #355.
- [x] #328: one voice for every message, no middle dot, and `pnpm deslop:outputs`. PR #359.
- [x] #329: pills that draw cleanly, and widths measured in cells. PR #363.
- [x] #330: scrolling that keeps context in long lists and long output. PR #365.
- [x] #331: track new packages from the full installed list, and filter the table. PR #368.
- [x] #332: blank, loading and error states, and backend timeouts. PR #373.
- [x] #333: the final review pass. PR #378.
- [x] Merge `integration/325-dashboard-polish` into `main`, then close #325 and #246. Merged in PR #379.

## Wave 5: bundles

- [x] #234: decide the `state.yaml` schema and what `doctor` reports for drift. Decided in a grilling session on 2026-12-03, recorded as ADR 0080, merged in PR #324.
- [x] #80: rewrite PRD section 5.8 from ADRs 0038 to 0041, 0046, 0057, 0061 to 0063 and 0080. That pass is the last act of the map. Merged in PR #339, and #80 is closed.
- [x] Decide the 13 gaps that the bundle ADRs left open: ADR 0082, PR #340.
- [x] #27: the bundle core, split into five sub-issues on 2026-12-03:

```sh
kryso shift --epic 27 --sweeps 4 --budget 40 --base "$(kryso integration 32 bundles)"
```

  - [x] #342: the bundle schema and the `state.yaml` module. PR #353.
  - [x] #343: `uninstall` on every bundle target, App Store included. PR #358.
  - [x] #344: definitions, the name ladder, `extends`, and remote sources. PR #361.
  - [x] #345: the adopted set, the verbs that read it, and the Bundles section in doctor. PR #367.
  - [x] #346: `bundle install`, the back-out, and `bundle update`. PR #370.
- [ ] #29: the bundle surface, split into five sub-issues on 2026-12-03:

```sh
kryso shift --epic 29 --sweeps 4 --budget 40 --base integration/32-bundles
```

  - [x] #347: the `bundle` noun, `list`, `show`, `export`, `create`, and name completion. PR #377.
  - [ ] #348: `install`, `uninstall`, `update`, `add`, `remove` and `fetch`.
  - [ ] #349: `bundle diff` and the docs site pages.
  - [ ] #350: the dashboard bundles tab, read view. It waits for #325.
  - [ ] #351: dashboard bundle actions.
- [ ] Merge `integration/32-bundles` into `main`, then close #32.

## Wave 6: features

Each issue carries a brief with the decisions I recommend. Read the brief and correct it before you queue the issue, because a pass cannot ask you a question.

```sh
kryso shift --issues "12 254 252 88" --base "$(kryso integration 88 features)"
```

- [x] #12: `outdated --changes` shows a release-notes link for each outdated package.
- [x] #254: a cask or App Store update is deferred while its app is open. New outcome `deferred`.
- [x] #252: `macup undo --run` reinstalls the versions recorded before the last update run. Needs an ADR, which the pass writes.
- [x] #88: `macup schedule install|remove|status` with a launchd agent, a log and a notification.
- [x] Merge `integration/88-features` into `main`. Merged in PR #313.

## Close-out

- [ ] Merge PR #320, which deletes this plan. #319 and #290 stay open as your items.
