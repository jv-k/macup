# Contributing

macup is a plugin-based CLI that installs bundles of packages for your workflows, and keeps every
package on your Mac up to date from one place (Homebrew, npm, pnpm, pip, Go, Cargo,
App Store, Xcode, system updates). It is TypeScript, ESM, pnpm, Node >= 20, and darwin-only.
Read [CLAUDE.md](CLAUDE.md) first. It is written for coding agents, but it is also the
shortest map of where each fact lives. Read
[docs/CODING_STANDARDS.md](docs/CODING_STANDARDS.md) for the code rules, and
[docs/README.md](docs/README.md) for the index of the contributor docs. The user docs are at
[macup-docs.vercel.app](https://macup-docs.vercel.app), with their source in
`apps/docs/content/docs/`. This file covers how a change moves from intent to a merged commit.

## Spec-to-code workflow

macup follows the playbook pipeline in
[spec-to-code-workflow.md](https://github.com/jv-k/engineering-playbook/blob/main/conventions/spec-to-code-workflow.md):
discovery, then a spec, then a reviewed design, then contract-first interfaces, then a
build in vertical slices, then CI gates and a definition of done. Each step has a gate.
The repo maps onto that pipeline with real artifacts.

| Pipeline step | macup artifact |
|---|---|
| PRD / spec (the what and why) | [docs/PRD.md](docs/PRD.md) |
| Design doc / RFC (the how, reviewed) | `docs/superpowers/specs/*-design.md` |
| Build plan (steps, in order) | `docs/superpowers/plans/*` |
| Definition of done (acceptance as tests) | [docs/TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md) |

Write a design doc under `docs/superpowers/specs/` before code that adds or changes a
feature, then a plan under `docs/superpowers/plans/` that breaks it into reviewable
steps. The design is the gate: agree the approach before building against it.

### Contract-first

Pin the interface before building either side against it. macup's contract is two files:

- [apps/cli/src/plugins/types.ts](apps/cli/src/plugins/types.ts): the `Plugin` interface, plus
  `PluginManifest`, `PluginCapabilities`, `ExecRunner`, and the package and status types
  every plugin returns.
- [apps/cli/src/config/schema.ts](apps/cli/src/config/schema.ts): the Zod schemas (`ApplistSchema`,
  `ApplistKeySchema`) that define the shape of `applist.yaml`.

A new plugin obeys the `Plugin` interface and the manifest schema. A change to the
config shape changes the Zod schema first, then the code that reads it. Adding a package
manager is a one-file plus one-line change: a new `apps/cli/plugins/<id>.ts` and its registration
in [apps/cli/src/plugins/registry.ts](apps/cli/src/plugins/registry.ts). See
[apps/cli/plugins/README.md](apps/cli/plugins/README.md) for the plugin author contract. A plugin
that tracks packages also adds its key to `ApplistKeySchema` in `schema.ts`, and its
description in `apps/cli/src/meta.ts`. `ApplistSchema` builds its package blocks from
`ApplistKeySchema`, so it needs no edit of its own. Help, completions and the `all` plugin
pick up a new plugin with no other edit.

## Development

Development needs Node 20 or later, pnpm 10, and Bun 1.3.14 or later.
`pnpm --filter macup dev` runs the CLI under Bun, and `pnpm test` runs the dashboard suite
with `bun test`. `pnpm test` also needs `fish` and `shellcheck` (`brew install fish shellcheck`).

```bash
git clone https://github.com/jv-k/macup.git
cd macup
pnpm install
touch /tmp/scratch.yaml                                            # a scratch applist
pnpm --filter macup dev -- brew list --applist /tmp/scratch.yaml   # run the CLI from source under Bun
pnpm --filter macup build:binary darwin-arm64                      # bun build --compile to one binary
```

Give a run from source a scratch applist with `--applist`. Without it, the CLI reads and
writes your own `~/.config/macup/applist.yaml`, so a `track` or a `pin` changes your real list.
A named applist must exist already, so the block creates it first.

Run these before opening a PR:

| Command | What it checks |
|---|---|
| `pnpm lint` | biome lint and format check across the repo |
| `pnpm typecheck` | `tsc --noEmit`, strict mode |
| `pnpm test` | vitest, then `bun test`: unit, integration, regression, conformance, dashboard |
| `pnpm build` | `tsup` workspace bundle to `dist/cli.mjs`, which the regression suite and the docs site read |
| `pnpm shellcheck` | shellcheck on tracked `*.sh` files (dev and QA scripts) |
| `pnpm adr:check` | ADR numbering, structure and index sync |
| `pnpm deslop:lint <files>` | the writing-style gate on the prose you changed |

`pnpm lint:fix` and `pnpm format` apply fixes. Bare `pnpm --filter macup dev` opens the
dashboard. The definition of done for a behavior change is a green test, not an opinion: see
the contributor checklist in [docs/TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md).

Open issues and PRs through the templates in `.github/ISSUE_TEMPLATE/` and
`.github/PULL_REQUEST_TEMPLATE.md`. Lead the PR body with what changed and why, and link
the spec or issue it closes.

## Merge policy

Commits use [Conventional Commits](https://www.conventionalcommits.org):
`type(scope): summary`. A CI gate in
[.github/workflows/commits.yml](.github/workflows/commits.yml) enforces the format
per-commit on every PR. The one exception is an `integration/*` branch merging into `main`,
whose commits already passed the gate on their own PRs (ADR 0025). Merge commits are skipped by the gate, so all merge methods
(merge, squash, rebase) stay enabled on the repository. The check runs against the
individual commits in the branch, not the merge.

Keep each PR to one logical change.

## Deslop hook

This project has a de-slop writing gate. The local pre-commit hook and
`pnpm deslop:lint` run the deslopper, which needs `uv`/`uvx` on PATH. Install it
([uv install docs](https://docs.astral.sh/uv/getting-started/installation/)) if you want
the hook to run. Do not skip the hook with `--no-verify`
([CODING_STANDARDS.md](docs/CODING_STANDARDS.md)). The CI gate runs the same lint on every
PR except an `integration/*` branch merging into `main`. Write prose in the
de-slop style in
[writing-style.md](https://github.com/jv-k/engineering-playbook/blob/main/conventions/writing-style.md).
