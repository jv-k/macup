import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { generateBashCompletions } from '../../../src/completions/bash';
import { generateZshCompletions } from '../../../src/completions/zsh';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';

// #52: the generated bash completion (including the per-subcommand flag cases)
// must stay shellcheck-clean. This guards the real shipped output — built from
// the actual builtin plugins — at the same severity the repo's `pnpm shellcheck`
// gates on. zsh/fish are dialects shellcheck cannot parse, so only bash is linted.

const has = (bin: string, args: string[]) => {
  try {
    execFileSync(bin, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const hasShellcheck = has('shellcheck', ['--version']);
const hasZsh = has('zsh', ['-c', 'true']);

describe('generated bash completion — shellcheck', () => {
  it.skipIf(!hasShellcheck)('passes shellcheck --severity=warning', () => {
    const dir = mkdtempSync(join(tmpdir(), 'macup-completion-'));
    const file = join(dir, 'macup-completion.bash');
    writeFileSync(file, generateBashCompletions(BUILTIN_PLUGINS));
    // Throws (fails the test) on any finding at warning severity or above.
    execFileSync('shellcheck', ['--shell=bash', '--severity=warning', file], {
      stdio: 'pipe',
    });
  });
});

// #347: shellcheck cannot parse zsh, so the zsh script, with the bundle verbs
// and the name lookup in it, is held to zsh's own parser instead. `-n` reads
// the script and runs none of it.
describe('generated zsh completion — syntax', () => {
  it.skipIf(!hasZsh)('parses under zsh -n', () => {
    const dir = mkdtempSync(join(tmpdir(), 'macup-completion-'));
    const file = join(dir, '_macup');
    writeFileSync(file, generateZshCompletions(BUILTIN_PLUGINS));
    execFileSync('zsh', ['-n', file], { stdio: 'pipe' });
  });
});
