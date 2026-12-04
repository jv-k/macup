// #400: the shells' name lookup runs `macup` at TAB time, so a slow call must
// not block TAB. The bound is one POSIX sh command every generator embeds,
// run here under /bin/sh with a stub `macup` first on PATH.
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUNDLE_NAME_LOOKUP } from '../../../src/cli/surface';
import { LOOKUP_BOUND_SECONDS, boundedLookup } from '../../../src/completions/lookup';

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
    ['a call slower than the bound', 'exec sleep 30', ''],
  ])('offers what %s prints, and nothing else', async (_, body, offered) => {
    const stub = join(dir, 'macup');
    await writeFile(stub, `#!/bin/sh\n${body}\n`);
    await chmod(stub, 0o755);
    const started = Date.now();

    const { stdout, stderr } = await run('/bin/sh', ['-c', boundedLookup(BUNDLE_NAME_LOOKUP)], {
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` },
    });

    expect([stdout, stderr]).toEqual([offered, '']);
    expect(Date.now() - started).toBeLessThan((LOOKUP_BOUND_SECONDS + 1) * 1000);
  });
});
