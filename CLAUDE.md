# macup: agent instructions

Read this before changing anything in the repo.

## What this is

A plugin-based CLI that installs bundles of packages for your workflows, and keeps every package on your Mac up to date from one place: Homebrew, npm, pnpm, pip, Go, Cargo, the App Store, Xcode, and macOS updates. The repo is a pnpm + Turborepo monorepo; the CLI lives in `apps/cli/` and publishes as `macup`.

## Stack

TypeScript (ESM, `target: es2022`), pnpm@10.33.1, darwin-only. Development needs Node 20, the version CI runs. The shipped binary needs no Node (ADR 0065). Tooling: biome (lint + format), vitest (test), tsup (bundle), turbo (task runner), shellcheck (completions). A `bun build --compile` single-binary path also ships.

The house stack is the playbook's [JS TUI utility stack](https://github.com/jv-k/engineering-playbook/blob/main/stacks/js-tui.md), adopted in ADR 0026. It is the default for a choice not yet made. Record any divergence from it as an ADR here, which wins over the menu entry.

## Source of truth

Each fact lives in one place. Read it there rather than trusting a copy.

- Coding standards: `docs/CODING_STANDARDS.md`
- Contracts: `apps/cli/src/plugins/types.ts` (the `Plugin` interface) and `apps/cli/src/config/schema.ts` (the zod applist schema)
- Chokepoint: `apps/cli/src/plugins/registry.ts` (the closed `BUILTIN_PLUGINS` set, OS + PATH filtering)
- Plugin authoring: `apps/cli/plugins/README.md`
- Testing: `docs/TESTING_STRATEGY.md`
- Product intent: `docs/PRD.md`
- Decisions: `docs/adr/`
- Writing style (de-slop for everything you generate): [writing-style.md](https://github.com/jv-k/engineering-playbook/blob/main/conventions/writing-style.md)

## The loop

Spec the unit, then add one plugin file plus one `BUILTIN_PLUGINS` line in `apps/cli/src/plugins/registry.ts`, then write an integration test driving the plugin against the FixtureExecRunner (no live subprocess), then run `pnpm lint && pnpm typecheck && pnpm test` from the repo root, then review the diff. Keep each step small enough that the diff is reviewable and the tests prove it.

Adding a package manager is a one-file plus one-line change: a new `apps/cli/plugins/<id>.ts` and its registration. No edits to dispatch, help, completions, or conformance. A plugin that tracks packages also adds its applist key in `apps/cli/src/config/schema.ts`.

## Decisions

A choice that constrains future work, is hard to reverse, or would later make someone ask "why is it like this?" earns an ADR. That test and the procedure live in ADR 0001. Copy `docs/adr/0000-template.md` to the next number, fill Context, Decision, Alternatives, and Consequences, set the status and date, then add the index row in `docs/adr/README.md`. Run `pnpm adr:check`: it gates structure, sequential numbering, and index sync, and CI runs it on every push. It cannot tell when an ADR is missing, so that call is yours.

## Agent skills

### Issue tracker

Issues live in `jv-k/macup`'s GitHub Issues, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The mattpocock/skills defaults, unprefixed (`needs-triage`, `ready-for-agent`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Don't

- Don't bypass `ExecRunner` (`apps/cli/src/exec/run.ts`) with direct `execa` or `child_process`. It carries dry-run, logging, and redaction, and the hermetic tests depend on it.
- Don't hand-edit `apps/cli/dist/` or generated shell completions. Rebuild them.
- Plugins throw `ErrPluginUnavailable` from `check()`, not a bare `Error`. The host's `all` fan-out (`apps/cli/src/commands/composite.ts`) catches that to skip a missing plugin.
- Don't add a doc that restates `apps/cli/plugins/README.md` or `docs/CODING_STANDARDS.md`. Point at it.
- darwin-only. The 1.0 built-ins are `supportedOS: ['darwin']`.

Keep this file short. When it goes stale it makes the agent build the wrong thing.
