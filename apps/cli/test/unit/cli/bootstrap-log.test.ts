// The log's run record (#123 absorbing #124): bootstrap writes one kind:run
// line as soon as --log / $MACUP_LOG is set, before any subprocess, so a run
// that fails on a missing applist still leaves a line naming the invocation.

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type BootstrapInput, bootstrap } from '../../../src/cli/bootstrap';
import type { RunRecord } from '../../../src/exec/logging';
import { getVersion } from '../../../src/version';

let workDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-boot-log-'));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

const HOME = '/home/test';
const never = () => false;

const boot = (over: Partial<BootstrapInput>) =>
  bootstrap({ debug: false, verbose: false, home: HOME, env: {}, ...over });

describe('bootstrap — run record (#123 / #124)', () => {
  it('writes a kind:run record before any subprocess, with redacted argv', async () => {
    const log = join(workDir, 'macup.log');
    boot({
      log,
      cwd: workDir,
      argv: ['all', 'update', '--token', 'SEKRET'],
      exists: never,
    });
    const lines = (await readFile(log, 'utf8')).split('\n').filter(Boolean);
    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0] as string) as RunRecord;
    expect(record.kind).toBe('run');
    expect(record.version).toBe(getVersion());
    expect(record.pid).toBe(process.pid);
    expect(record.argv).toEqual(['all', 'update', '--token', '***']);
    expect(record.applist).toContain('applist.yaml');
    expect(JSON.stringify(record)).not.toContain('SEKRET');
  });

  it('writes nothing when logging is off', async () => {
    const log = join(workDir, 'macup.log');
    boot({ cwd: workDir, argv: ['doctor'], exists: never });
    await expect(readFile(log, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
