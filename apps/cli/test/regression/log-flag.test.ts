// End-to-end coverage for #16: `--log <path>` and `$MACUP_LOG` append a
// record per subprocess to disk without changing what the terminal shows.
//
// Drives the whole entry point in-process (#150) against throwaway paths under
// mkdtemp, with MACUP_CONFIG pointed at a sandbox applist so the real config
// is never touched (T-1). The subprocesses are the committed brew recording
// replayed by the fixture runner, which the --log decorator wraps like the
// real one, so every record below is a call that was logged and not run.

import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RunRecord } from '../../src/exec/logging';
import { getVersion } from '../../src/version';
import { type MainRun, runMain } from '../fixtures/run-main';

function sandbox(): { dir: string; env: NodeJS.ProcessEnv; log: string } {
  const dir = mkdtempSync(join(tmpdir(), 'macup-log-'));
  const applist = join(dir, 'applist.yaml');
  writeFileSync(applist, 'version: 1\n', 'utf8');
  return { dir, env: { MACUP_CONFIG: applist }, log: join(dir, 'macup.log') };
}

const run = (env: NodeJS.ProcessEnv, args: string[], cwd?: string): Promise<MainRun> =>
  runMain(args, { env, cwd });

interface Record {
  kind: 'run' | 'exec';
  pid: number;
  cmd: string;
  args: string[];
  exitCode: number;
  durationMs: number;
  ts: string;
  stdout: string;
  stderr: string;
}

const records = (path: string): Record[] =>
  readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record);

// A read-only command that does shell out, so it produces log records without
// mutating anything.
const PROBE = ['brew', 'list'];

describe('--log writes a subprocess log (#16)', () => {
  it('creates the file and fills it with parseable records', async () => {
    const { env, log } = sandbox();
    await run(env, ['--log', log, ...PROBE]);
    expect(existsSync(log)).toBe(true);
    const rs = records(log).filter((r) => r.kind === 'exec');
    expect(rs.length).toBeGreaterThan(0);
    for (const r of rs) {
      expect(typeof r.cmd).toBe('string');
      expect(Array.isArray(r.args)).toBe(true);
      expect(typeof r.exitCode).toBe('number');
      expect(r.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
  });

  it('accepts the --log=<path> spelling', async () => {
    const { env, log } = sandbox();
    await run(env, [`--log=${log}`, ...PROBE]);
    expect(existsSync(log)).toBe(true);
  });

  it('resolves a relative path against the working directory', async () => {
    const { dir, env } = sandbox();
    await run(env, ['--log', 'macup.log', ...PROBE], dir);
    expect(existsSync(join(dir, 'macup.log'))).toBe(true);
  });

  it('appends across runs instead of truncating', async () => {
    const { env, log } = sandbox();
    await run(env, ['--log', log, ...PROBE]);
    const first = records(log).length;
    await run(env, ['--log', log, ...PROBE]);
    expect(records(log).length).toBeGreaterThan(first);
  });

  it('creates the log 0600', async () => {
    const { env, log } = sandbox();
    await run(env, ['--log', log, ...PROBE]);
    expect(statSync(log).mode & 0o777).toBe(0o600);
  });

  it('leaves terminal output byte-identical, since the log is a side channel', async () => {
    const { env, log } = sandbox();
    const without = await run(env, PROBE);
    const with_ = await run(env, ['--log', log, ...PROBE]);
    expect(without.stdout).toContain('ripgrep');
    expect(with_.stdout).toBe(without.stdout);
    expect(with_.code).toBe(without.code);
  });

  it('rejects --log with no value', async () => {
    const { env } = sandbox();
    const { stderr, code } = await run(env, ['--log']);
    expect(code).toBe(1);
    expect(stderr).toContain('--log requires a path');
  });

  it('does not write a log when the flag is absent', async () => {
    const { env, log } = sandbox();
    await run(env, PROBE);
    expect(existsSync(log)).toBe(false);
  });

  it('finishes the run even when the log path cannot be written', async () => {
    // A directory where the file should be: every append fails, but the
    // command the user asked for still has to complete.
    const { dir, env } = sandbox();
    const { code, stderr } = await run(env, ['--log', dir, ...PROBE]);
    expect(code).toBe(0);
    // The run record and every subprocess record fail on one sink: one warning.
    expect(stderr.match(/could not write the log file/g)).toHaveLength(1);
  });
});

describe('$MACUP_LOG (#16)', () => {
  it('turns logging on with no flag', async () => {
    const { env, log } = sandbox();
    await run({ ...env, MACUP_LOG: log }, PROBE);
    expect(existsSync(log)).toBe(true);
  });

  it('loses to the flag', async () => {
    const { dir, env } = sandbox();
    const fromEnv = join(dir, 'env.log');
    const fromFlag = join(dir, 'flag.log');
    await run({ ...env, MACUP_LOG: fromEnv }, ['--log', fromFlag, ...PROBE]);
    expect(existsSync(fromFlag)).toBe(true);
    expect(existsSync(fromEnv)).toBe(false);
  });
});

describe('--log composes with the other global flags (#16)', () => {
  it('works alongside --debug, which writes to stderr rather than the log', async () => {
    const { env, log } = sandbox();
    const { stderr } = await run(env, ['--debug', '--log', log, ...PROBE]);
    expect(stderr).toContain('$ ');
    expect(records(log).length).toBeGreaterThan(0);
  });

  it('is usable after the command, not only before it', async () => {
    const { env, log } = sandbox();
    await run(env, [...PROBE, '--log', log]);
    expect(existsSync(log)).toBe(true);
  });
});

// #124: the log names the run itself, so a reader can tell which invocation a
// block of records belongs to, and a run that dies before its first subprocess
// still leaves a line.
describe('the run record (#124)', () => {
  it('opens the run with one run record, before its subprocess records', async () => {
    const { dir, env, log } = sandbox();
    await run(env, ['--log', log, ...PROBE]);
    const [first, ...rest] = records(log) as unknown as [RunRecord, ...Record[]];
    expect(first).toMatchObject({
      kind: 'run',
      version: getVersion(),
      argv: ['--log', log, ...PROBE],
      applist: join(dir, 'applist.yaml'),
    });
    expect(first.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(rest.length).toBeGreaterThan(0);
    for (const r of rest) expect(r).toMatchObject({ kind: 'exec', pid: first.pid });
  });

  // A verb now rejects `--token` (#395), and the record of that rejected run
  // still has to hide the value: the issue's own reproduction.
  it('redacts a credential flag in the run record', async () => {
    const { env, log } = sandbox();
    await run(env, ['--log', log, 'brew', 'install', '--token', 'SEKRET']);
    expect(records(log)).toEqual([
      expect.objectContaining({
        kind: 'run',
        argv: ['--log', log, 'brew', 'install', '--token', '***'],
      }),
    ]);
  });

  it.each([
    ['an unknown flag', ['--bogus']],
    ['an unknown theme', ['--theme', 'nope']],
    ['a named applist that is not there', ['--applist', '/nonexistent/applist.yaml', ...PROBE]],
  ])('is written when the run fails early on %s', async (_why, args) => {
    const { env, log } = sandbox();
    const { code } = await run(env, ['--log', log, ...args]);
    expect(code).not.toBe(0);
    expect(records(log).filter((r) => r.kind === 'run')).toHaveLength(1);
  });
});

// #395 (was #321): a global flag with no value stopped the run before
// bootstrap wrote the run record, so the log stayed empty. The record goes
// where the log would go without the broken flag, and names the applist the
// run would use without it.
describe('a global flag with no value still leaves a run record (#395)', () => {
  it.each([
    ['--theme, to $MACUP_LOG', ['--theme'], 'env.log'],
    ['--log, to $MACUP_LOG instead', ['--log'], 'env.log'],
    ['--applist, naming $MACUP_APPLIST', ['--applist'], 'env.log'],
    ['--theme, to a --log that has its value', ['--log', 'flag.log', '--theme'], 'flag.log'],
  ])('%s', async (_why, args, where) => {
    const { dir } = sandbox();
    const applist = join(dir, 'applist.yaml');
    const env = { MACUP_APPLIST: applist, MACUP_LOG: join(dir, 'env.log') };
    const { code } = await run(env, args, dir);
    expect(code).toBe(1);
    const rs = records(join(dir, where)) as unknown as RunRecord[];
    expect(rs).toEqual([expect.objectContaining({ kind: 'run', argv: args, applist })]);
  });
});
