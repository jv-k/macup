// #400: the shells' name lookup runs `macup` at TAB time, so a slow call must
// not block TAB. The bound is one POSIX sh command every generator embeds,
// run here under /bin/sh with a stub `macup` first on PATH. The slow stub
// outlives the test's timeout, so the test passes only because the bound
// kills it: no assertion reads the clock. Each shell's script is then run in
// that shell, to prove its quoting hands the command over intact.
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUNDLE_NAME_LOOKUP } from '../../../src/cli/surface';
import { completionScript } from '../../../src/completions';
import { boundedLookup } from '../../../src/completions/lookup';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { onPath, stubEnv, stubMacup } from './fixture';

const run = promisify(execFile);

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'macup-lookup-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('boundedLookup', () => {
  it.each([
    ['a call that answers in time', 'printf "base\\nweb\\n"', 'base\nweb\n'],
    ['a call that fails', 'echo partial; echo oops >&2; exit 1', ''],
    ['a call slower than the bound', 'exec sleep 600', ''],
  ])(
    'offers what %s prints, and nothing else',
    async (_, body, offered) => {
      await stubMacup(dir, body);

      const { stdout, stderr } = await run('/bin/sh', ['-c', boundedLookup(BUNDLE_NAME_LOOKUP)], {
        env: stubEnv(dir),
      });

      expect([stdout, stderr]).toEqual([offered, '']);
    },
    10_000,
  );

  // zsh's helper hands its names to compadd, which runs only inside a
  // completion widget, so a stand-in prints them.
  it.for([
    ['bash', 'macup.bash', '_macup_bundle_names'],
    ['zsh', '_macup', 'compadd() { print -l -- "${(@P)2}"; }; _macup_bundle_names'],
    ['fish', 'macup.fish', '__macup_bundle_names'],
  ] as const)('%s offers what the bounded lookup prints', async ([shell, file, call], { skip }) => {
    if (!onPath(shell)) skip();
    await stubMacup(dir, 'printf "base\\nweb\\n"');
    const script = join(dir, file);
    // zsh would run the completion function the script ends by calling.
    await writeFile(
      script,
      completionScript(shell, BUILTIN_PLUGINS).replace(/\n_macup "\$@"\n?$/, '\n'),
    );

    const { stdout } = await run(shell, ['-c', `source ${script}; ${call}`], { env: stubEnv(dir) });

    expect(stdout.split('\n').filter(Boolean)).toEqual(['base', 'web']);
  });
});
