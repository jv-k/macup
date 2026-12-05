import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { completionScript } from '../../../src/completions';
import { renderBash } from '../../../src/completions/bash';
import { renderFish } from '../../../src/completions/fish';
import { renderZsh } from '../../../src/completions/zsh';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { HOSTILE_MODEL } from '../../fixtures/completion-model';

// #52: the generated bash completion (including the per-subcommand flag cases)
// must stay shellcheck-clean. This guards the real shipped output — built from
// the actual builtin plugins — at the same severity the repo's `pnpm shellcheck`
// gates on. zsh and fish are dialects shellcheck cannot parse, so each is held
// to its own parser instead (#347): `-n` reads the script and runs none of it.
//
// #438: each shell also parses the script for the escaping fixture, whose every
// description holds ' " \ $ [ ] :, so an escape that is wrong for its quoting
// context fails here as a syntax error.

const has = (bin: string, args: string[]) => {
  try {
    execFileSync(bin, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

const checks = [
  ['bash', has('shellcheck', ['--version']), 'shellcheck', ['--shell=bash', '--severity=warning']],
  ['zsh', has('zsh', ['-c', 'true']), 'zsh', ['-n']],
  ['fish', has('fish', ['-c', 'true']), 'fish', ['-n']],
] as const;

const scripts = {
  bash: { shipped: completionScript('bash', BUILTIN_PLUGINS), fixture: renderBash(HOSTILE_MODEL) },
  zsh: { shipped: completionScript('zsh', BUILTIN_PLUGINS), fixture: renderZsh(HOSTILE_MODEL) },
  fish: { shipped: completionScript('fish', BUILTIN_PLUGINS), fixture: renderFish(HOSTILE_MODEL) },
};

describe('the completion scripts parse in their shells', () => {
  for (const [shell, available, bin, args] of checks) {
    it.skipIf(!available).each(['shipped', 'fixture'] as const)(
      `${shell}: the %s script passes ${bin} ${args.join(' ')}`,
      (which) => {
        const file = join(mkdtempSync(join(tmpdir(), 'macup-completion-')), `macup.${shell}`);
        writeFileSync(file, scripts[shell][which]);
        // Throws (fails the test) on any finding, or any syntax error.
        execFileSync(bin, [...args, file], { stdio: 'pipe' });
      },
    );
  }
});
