# Follow-up close-out plan

Derived from epic #402, which consolidated 37 open issues into 10 on 2026-12-03. The decisions are recorded in each issue body. #319 and #290 need the owner, so they stay outside this plan.

## How it runs

One kryso shift works the epic on its own integration branch. Each pass builds one issue in a worktree, reviews it, and merges it into the integration branch through its own PR. Then the integration branch merges to `main` when CI is green.

```sh
kryso shift --epic 402 --sweeps 6 --budget 80 --base "$(kryso integration 402 followups)"
```

## Items

- [ ] #395: an unknown verb flag is a usage error, and a usage error leaves a run record.
  Files: `apps/cli/src/commands/from-manifest.ts`, `apps/cli/src/cli/argv.ts`, `apps/cli/src/cli/main.ts`.
  Done when `macup brew install --token X` exits with a usage error and installs nothing, and `MACUP_LOG=… macup --theme` writes one run record.
- [ ] #268: `macup <plugin> untrack` matches by package identity.
  Files: `apps/cli/src/plugins/operations.ts`.
  Done when `macup brew untrack foo` removes a tracked `user/tap/foo`, under a FixtureExecRunner test.
- [ ] #398: the quick-start page drops the Node 20 floor, and PRD section 6.1 names `uninstall`.
  Files: `apps/docs/content/docs/getting-started/quick-start.mdx` and its visual baseline, `docs/PRD.md`.
  Done when the docs-visual job passes with the new baseline.
- [ ] #397: one npm publish order, and a self-update QA script for the staged packages.
  Files: `.github/workflows/release.yml`, `apps/cli/scripts/npm-smoke.sh`, `docs/qa/self-update/e2e-npm.sh`.
  Done when the package list is written once.
- [ ] #396: the mas environment survives sudo, the elevation criterion is amended, and ADR 0075 lists every elevating plugin.
  Files: `apps/cli/src/plugins/elevation.ts`, `docs/adr/0075-*.md`.
  Done when an elevated command runs as `sudo -n env KEY=VALUE <cmd>` in the fixtures, and `pnpm adr:check` passes.
- [ ] #401: `diff` and `outdated` name a backend that is not on PATH, pending system updates reach `outdated`, `undo --run --json` exists, and command-line pills have inner padding.
  Files: `apps/cli/src/commands/diff.ts`, `apps/cli/src/commands/outdated.ts`, `apps/cli/src/commands/undo.ts`, `apps/cli/src/ui/log.ts`.
  Done when each part has a test, and the piped-output snapshot change is explained in the PR.
- [ ] #400: the back-out preview needs `y`, an adopted shadowed bundle names its shadow, the cache keeps each entry's origin, TAB lookups are bounded, and `all list` carries markers.
  Files: `apps/cli/src/dashboard/bundles*.ts(x)`, `apps/cli/src/bundles/remote.ts`, `apps/cli/src/completions/*`, `apps/cli/src/commands/composite.ts`, ADR 0039 and ADR 0062 follow-ups.
  Done when a bare Enter on the back-out preview removes nothing, under a render test.
- [ ] #399: twelve cleanup parts, run last because they touch the files above.
  Files: as each part names.
  Done when each part is built, or closed in the PR with a reason, and the render snapshots do not change.
- [ ] Merge `integration/402-followups` into `main`, then close #402.

## Close-out

- [ ] Delete this plan in its own PR, merged last.
