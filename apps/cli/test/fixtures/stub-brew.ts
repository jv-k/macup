/**
 * A PATH directory holding one stub `brew`, for regression tests that spawn
 * the built CLI.
 *
 * The registry keeps only the plugins whose binary is on PATH, so a PATH of
 * just this directory leaves exactly one backend: the run never reaches the
 * machine's real Homebrew, and what is "installed" is fixed by the stub.
 * Spawn the CLI with `process.execPath`, because `node` is not on this PATH.
 */

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Answers every brew invocation the scan makes. `leaves` is what init files
// for formulas (#128, ADR 0051), so the stub's `list` carries a dependency
// (pcre2, pulled in by ripgrep) that `leaves` leaves out: the assertions
// below prove the closure is filtered, not merely tolerated. Anything else
// exits 0 with empty output, so an added call shows up as a missing package
// rather than a hang.
export const BREW_STUB = `#!/bin/sh
case "$*" in
  "list --versions")            printf 'ripgrep 14.1.0\\nfd 10.1.0\\npcre2 10.44\\n' ;;
  "leaves")                     printf 'ripgrep\\nfd\\n' ;;
  "outdated --json=v2 --formula") printf '{"formulae":[],"casks":[]}' ;;
  "list --cask --versions")     printf 'firefox 130.0\\n' ;;
  "list --cask")                printf 'firefox\\n' ;;
  "outdated --json=v2 --cask")  printf '{"formulae":[],"casks":[]}' ;;
  *)                            : ;;
esac
exit 0
`;

/** Write the stub under `dir/bin` and return that directory, for use as PATH. */
export function stubBrewPath(dir: string): string {
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  const brew = join(bin, 'brew');
  writeFileSync(brew, BREW_STUB, 'utf8');
  chmodSync(brew, 0o755);
  return bin;
}
