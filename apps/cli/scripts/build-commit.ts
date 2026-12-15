// The commit a build comes from, for the build tag beside the version
// (`src/version.ts`). Both bundlers read it: tsup through tsup.config.ts and
// bun --compile through build-binary.ts, each as the `__MACUP_COMMIT__` define.
import { execFileSync } from 'node:child_process';

/**
 * `MACUP_COMMIT` when set, for a build from a tree with no `.git`; otherwise
 * the short hash of HEAD. `undefined` when neither is there, so the build has
 * no tag rather than a wrong one.
 */
export function buildCommit(): string | undefined {
  const fromEnv = process.env.MACUP_COMMIT?.trim();
  if (fromEnv) return fromEnv;
  try {
    return (
      execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || undefined
    );
  } catch {
    return undefined;
  }
}

/** The define that puts `commit` in the bundle: a JSON string, or `undefined` when there is none. */
export function commitDefine(commit: string | undefined): string {
  return commit === undefined ? 'undefined' : JSON.stringify(commit);
}
