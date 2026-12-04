# ADR 0070: The npm packages are staged from the private workspace package, and the launcher names itself to the binary

> Status: proposed · Date: 2026-12-03 · Deciders: John Valai

## Context

ADR 0065 makes the compiled binary the only artefact. npm gets a `macup` launcher and one binary
package for each architecture. It leaves open three things that are hard to change once a release
is public.

- The names of the binary packages. A published npm name cannot be taken back.
- Where the three manifests come from. `apps/cli/package.json` describes the workspace: its
  `exports` give the docs site `macup/meta`, and its dependencies serve the tsup bundle that the
  regression suite spawns. None of that belongs in a published package.
- How self-update finds the package manager. ADR 0069 reads the path macup runs from. Under the
  launcher, that path is the compiled binary inside the launcher's `node_modules`. pnpm 11 links a
  global package into its shared store, so the binary's resolved path has no `global` segment.
  Only the path the bin shim named shows it, and that path belongs to the launcher.

## Decision

- The binary packages are unscoped: `macup-darwin-arm64` and `macup-darwin-x64`, the names the
  release assets already use. A scope would need an npm organisation as well as a token.
- `apps/cli/package.json` is `private`. Nothing publishes it. `apps/cli/scripts/stage-npm.ts`
  writes the three packages to `apps/cli/dist/npm/` from the compiled binaries, the launcher
  source `apps/cli/npm/launcher.cjs`, and the version and metadata of `apps/cli/package.json`.
  The launcher's manifest has `bin`, `os` and the two `optionalDependencies`, each pinned to that
  same version. It has no `exports`, `dependencies` or `engines`.
- The launcher is plain CommonJS with no dependencies. It sets `MACUP_LAUNCHER` to its own script
  path, as the shim gave it, when it starts the binary. Self-update reads that path before its own.
  A binary that a launcher started is never an unowned binary, so self-update never replaces a file
  inside a package manager's tree.
- tsup stays, for the workspace bundle only (ADR 0065 allows this).

## Alternatives

- **Scoped names (`@macup/darwin-arm64`).** They group well on npm. They need an npm organisation
  that does not exist yet, and they add nothing that the unscoped names miss.
- **Publish `apps/cli` with `publishConfig` overrides.** This keeps one manifest. pnpm can
  override `exports` and `bin` at publish time, but the dependencies would still install for every
  user. The workspace and the launcher would also share one file that has two jobs.
- **Teach the channel rules the pnpm 11 store layout instead of the handshake.** The store path
  does not say whether the install is global or project-local. A wrong guess runs a global upgrade
  for a project's copy.

## Consequences

- The release publishes the arm64 package, then the x64 package, then the launcher, all from the
  tarballs the build job packed. The stager writes that order to `dist/npm/publish-order.txt`, and
  the release and `apps/cli/scripts/npm-smoke.sh` read it from there. `npm-smoke.sh` runs the same
  staging, a dry publish and a global install in CI's `compile-smoke` job and in the release.
- `MACUP_LAUNCHER` is a contract between two files that ship together at one version. It is
  internal, so the env var reference does not list it.
- A user who runs `npm publish` in `apps/cli` gets a refusal, not the old bundle.
- `docs/qa/self-update/e2e-npm.sh` stages the packages with `stage-npm.ts` at 1.0.0 and 1.0.1 and
  publishes them to a local registry, so the self-update proof runs against the published shape.
