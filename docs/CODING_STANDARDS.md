# Coding Standards

macup is a TypeScript/ESM CLI targeting Node ≥ 20 (and a `bun build
--compile` single-binary path). It lives in `apps/cli/` of a pnpm +
Turborepo monorepo; the `src/` and `test/` paths below are relative to
that package. Standards below reflect the conventions already in the
tree. New code should match, not invent.

## Style

### TypeScript

- **Strict mode, ESM, `target: es2022`.** No `any` without a comment
  naming the specific third-party gap. No `@ts-ignore`. Use
  `@ts-expect-error` with a reason.
- **Imports:**
  - Node builtins use the `node:` prefix (`import fs from 'node:fs'`).
  - Relative imports are extensionless (match surrounding files).
  - No deep imports into `node_modules` subpaths that aren't part of a
    package's declared `exports`.
- **Naming:**
  - Files: kebab-case (`registry.ts`, `init-scaffold.ts`).
  - Types / classes / zod schemas: `PascalCase` (`Plugin`,
    `ApplistSchema`, `ErrPluginUnavailable`).
  - Functions / variables: `camelCase`.
  - Constants that are genuinely module-level config:
    `UPPER_SNAKE_CASE`.
  - CLI flag names: `--kebab-case`.
  - Applist keys: lowercase plugin ids, nested by subtype
    (`brew.formulas`, `npm`), matching `ApplistKeySchema`.
- **Subprocess:** every shell-out goes through `src/exec/run.ts`. Do
  NOT `import execa` directly in feature code. The wrapper is where
  `--dry-run`, `--log`, and redaction live.
- **YAML:** use the `yaml` package's `Document` API (`parseDocument`)
  for any mutation of `applist.yaml`. Comment preservation is a shipped
  guarantee (see section 5.2 of the PRD); plain `YAML.parse` →
  `YAML.stringify` drops comments and is a regression.
- **Schema:** every external input (applist, plugin manifest) is validated through a zod schema. Never `JSON.parse` →
  cast.
- **Biome:** runs in CI (`pnpm lint`). Inline `// biome-ignore
  lint/<rule>: <reason>` only with a real reason. Never blanket-disable
  unless the rule's suppression applies uniformly to the file.

### CLI / UX discipline

- **User output** goes through the helpers in `src/ui/`, not raw
  `console.log`. Prompts use `ui/prompt.ts` and waits use `ui/spinner.ts`
  (ADR 0081); plain output uses the project's log helpers.
- **Exit codes** come from `MacupError#exitCode` (see `src/errors.ts`).
  New failure modes add a `MacupError` subclass (e.g.
  `ErrPluginUnavailable`, `ErrInvalidConfig`, `ErrBackupNotFound`)
  rather than throwing a bare `Error`.
- **TTY-awareness**: the dashboard opens only when `process.stdin` and
  `process.stdout` are both a TTY; piped / non-TTY invocations print a
  one-line hint and return (see `src/cli/main.ts`). Never prompt under
  pipes: a prompt with no terminal answers at once (ADR 0081).
- **Errors to stderr, normal output to stdout** so users can pipe
  `list --json` cleanly.
- **`NO_COLOR` / piping** must strip ANSI. The UI layer already
  handles this; new output paths must not bypass it.
- **Colours and glyphs come from `src/ui/theme.ts`** (ADR 0064). A
  renderer names a role (`good`, `muted`, `section`) and a `GLYPHS`
  entry; it never writes an escape code, a picocolors call or a status
  character of its own, so every theme restyles it.
- **`--dry-run` is first-class.** Every filesystem / git / network /
  package-manager call must be gated by the dry-run check. No
  exceptions.

### Comments

- Document **why**, not what. Named functions and typed parameters
  already state the "what."
- Non-obvious invariants (plugin ordering in `all`, backup-before-mutate
  contract, XDG fallback order, legacy path migration) deserve inline
  comments.
- Remove stale comments rather than layering corrections.
- **Exported declarations in `src/` and `plugins/` carry JSDoc, and contract
  types document their fields too.** Enforced by `test/unit/jsdoc-coverage.test.ts` rather than
  by review (#43): it walks the TypeScript AST and names the file, line, and
  symbol still missing one. Two levels, deliberately different in reach. Every
  exported function, class, interface, type, and const needs a block, while
  field- and method-level docs are required in the contract files that test
  lists (`plugins/types.ts`, `config/schema.ts`, and the rest). On an internal
  report shape, per-field prose would restate the signature, which the rule
  above forbids. Prefer one line saying *why*; a deliberate omission goes in
  that test's `EXEMPT` map with a reason.
- **Every file under `src/` and `plugins/` opens with a `@module` block**, also
  enforced by that test, and a function that can throw carries `@throws`. A
  caller cannot see a throw in a signature, so an untagged one is a surprise at
  runtime. The check reaches exported functions, exported arrow consts, public
  methods, and object-literal members (a plugin's `check`, `list`, and the
  rest, whether method shorthand or an arrow). It reads only throws in a
  function's own body, since one inside a callback it returns belongs to that
  callback. A plugin method that throws only through a helper needs no tag of
  its own: the `@throws` on the `Plugin` interface method it implements is the
  contract (`.out-of-scope/transitive-jsdoc-throws.md`).
- **One paragraph for a symbol, as many as it needs for a file.** #43 asked for
  no multi-paragraph docstrings, which is right for a symbol. If a field needs
  two paragraphs, the design is probably the thing to fix. It is wrong for a
  module header, whose whole job is the context that does not fit anywhere else:
  most headers use more than one paragraph and are better for it. Where
  a symbol genuinely needs the room (the contracts: `Plugin`, `ConfigStore`,
  `ExecRunner`), take it and expect to justify it in review.

## Testing

### Framework

- **vitest** (`pnpm test`). Expected to pass **100%** before any commit
  that changes behaviour.

### Layers

Tests are organised by concern under `test/`:

- `test/unit/` holds pure logic: schema validation, selection
  classifier, comparators, applist mutation.
- `test/integration/` drives plugin behaviour against fixture recordings
  in `test/fixtures/`. A plugin test makes no live subprocess calls. A test
  whose subject is not a plugin may start a real process, never a package
  manager. The completion tests in `test/integration/completions/` do: no
  plugin runs the generated scripts through `ExecRunner`, so the tests run
  them in the shells they target, and through `shellcheck`, `zsh -n` and
  `fish -n`. `docs/TESTING_STRATEGY.md`, section 3.5, describes them.
- `test/regression/` holds one test per historical bug (especially
  completions / zsh edge cases).
- `test/unit/plugins/conformance.test.ts` is a parameterised suite that
  runs the plugin contract against every built-in. New plugins must pass it.
- `test/unit/completions/`, `test/integration/completions/`,
  `test/unit/config/` and `test/integration/config/` cover completion
  output and config load/backup behaviour.
- `test/e2e/` spawns the bun-compiled binary against a PATH of stub package
  managers and tools (gated on `MACUP_E2E_BINARY`; see
  `docs/TESTING_STRATEGY.md`, section 3.3).

### Rules

- Tests never shell out to a real package manager. Mutating a user's
  `brew`/`npm`/`mas` state in CI is strictly off-limits.
- Tests never `cd` into the project checkout. Anything touching the
  filesystem uses `fs.mkdtemp` under `os.tmpdir()`.
- Fixtures live under `test/fixtures/` and are committed.
- Assertions use `expect().toBe()` / `.toEqual()` / `.toMatchObject()`.
  Error-path tests must assert on both the `MacupError` subclass and
  the `exitCode`.

### What requires tests

- Every new CLI flag → args coverage in `test/unit/` or
  `test/integration/` (short form, long form, `--name=value`, error
  paths for missing/empty value).
- Every new `MacupError` subclass → a test exercising the `throw` site
  and asserting the `exitCode`.
- Every new plugin → conformance suite must pass; plus a fixture-backed
  integration test for its list/install/update paths.
- Every new `applist.yaml` field → round-trip test proving byte-equal
  output on unchanged lines + zod acceptance of the new shape.

## Architecture

### Module boundaries

```text
src/cli.ts           process adapter: exits with what main() resolves to
src/cli/main.ts      entrypoint: arg parsing + dispatch; does not implement
src/commands/        one file per subcommand; thin glue to plugins/config
src/plugins/         plugin contract + registry (plugin files live in plugins/),
                     and host modules that sit below commands/
  types.ts           Plugin interface, manifest schema, shared types
  registry.ts        enumerates built-ins, filters by OS + PATH
  selection.ts       pin/skip resolver (pure)
  defaults.ts        defaultCheck(): the shared PATH availability probe
  operations.ts      the verbs as operations returning data (ADR 0054), and
                     the Backend batch, runBatch (ADR 0052)
  run.ts             the Install run / Update run: plan, then apply, in one
                     order for every surface (ADR 0087)
  detect.ts          the read-only detection pass `init`, `diff` and
                     `bundle create` use
  mutation-report.ts the end-of-run mutation report and its renders
plugins/             one file per plugin (sibling of src/, not under it)
  brew.ts / npm.ts / pnpm.ts / pip.ts / go.ts / cargo.ts / appstore.ts /
  xcode.ts / system.ts (mas.ts is a shared helper, not a plugin)
src/commands/composite.ts  the `all` host surface: the list fan-out, and
                            install and update through the run, built over
                            the real plugins rather than a plugin of its own
                            (ADR 0053)
src/bundles/         bundle schema, catalog, state, and the bundle verbs
src/config/          applist.yaml schema, XDG paths, backup/restore
src/exec/            subprocess wrapper (run.ts) — central shell-out path
src/ui/              output helpers, pickers, pager, the stream sink
src/errors.ts        MacupError + typed subclasses
```

Rules:

- **`src/cli/main.ts` dispatches; it does not implement.** New behaviour
  goes into a command module or a plugin; the entrypoint just routes.
- **Adding a package manager = one new file in `plugins/` + one line in
  `src/plugins/registry.ts`'s `BUILTIN_PLUGINS`.** No edits to dispatch,
  help, completions, or conformance tests. A plugin that tracks packages
  also adds its applist key to `ApplistKeySchema` and `ApplistSchema` in
  `src/config/schema.ts`.
- **`src/bundles/` never imports from `src/commands/`.** A helper both
  layers need moves below `commands/`, even when it imports `ui/` or
  `runtime`. `detect.ts` (#399) and `mutation-report.ts` (#426) moved into
  `src/plugins/` this way. `test/unit/bundles/layering.test.ts` is the
  record of this rule and fails on an upward import.
- **Config precedence is invariant:** CLI > env > default
  (`src/config/paths.ts`). Don't reorder.
- **Backups before mutations:** any write to `applist.yaml` goes
  through the backup-creating helper first. Atomic write via a temp
  file and rename, never in-place truncation.
- **Plugin availability is typed:** a plugin whose binary is missing or
  whose OS is unsupported throws `ErrPluginUnavailable`; the host's `all`
  fan-out catches this to skip gracefully. Never silently no-op.

### Data-flow conventions

- Typed errors flow up to the error boundary every command is wrapped in
  (`src/cli/error-boundary.ts`), which translates them to a
  human-readable message + `exitCode`.
- Plugin manifests drive completions, help text, and the dashboard's
  tabs. Never hard-code a plugin list outside the registry.
- Dry-run is plumbed through the exec wrapper. If a new step touches
  state and doesn't go through `src/exec/run.ts`, it must honour dry-run
  explicitly.

### Dependencies

- Runtime deps land in `dependencies`; dev-only tools land in
  `devDependencies`. Adding a new runtime dep must be justified in the
  commit body: startup footprint is a watched metric, and the
  `bun build --compile` single-binary path dislikes surprises.
- `pnpm` is the package manager (pinned via `packageManager` in
  `package.json`). Never mix in `npm install` / `yarn` invocations.

## Pull requests

### Title

- **Conventional Commits**, scoped: `<type>(<scope>): <subject>`.
- Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`,
  `build`, `ci`, `chore`, `revert`, enforced per landed commit by
  `.github/workflows/commits.yml`. A PR into `main` may also title
  itself `release:` (see ADR 0025).
- Scope is conventional, not enforced. Use the area label without its
  prefix (`cli`, `tui`, `config`, `plugins`, `bundles`, `testing`,
  `docs`, `ci`, `helpsystem`) or the module you touched (`dashboard`, `ui`,
  `exec`, `adr`, `repo`).
- Imperative mood, lowercase subject, no trailing period, ≤ 70 chars.

### Body

```text
<one-paragraph summary of what and why>

<bullet list of concrete changes, grouped by area if multi-scope>

<behavioural notes / edge cases / precedence rules touched>

Tests: <what was added — file + case count. "Full suite: N/N." when green.>
Lint: clean. Typecheck: clean. Build: ok.

Closes #<issue>.   (or "Refs #<issue>." for partial)
```

- Explain **why** in prose; leave the **what** to the bullets and the
  diff.
- When you hit a subtle bug during the work (e.g. YAML comment drift,
  ESM resolution surprise, zsh completion edge case), document it in
  the body. Future archaeologists look there.
- Reference the issue. PRs without a linked issue need a justifying
  paragraph.

### Hygiene

- No `--no-verify`. Hooks exist for a reason.
- Non-release work uses `feat/*`, `fix/*`, `refactor/*`, or `chore/*`
  branches, opened against the wave's `integration/*` branch, or `main`.
- Keep the PR scoped. If you touch unrelated code while fixing a bug,
  split it into its own PR.

## GitHub issues

### Labels

Pick **exactly one type** + any applicable area and triage labels.

**Type** (one, required):

- `bug`: something isn't working
- `type:feature`: new functionality
- `type:refactor`: code restructuring, no behaviour change
- `type:perf`: performance improvement
- `type:chore`: maintenance, tooling, hygiene
- `documentation`: README / inline docs / CHANGELOG
- `question`: user question, not an action item
- `invalid` / `duplicate` / `wontfix`: closers

**Area** (zero or more):

- `area:cli`, `area:tui`, `area:config`, `area:plugins`,
  `area:bundles`, `area:testing`, `area:ci`, `area:docs`,
  `area:helpsystem`, `area:distribution`, `area:release`

**Priority:**

- `priority:high` / `priority:medium` / `priority:low`

**Status / triage:**

- `needs-triage`: maintainer needs to evaluate this.
- `needs-info`: waiting on the reporter.
- `ready-for-agent`: fully specified, ready for an AFK agent.
- `ready-for-human`: requires human implementation.
- `epic`: tracking issue. The work happens in its children, not here.

### Issue title

- Short, declarative, no type prefix (labels carry the type).
- Good: `--json output for all commands`.
- Avoid: `feat: add json everywhere`.

### Body expectations

- **Bugs:** what you ran, what happened, what you expected, OS + Node
  version, `macup --version` output, a minimal reproducer.
- **Features:** lead with the user-facing problem, then the proposed
  shape. Reference the PRD section this fits into (e.g. `Refs
  docs/PRD.md section 5.8`). Mention alternatives considered.
- Paste output inside fenced blocks; strip ANSI or note that colour is
  relevant.

### Workflow expectations

- An issue names a single outcome. Multi-part proposals get split into
  an `epic` + children before work starts.
- Close with a PR reference (`Closes #N`). If a fix lands without
  closing automatically, comment with the commit SHA and close manually.
