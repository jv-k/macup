# ADR 0065: The compiled binary is the only artefact, and npm installs it through a launcher

> Status: accepted · Date: 2026-12-01 · Deciders: John Valai

## Context

macup ships two artefacts. The npm package holds a tsup bundle that runs on Node 20 or later
(ADR 0015, ADR 0020). The Homebrew tap holds a single binary from `bun build --compile` (ADR 0007,
ADR 0018). The two run the same source on two runtimes.

ADR 0064 adopts OpenTUI for the dashboard. OpenTUI's native core loads through a foreign function
interface. Under Bun that is stable. Under Node it needs 26.4 or later and the
`--experimental-ffi` flag, and upstream still lists Node compatibility as a milestone. The
published `engines` field is `bun >=1.3.14, node >=26.4.0`. A Node 20 bundle cannot load it.
`bun build --compile` embeds the native library, and upstream documents that path.

The npm package also exports `macup/meta`, which the docs site reads at build time through the
workspace. Nothing outside the repo is known to import it.

## Decision

The Bun-compiled binary is the only artefact macup ships. There is one runtime, and it is the one
inside the binary.

- Each architecture gets its own npm package holding the binary: darwin-arm64 and darwin-x64.
- The `macup` npm package becomes a small launcher. It lists the two binary packages as optional
  dependencies with `os` and `cpu` fields, so the package manager installs the matching one, and
  its `bin` entry runs that binary.
- The Homebrew tap keeps installing the same binary.
- The Node 20 floor of ADR 0020 goes away. The launcher needs only enough Node to start a child
  process, and the source no longer has to run on Node in production.
- `macup/meta` leaves the published package. The docs site imports it through the pnpm workspace.
- This change ships alone, before any dashboard code depends on it.

This supersedes ADR 0015 and ADR 0020. It extends ADR 0007 from one distribution path to the only
one, and it changes the npm half of ADR 0018.

## Alternatives

- **Raise the Node floor to 26.4 and re-run with `--experimental-ffi`.** Keeps the JS bundle. It
  rests on an experimental Node API, drops every Node release below 26.4, and tests a different
  FFI backend from the one the tap ships.
- **Dashboard in the binary only, wizard in the npm bundle.** No change to npm users. It keeps
  two interactive surfaces alive for good, which ADR 0064 set out to end.
- **Ship Bun as a dependency and run the source with it.** Avoids per-architecture packages. It
  adds a runtime download to every install and leaves the native library loose on disk.

## Consequences

- One runtime to test and support. A bug cannot depend on which install path the user took.
- An npm install downloads a binary of tens of megabytes, where it used to download a small
  bundle. Package managers that skip optional dependencies leave the launcher with nothing to
  run, so the launcher must say so plainly.
- The release pipeline publishes three packages and must keep their versions in step. npm
  provenance applies to each.
- The source still runs on Node under vitest, so it must not take a Bun-only API outside the
  dashboard path.
- `tsup` stays only if a build step still needs it, for example for `macup/meta` in the
  workspace. Otherwise it is removed.
- A third party that imported `macup/meta` from npm loses it. None is known.
