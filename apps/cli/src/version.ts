/**
 * Static import so every bundler on the ship path (tsup for dist,
 * bun --compile for the single binary) inlines the version at build
 * time. A runtime createRequire('../package.json') lookup has no file
 * to resolve inside the compiled binary.
 *
 * The build tag comes the same way: each bundler defines `__MACUP_COMMIT__`
 * as the commit it builds (`scripts/build-commit.ts`). Run from source
 * (`bun src/cli.ts`, the tests) nothing defines it, so there is no tag.
 *
 * @module
 */
import pkg from '../package.json';

declare const __MACUP_COMMIT__: string | undefined;

/** The running version, read from the bundled package manifest. Reported by `--version` and the docs metadata. */
export function getVersion(): string {
  return pkg.version;
}

/** The short hash of the commit this build comes from, or `undefined` when run from source. */
export function getCommit(): string | undefined {
  return typeof __MACUP_COMMIT__ === 'string' ? __MACUP_COMMIT__ : undefined;
}

/**
 * The version with its build tag, as people read it: `1.0.0 (abc1234)`, or
 * the bare version when there is no tag. Only for display: self-update and
 * the run log compare and record `getVersion()`.
 */
export function getVersionLabel(commit: string | undefined = getCommit()): string {
  return commit === undefined ? getVersion() : `${getVersion()} (${commit})`;
}
