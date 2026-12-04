// #438: bash's `_macup` is the one completion function that runs outside a
// completion widget, so this drives the shipped script the way TAB does:
// source it in the bash macOS ships, set COMP_WORDS and COMP_CWORD, call
// `_macup`, and read COMPREPLY. Each case is a slot bash missed before the
// renderers read the one completion model.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { completionScript } from '../../../src/completions';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';

const run = promisify(execFile);
const BASH = '/bin/bash';

let dir: string;
let script: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'macup-bash-live-'));
  script = join(dir, 'macup.bash');
  await writeFile(script, completionScript('bash', BUILTIN_PLUGINS));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** What `_macup` offers for `words`, the last of which is the word under the cursor. */
async function complete(words: readonly string[]): Promise<string[]> {
  const quoted = words.map((w) => `'${w}'`).join(' ');
  const { stdout } = await run(BASH, [
    '-c',
    `source "$1"; COMP_WORDS=(${quoted}); COMP_CWORD=${words.length - 1}; _macup; printf '%s\\n' "\${COMPREPLY[@]}"`,
    'bash',
    script,
  ]);
  return stdout.split('\n').filter(Boolean);
}

describe.skipIf(!existsSync(BASH))("bash's _macup", () => {
  it.each([
    ['the composite', ['macup', 'al'], ['all']],
    ['the shells after a shell noun', ['macup', 'completions', ''], ['zsh', 'bash', 'fish']],
    [
      "the shells and init's flags after init",
      ['macup', 'init', ''],
      ['zsh', 'bash', 'fish', '--dry-run', '--force', '--prune'],
    ],
    [
      "a noun's flags past its first slot",
      ['macup', 'outdated', '--json', '--'],
      ['--json', '--changes', '--notify', '--applist', '--log', '--theme'],
    ],
    [
      'the global flags with their one-letter aliases',
      ['macup', '-'],
      [
        '--help',
        '-h',
        '--version',
        '-v',
        '--verbose',
        '-V',
        '--debug',
        '-D',
        '--applist',
        '--log',
        '--theme',
      ],
    ],
  ])('offers %s', async (_, words, offered) => {
    expect(await complete(words)).toEqual(offered);
  });
});
