# Testing and Quality Strategy

A consolidated testing strategy for `macup`, a TypeScript CLI built on [citty](https://github.com/unjs/citty) that orchestrates nine package backends on macOS (Homebrew, npm, pnpm, pip, Go, Cargo, the App Store, Xcode and system updates). The goal is fast, deterministic, hermetic tests with clear layer boundaries and meaningful assertions.

---

## 1. Current state

- **Language/runtime:** TypeScript, Node ≥ 20, ESM
- **Monorepo:** pnpm workspaces + Turborepo. The CLI lives in `apps/cli/` and publishes as `macup`; the root package is private (`macup-monorepo`).
- **Test runner:** [vitest](https://vitest.dev). Root `pnpm test` fans out via `turbo run test`; `pnpm --filter macup test:watch` for one package.
- **Dashboard render tests:** `bun test` in `apps/cli/test-dashboard/` (ADR 0066). A test that imports OpenTUI belongs there, and no vitest test may import it. `pnpm --filter macup test` runs vitest and then this suite. `pnpm --filter macup test:dashboard` runs this suite alone.
- **Linter/formatter:** [biome](https://biomejs.dev) (`pnpm lint` = `biome check .`, `pnpm format`).
- **Type checker:** `tsc --noEmit` (`pnpm typecheck` = `turbo run typecheck`).
- **Bundler:** `tsup` → `apps/cli/dist/cli.mjs`, the workspace bundle the regression suite and the docs site read. The shipped artefact is the `bun build --compile` binary (ADR 0065), which npm installs through a launcher.
- **Subprocess layer:** [`execa`](https://github.com/sindresorhus/execa), reached only through `ExecRunner` (`apps/cli/src/exec/run.ts`)
- **Bundle guard:** `apps/cli/test/fixtures/built-cli.ts` stops a test that spawns `dist/cli.mjs` when the bundle is missing or older than `src/` or `plugins/`

### Existing test layout

```
apps/cli/test/
├── unit/            # function-level tests against pure modules
│   ├── cli/         # argv parsing
│   ├── commands/    # command handlers, completions install, json output
│   ├── completions/ # the completion model and the shell renderers
│   ├── config/      # paths, schema
│   ├── exec/        # ExecRunner, fixtures, streaming, tracing
│   ├── plugins/     # registry, selection, conformance
│   └── ui/          # logo, wrap-text, stream-sink, pager, width, hang
├── integration/     # multi-module flows (still hermetic)
│   ├── commands/    # cleanup, config, restore, the verbs' flag plumbing and rendering
│   ├── completions/ # the scripts parsed by their shells, bash's and zsh's live _macup, the name lookup
│   ├── config/      # backup, store
│   ├── exec/        # log file, PTY streaming
│   └── plugins/     # one file per built-in plugin, driven by recordings
├── regression/      # reproduces past bugs so they stay fixed
├── e2e/             # the compiled binary, spawned against a PATH of stub backends
├── fixtures/        # fake plugins, applists, the stub `brew` and the streaming runner
│   └── recordings/  # JSON command recordings replayed by FixtureExecRunner
└── global-setup.ts  # refuses to run against a missing or stale dist/cli.mjs
```

---

## 2. Goals

1. **Hermetic by default.** Tests must not call real `brew`/`mas`/`npm`, hit the network, touch `$HOME`, or depend on the developer's machine state.
2. **Meaningful assertions.** Check exit codes, stdout/stderr content, file side effects, and argv passed to subprocesses, not only "exit code 0".
3. **Layered coverage.** Unit for logic, integration for composed flows, e2e for user-visible CLI behavior, regression for historical bugs.
4. **Fast feedback.** Unit < 1 s per file; full `vitest run` under 60 s locally.
5. **Deterministic.** No reliance on clock, locale, TTY, color, or network. CI results reproduce locally.

---

## 3. Test layers

### 3.1 Unit tests: `test/unit/`

Target pure modules. No spawning, no filesystem writes outside a temp dir, no real subprocesses.

**Cover:**
- Argument and subtype parsing (`apps/cli/src/cli/argv.ts`, `apps/cli/src/cli/main.ts`, citty subcommand dispatch)
- Applist/config schema validation (zod schemas, parser, normalizer)
- Update-planner logic: given `{applist, outdated, pins, skip}`, produce the correct action plan
- Per-manager command builders (args passed to `brew upgrade`, `npm update -g`, etc.)
- Log formatters, wrap-text, splash/logo
- Version resolution, plugin discovery
- Error formatting (`apps/cli/src/errors.ts`): exit codes, user-facing messages

**Pattern:** import the unit, pass a `FixtureExecRunner` (or a stub `ctx`) in place of its collaborators, and assert on return values and the argv passed to the fixtures.

```ts
import { describe, expect, it, vi } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import { FixtureExecRunner, loadFixtures } from '../../../src/exec/fixtures';

describe('brew plugin', () => {
  it('upgrades only outdated tracked packages', async () => {
    const fixtures = await loadFixtures('test/fixtures/recordings/brew.json');
    const ctx = { exec: new FixtureExecRunner({ fixtures, onPath: ['brew'] }), log: silentLog, signal: new AbortController().signal };
    const run = vi.spyOn(ctx.exec, 'run');
    await brewPlugin.update?.(ctx, [{ kind: 'formula', name: 'git' }], {});
    expect(run.mock.calls.map(([cmd, args]) => [cmd, ...args])).toContainEqual(['brew', 'upgrade', 'git']);
  });
});
```

### 3.2 Integration tests: `test/integration/`

Compose real modules together but keep the process boundary hermetic: pass a `FixtureExecRunner`, keep files under `mkdtemp()`, and stub TTY detection. A test whose subject is not a plugin may start a real process, never a package manager. The completion tests in 3.5 run the generated scripts in real shells.

**Cover:**
- `parse → plan → execute` pipeline with a real fixture applist
- **Config override precedence:** `--applist` beats `MACUP_APPLIST` beats `MACUP_CONFIG` beats the default config location (ADR 0044)
- Partial-failure behavior: one manager fails, others continue; summary is correct
- Dry-run mode: nothing is executed, but commands are logged
- Plugin loading: enabled vs. disabled plugins produce the expected command set

### 3.3 End-to-end tests: `test/e2e/`

The one layer that observes the packaged artifact rather than the sources. `binary-smoke.test.ts` spawns the bun-compiled binary (`apps/cli/dist/macup-darwin-<arch>`) as a child process with an environment built from nothing: `PATH` is a single directory of stub backends, `HOME` and `MACUP_CONFIG` point into a `mkdtemp()` sandbox, and nothing is imported from `src/`. It asserts exit codes, key stdout/stderr lines, and which stubs the binary actually called.

The stubs are generated by `stub-path.ts` from the same `test/fixtures/recordings/*.json` the plugin suites replay, so canned backend output has one home. Each stub is a `/bin/sh` script that matches its exact argv, logs every call, and exits 99 on an argv it has no recording for. The suite asserts that miss log is empty, so a binary that reaches a stub with the wrong arguments fails rather than passing on empty output.

Gating, because the binary is not a `pnpm test` prerequisite:

| `MACUP_E2E_BINARY` | binary present | result |
|---|---|---|
| unset | yes | runs against `dist/macup-darwin-<arch>` |
| unset | no | the file is skipped |
| `<path>` (relative to `apps/cli`) | yes | runs against that path |
| `<path>` | no | the file fails |

Root `pnpm test` runs the turbo `build` task first, and that task owns `dist/` (tsup cleans it), so under `pnpm test` the binary is never there and the file always skips. `pnpm --filter macup test:e2e` is the way to drive it: it runs only this directory and sets `MACUP_E2E_BINARY` to the current arch's binary when the variable is unset, so a missing binary fails the run rather than skipping it. Locally, `pnpm --filter macup build:binary && pnpm --filter macup test:e2e`. CI's `compile-smoke` job does the same with the variable set explicitly to the target it just built. It then runs `pnpm --filter macup smoke:npm` (`apps/cli/scripts/npm-smoke.sh`), which stages the three npm packages, dry-runs their publish, installs the launcher and the binary package globally into a throwaway prefix, and runs this suite again with `MACUP_E2E_BINARY` set to the installed `macup`. For a launcher, the suite adds a directory holding only `node` to the sandbox PATH, so the shebang resolves and no other tool comes with it.

**Workflows to cover**, with what the suite holds today:

| # | Scenario | Success criteria | Status |
|---|----------|------------------|--------|
| 1 | First run: no config present | Tool offers to create default `applist.yaml`; file exists and parses; exit 0 | open |
| 2 | `macup all update` with valid applist | Correct subcommands invoked on each manager in expected order; summary printed; exit 0 | open (the dry-run form is covered by 5) |
| 3 | Partial failure: brew fails on one formula | Other managers still run; summary reflects the failure; exit 1 (ADR 0052) | open |
| 4 | Non-interactive mode (non-TTY) | No prompts emitted; defaults applied; deterministic exit code | open |
| 5 | Dry-run | No mutating commands invoked; intended actions are logged | covered: `all update --dry-run` |
| 6 | Idempotent init | Running `init` twice does not modify an existing applist | open |
| 7 | Unknown command or flag | Usage printed to stderr; non-zero exit | covered: `--bogus`, `--doctor` |
| 8 | Read paths across the bundle | `--version`, `brew list`, `outdated --json`, `doctor` boot, dispatch, and exit 0 | covered |

### 3.4 Regression tests: `apps/cli/test/regression/`

One file per historical bug, named to describe the symptom (for example [system-noop-install-reports-success.test.ts](../apps/cli/test/regression/system-noop-install-reports-success.test.ts)). Each test references the issue/PR that introduced it. Never delete a regression test without a PR explaining why.

Regression tests drive the whole entry point in-process through `main(argv, deps)` (`apps/cli/src/cli/main.ts`, #150) with `test/fixtures/run-main.ts`, which injects a `FixtureExecRunner` and the registry it implies and captures what the run wrote. Each sets `MACUP_CONFIG` to a throwaway path under `mkdtemp()` (see `subtype-arg.test.ts` and `validate-missing-args-exits-nonzero.test.ts`) or runs in the `bundleCli()` sandbox from `test/fixtures/bundle-cli.ts` (see `kindless-brew-record-matches-formula.test.ts`), so a run never reads or migrates the developer's real config. The sandbox holds to that because for each test it uses a `mkdtemp()` directory as HOME and the working directory, points the three XDG variables inside it, and hands the run an env holding only those four variables in place of `process.env`. No `MACUP_APPLIST` or `MACUP_CONFIG` from the developer's shell reaches the run, so the applist path resolves inside the sandbox. Whether the bundle itself starts is the e2e smoke's question (section 3.3), not a regression test's.

### 3.4.1 Dashboard render tests: `apps/cli/test-dashboard/`

Render tests for the dashboard run under `bun test` with OpenTUI's test renderer and frame snapshots (ADR 0066). `harness.tsx` renders the shell at a given size from the same fakes the vitest suite uses: the registry filtered through a `FixtureExecRunner`, and a real `ConfigStore` over a throwaway applist (`test/fixtures/applist-store.ts`). Logic that does not render, such as the size rule, stays in plain modules under `src/dashboard/` and is tested under vitest. Review a changed frame snapshot before you accept it, because it is the check for an OpenTUI upgrade.

### 3.5 Config and completions

- **Config:** validate that malformed applists (wrong types, an unknown `version`, a non-list under a plugin key) produce clear errors and non-zero exit. Idempotent `init` (mtime unchanged on second run).
- **Completions:** `test/unit/completions/model.test.ts` checks each slot rule once on the completion model (ADR 0088): the root's words, each verb's flags, the bundle name lookup, the shell names and the noun flags, for every built-in, the composite and a synthetic subtyped plugin. `test/unit/completions/renderers.test.ts` checks that each shell's script dispatches every model node, covers the shell-specific parts (headers, file completion after `--applist` and `--log`, the retired spellings), and asserts the escaped form of a fixture model whose descriptions hold `' " \ $ [ ] :`. `test/integration/completions/bash-live.test.ts` sources the bash script and calls its real `_macup`, `zsh-live.test.ts` runs the zsh `_macup` inside a completion widget in a `zpty` where zsh is installed, `lookup.test.ts` runs the bounded bundle name lookup under `/bin/sh` and each shell's lookup helper in that shell, and `shellcheck.test.ts` runs the shipped and fixture scripts through shellcheck, `zsh -n` and, where fish is installed, `fish -n`. There are no committed golden snapshots.

---

## 4. Mocking strategy

### Subprocess layer

Plugins never call `execa` directly. Every external call goes through an injected `ExecRunner` (`apps/cli/src/plugins/types.ts`) reached as `ctx.exec`. Tests pass a `FixtureExecRunner` (`apps/cli/src/exec/fixtures.ts`) seeded from a JSON recording, so no process is spawned and the exact argv is matched against the fixtures.

```ts
import { FixtureExecRunner, loadFixtures } from '../../../src/exec/fixtures';

const fixtures = await loadFixtures('test/fixtures/recordings/brew.json');
const exec = new FixtureExecRunner({ fixtures, onPath: ['brew'] });
```

A fixture miss throws, so a miswired call fails loudly. `onPath` controls which binaries `check()` sees as installed.

For spawned tests that need to observe real argv, use **PATH stubs**: write a tiny shell script to a temp `bin/` dir, make that dir the whole `PATH`, and have it log its arguments to a file the test reads back (`test/e2e/stub-path.ts`, `test/fixtures/stub-brew.ts`).

### Filesystem

- Use `mkdtemp()` for a fresh sandbox per test.
- Point `HOME` and `XDG_CONFIG_HOME` inside the sandbox.
- Never write outside the sandbox.

### TTY / interactivity

- In tests, stdin/stdout are not TTYs, so non-interactive paths run by default.
- TTY-dependent streaming output is covered by `test/integration/exec/streaming.pty.test.ts`, which drives a real pty through `node-pty`. It skips where no pty can be opened, and fails instead when `CI` is set.
- The prompts (`apps/cli/src/ui/prompt.ts`) take their streams and signal source as arguments, so `test/unit/ui/prompt.test.ts` drives them with injected keys. A command's prompt is injected into its pure function (`runCleanup`, `runRestore`), so its decisions are tested without a terminal.

### Network

- No test makes a real network call. Any code path that would (e.g., `brew update`, `npm registry`) must go through a mockable wrapper.

---

## 5. Assertions: go deeper than exit code

Weak tests assert only `exitCode === 0`. Strong tests assert the observable effect:

- **Subprocess calls:** `expect(brewUpgrade).toHaveBeenCalledWith(['jq'], { dryRun: true })`
- **Stdout shape:** `expect(stdout).toContain('Upgraded 3 of 4')` and parse structured output when possible
- **Stderr for errors:** error messages go to stderr; assert the channel
- **File side effects:** applist written with expected shape (parse and compare, don't grep)
- **No unintended mutation:** assert that files not involved in the test path were not modified

---

## 6. CI/CD

Existing workflow: [.github/workflows/ci.yml](../.github/workflows/ci.yml).

**Required stages on every PR:**

1. **Lint:** `pnpm lint` (biome check .)
2. **Typecheck:** `pnpm typecheck` (turbo run typecheck)
3. **Test:** `pnpm test` (turbo run test: unit + integration + regression)
4. **Build:** `pnpm build` (turbo run build) to catch bundler regressions
5. **Compile smoke:** `pnpm --filter macup build:binary` then `pnpm --filter macup test:e2e` (the `compile-smoke` job), the one stage that runs the packaged binary
6. **Docs visual snapshots:** `pnpm --filter docs test:visual` in the pinned Playwright container (ADR 0019)

Coverage is not measured in CI today, and no coverage provider is installed.

**Runners:** the test and compile-smoke jobs run on `macos-latest`; lint, build and the docs jobs run on `ubuntu-latest`.

**Nightly (optional):** smoke test that shells out to real `brew --dry-run` to catch upstream changes. Must not run on PRs, nightly only.

**Quality gates on `main`:**
- All required stages green

---

## 7. Flake prevention and performance budgets

**Determinism:**
- Set `LC_ALL=C`, `TZ=UTC`, `NO_COLOR=1`, `CI=true` in the test environment
- Sort unordered lists before asserting
- Don't assert on timing-dependent output (spinners, progress bars)
- Never `sleep` in tests; if something is async, await the promise

**Isolation:**
- Fresh `mkdtemp()` per test, never share `/tmp` paths
- Reset module mocks between tests (`vi.resetModules()` where needed)
- Stub every external command used on the code path; assert the stub was called so a miswired `PATH` fails loudly

**Budgets:**
- Unit file: < 1 s
- Integration file: < 5 s
- E2E suite total: < 30 s
- Full `vitest run`: < 60 s on a laptop

---

## 8. Security and supply chain

- **Lockfile integrity:** `pnpm install --frozen-lockfile` in CI
- **Not in CI yet:** secret scanning (gitleaks) and a dependency audit (`pnpm audit --prod`)
- **Provenance:** if publishing to npm, enable `--provenance`

---

## 9. Release validation

- `macup --version` prints semver matching `package.json`
- Built binary (`apps/cli/dist/cli.mjs`) starts and prints `--help` in under 500 ms
- Shell completions regenerated when the CLI surface changes
- Tag build runs the full test suite before publishing

---

## 10. Open decisions

These affect test design and should be resolved and documented:

- **Minimum coverage target:** start where current coverage lands and ratchet by +2% per month, or pick an explicit floor (e.g., 75% lines)?
- **Nightly real-`brew` smoke tests:** enable with `--dry-run` to catch upstream regressions, or stay fully hermetic?
- **TTY behavior:** if the prompt driver is injected, are interactive tests still valuable, or does unit-level coverage of the prompt driver suffice?

---

## 11. Contributor checklist

For any PR that changes behavior:

- [ ] Unit test added or updated for the new logic
- [ ] Integration or e2e test covers the user-visible change
- [ ] `pnpm lint && pnpm typecheck && pnpm test` passes locally
- [ ] Regression test added if this fixes a reported bug
- [ ] No test introduces a real network, real `$HOME`, or real package-manager call
