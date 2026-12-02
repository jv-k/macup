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

Waves 1 and 2 have no dependency on each other. Wave 4 needs #247 from Wave 3. Wave 5 needs #249 from Wave 4 for the bundle pane only, and #119 from Wave 4 for the App Store `uninstall`. Wave 6 can run at any time after Wave 1.

## Wave 1: hardening

```sh
BASE="$(kryso integration 181 hardening)"
kryso shift --issues "202 181 200 183 123" --base "$BASE"
kryso shift --issues "210 130 237 5" --base "$BASE"
```

- [ ] #202: one `printMutationReport`, one table keyed by mode, one exported `refKey`, no local `installFake`, an `Argv` type.
  - Files: `apps/cli/src/commands/mutation-report.ts`, `commands/from-manifest.ts`, `commands/composite.ts`, `plugins/operations.ts`, `plugins/helpers.ts`, `test/integration/commands/composite-mutate.test.ts`.
  - Accept: no snapshot or assertion changes. No `mode === 'update' ?` ternary is left in the command layer.
- [ ] #181: a dry run emits the mutation report (ADR 0056). `CONTEXT.md` and the `exitCodeFor` JSDoc point at ADR 0052 rule 4.
  - Files: `commands/mutation-report.ts`, `commands/from-manifest.ts`, `commands/composite.ts`, `CONTEXT.md`, the scripting and safe-updates guides.
  - Accept: `update --all --json --dry-run` puts exactly one document on stdout with `dryRun: true`.
- [ ] #200: no health spinner under `--dry-run`, and a test pins the health check before the Verifying probe.
  - Files: `plugins/operations.ts`, `commands/spinner.ts`.
- [ ] #183: `update` carries the listed kind, `xcode install "Command Line Tools"` reaches `xcode-clt`, and the `mas` calls go through `runMasAction`.
  - Files: `commands/from-manifest.ts`, `plugins/subtype-table.ts`, `plugins/xcode.ts`.
  - Accept: a failed Xcode update reports `failed` and exits 1.
- [ ] #123: the `--debug` trace header goes through `redactArgs`. The log gains a run record at start-up, with an amendment to ADR 0045.
  - Files: `exec/tracing.ts`, `exec/logging.ts`, `docs/adr/0045-*.md`.
- [ ] #210: the docs quote the copy that the CLI prints now.
  - Accept: `grep -rn "All package managers\|across all managers\|Which package manager" docs/ apps/docs/content` returns nothing.
- [ ] #130: the JSDoc coverage test reaches `plugins/` and arrow functions.
  - Files: `test/unit/jsdoc-coverage.test.ts`, `apps/cli/plugins/*.ts`, `docs/CODING_STANDARDS.md`.
- [ ] #237: the closer's counter sits at the header's column, and one `expectHangs` helper serves the hang suite.
  - Files: `commands/spinner.ts`, `test/unit/ui/hang.test.ts`.
- [ ] #5: a tracked marker in `list --all`.
  - Files: `commands/from-manifest.ts`.
- [ ] #218: closes when the PR that carries this plan merges. ADR 0068 is the record it asked for.
- [ ] Merge `integration/181-hardening` into `main`.

## Wave 2: init and the entry point

```sh
kryso shift --issues "170 150 256" --base "$(kryso integration 170 init-reconcile)"
```

- [ ] #170: `init` compares brew names by identity, `--prune` keeps a tracked dependency, and `--dry-run --prune` names the entries.
  - Files: `commands/init-scaffold.ts`, `plugins/brew.ts`, `docs/adr/0047-*.md`.
  - Accept: the applist directory is byte-identical after a dry run.
- [ ] #150: `main(argv, deps)` is exported and the six regression tests run in-process.
  - Files: `src/cli.ts`, `src/cli/bootstrap.ts`, `test/regression/`.
  - Accept: no test under `test/regression/` starts a real backend.
- [ ] #256: `macup diff` reports drift in both directions, read-only. It reuses the reconciliation that #170 corrects, so it runs last.
  - Accept: exit 0 with no drift, exit 1 with drift, and no write to the applist.
- [ ] Merge `integration/170-init-reconcile` into `main`.

## Wave 3: release

```sh
kryso shift --issues "247 255" --base "$(kryso integration 247 binary-release)"
```

- [ ] #247: the compiled binary is the only artefact, with an npm launcher (ADR 0065).
  - Files: `apps/cli/package.json`, `.github/workflows/release.yml`, `apps/cli/scripts/`, `scripts/npm-placeholder/`.
  - Accept: the end-to-end smoke test passes against the launcher.
- [ ] #255: the tap formula, and the release step that updates it.
- [ ] Merge `integration/247-binary-release` into `main`.
- [ ] You: add `NPM_TOKEN` and `HOMEBREW_TAP_DISPATCH_TOKEN`, set the repository variable `RELEASE_ENABLED=true`, and cut a release.
- [ ] You: check `npm install -g macup` and `brew install jv-k/tap/macup` on a clean machine.
- [ ] #34: `macup self-update`. PR #257 is open for it from the worktree `.claude/worktrees/feat-self-update`, which another session holds. Do not queue it: a pass reads the worktree and the open PR as another run's lock. Merge PR #257 when its own session finishes.

## Wave 4: dashboard

```sh
BASE="$(kryso integration 246 dashboard)"
kryso shift --issues "248 119" --base "$BASE"
```

- [ ] #248: theme tokens and the theme set.
  - Files: `apps/cli/src/ui/log.ts`, a new tokens module, `config/schema.ts`.
  - Accept: output under a pipe is byte-identical.
- [ ] #119: the elevation mechanism of ADR 0040, with `elevates: ['install']` on the `system` plugin.
  - Files: `plugins/types.ts`, `exec/run.ts`, `plugins/system.ts`, the host confirmation step.
  - Accept: the fixture tests cover a declined elevation and a run with no terminal.
- [ ] You: run `macup system update` once against a real pending update. This is the check that #108 asked for.
- [ ] #249: the dashboard behind a hidden flag, with the system information box. It is built in six passes with no sub-issues. The slice plan is a comment on the issue, and each pass gets a note that names its slice. The issue stays open until slice 6 lands.

```sh
for n in 1 2 3 4 5 6; do
  kryso shift --issues "249" --base integration/246-dashboard \
    --note "Build slice $n of the slice plan on #249 and nothing else. Report the other slices as unmet criteria."
done
```

  - Slices: 1 shell, 2 state and table, 3 system information box and doctor tab, 4 verbs and live output, 5 search and track, 6 elevation and the last check.
  - Read each `summary.json` before the next slice matters to you. A pass that parks leaves its worktree as a lock, and the later iterations then take nothing and spend almost nothing.
- [ ] #250: bare `macup` opens the dashboard, the wizard is deleted, and every clack prompt is replaced with macup's own prompts in the look of `jv-k/claude-gauge`. Both clack packages go.

```sh
kryso shift --issues "250" --base integration/246-dashboard --budget 40
```

- [ ] Merge `integration/246-dashboard` into `main`, then close #246.

## Wave 5: bundles

- [ ] #234: decide the `state.yaml` schema and what `doctor` reports for drift. This is a `/wayfinder` session with you, not a pass.
- [ ] #80: rewrite PRD section 5.8 from ADRs 0038 to 0041, 0046, 0057 and 0061 to 0063. That pass is the last act of the map. Then close #80.
- [ ] #27: the bundle core. It is built in six passes with no sub-issues. The slice plan is a comment on the issue. Slices 1 to 3 do not need #234, so they can run before the decision session.

```sh
BASE="$(kryso integration 32 bundles)"
for n in 1 2 3; do
  kryso shift --issues "27" --base "$BASE" \
    --note "Build slice $n of the slice plan on #27 and nothing else. Report the other slices as unmet criteria."
done
```

  - Slices: 1 schema, local loader and `extends`, 2 remote fetch and cache, 3 the `uninstall` method, 4 the state file, 5 install and the computed tracked set, 6 back-out, update and prune.
  - After #234 closes, run the same loop with `for n in 4 5 6`.
- [ ] #29: the bundle surface: commands, `--zap`, completions, docs, and the dashboard pane.

```sh
kryso shift --issues "29" --base integration/32-bundles --budget 40
```

- [ ] Merge `integration/32-bundles` into `main`, then close #32.

## Wave 6: features

Each issue carries a brief. The decisions in the briefs of #252, #254 and #88 are confirmed. The brief of #12 holds three smaller decisions that I made: a `--changes` flag on `outdated`, a link and not rendered release notes, and an optional plugin method.

```sh
kryso shift --issues "12 254 252 88" --base "$(kryso integration 88 features)"
```

- [ ] #12: `outdated --changes` shows a release-notes link for each outdated package.
- [ ] #254: a cask or App Store update is deferred while its app is open. New outcome `deferred`. `--no-defer` offers to quit the open apps first.
- [ ] #252: `macup undo --run` reinstalls the versions recorded before the last update run. Needs an ADR, which the pass writes.
- [ ] #88: `macup schedule install|remove|status` with a launchd agent, a log and a notification.
- [ ] Merge `integration/88-features` into `main`.
