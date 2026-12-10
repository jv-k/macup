// `macup plugins disable <id>...` and `macup plugins enable <id>...` edit the
// applist's `plugins.disabled` through the comment-preserving writer (ADR
// 0099, ADR 0022, #696). Driven through the entry point over a sandbox
// applist, since the file on disk is what a person sees change.

import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LogLevels, consola } from 'consola';
import { describe, expect, it } from 'vitest';
import { runMain } from '../../fixtures/run-main';

const APPLIST = [
  'version: 1',
  '# my machines',
  'brew:',
  '  formulas:',
  '    - wget # the downloader',
  '',
].join('\n');

function sandbox(text = APPLIST) {
  const dir = mkdtempSync(join(tmpdir(), 'macup-plugins-toggle-'));
  const applist = join(dir, 'applist.yaml');
  writeFileSync(applist, text, 'utf8');
  const run = (args: readonly string[]) =>
    runMain(['plugins', ...args], { env: { MACUP_CONFIG: applist }, home: dir });
  return {
    run,
    text: () => readFileSync(applist, 'utf8'),
    backups: () => (existsSync(join(dir, 'backups')) ? readdirSync(join(dir, 'backups')) : []),
  };
}

const DISABLED = `${APPLIST}plugins:\n  disabled:\n    - pip\n`;

describe('macup plugins disable and enable (ADR 0099)', () => {
  it('disable writes plugins.disabled and keeps the comments; enable takes the block away again', async () => {
    const box = sandbox();

    // pip3 is off PATH in this sandbox, so pip is Unavailable, and disabling it is still allowed.
    const off = await box.run(['disable', 'pip']);
    expect(off.code).toBe(0);
    expect(box.text()).toBe(DISABLED);
    expect(off.stdout).toContain('Disabled pip');
    // The verb ran, not the availability report the bare noun prints.
    expect(off.stdout).not.toContain('available');

    const on = await box.run(['enable', 'pip']);
    expect(on.code).toBe(0);
    expect(box.text()).toBe(APPLIST);
    expect(on.stdout).toContain('Enabled pip');

    // Bare, the noun still prints the availability report.
    expect((await box.run([])).stdout).toContain('available');
  });

  it.each([
    ['disable', DISABLED, 'pip is already disabled, so nothing changed.'],
    ['enable', APPLIST, 'pip is already enabled, so nothing changed.'],
  ])(
    '%s on a plugin already in that state says so, exits 0 and writes nothing',
    async (verb, text, line) => {
      const box = sandbox(text);

      const run = await box.run([verb, 'pip']);

      expect(run.code).toBe(0);
      expect(run.stdout).toContain(line);
      expect(box.text()).toBe(text);
      expect(box.backups()).toEqual([]);
    },
  );

  it.each([
    ['nope', 'unknown plugin `nope`: expected one of '],
    ['all', '`all` is not a plugin, so it cannot be disabled'],
  ])('disable %s exits non-zero, names the valid ids and writes nothing', async (id, message) => {
    const box = sandbox();

    // pip is valid, so the refusal is all or nothing.
    const run = await box.run(['disable', 'pip', id]);

    expect(run.code).toBe(1);
    expect(run.stderr).toContain(message);
    expect(run.stderr).toContain('brew, npm, pnpm, pip, go, cargo, appstore, xcode, system');
    expect(box.text()).toBe(APPLIST);
  });

  it('--dry-run prints the edit and writes nothing', async () => {
    const box = sandbox();

    const run = await box.run(['disable', 'pip', 'go', '--dry-run']);

    expect(run.code).toBe(0);
    expect(run.stdout).toContain('[dry-run] would disable pip, go in ');
    expect(run.stdout).toContain('plugins.disabled: [pip, go]');
    expect(box.text()).toBe(APPLIST);
  });

  it('--json reports the ids changed, and the ids already in that state', async () => {
    const box = sandbox(DISABLED);

    const run = await box.run(['disable', 'pip', 'go', '--json']);

    expect(run.code).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual({
      verb: 'disable',
      changed: ['go'],
      unchanged: ['pip'],
      disabled: ['pip', 'go'],
      dryRun: false,
    });
  });
});

describe('the shells and the help find the two verbs (ADR 0099)', () => {
  it.each([
    ['disable', 'brew\nnpm\npnpm\ngo\ncargo\nappstore\nxcode\nsystem\n'],
    ['enable', 'pip\n'],
  ])('`plugins %s --names` prints the ids the verb can act on, one per line', async (verb, ids) => {
    const box = sandbox(DISABLED);

    const run = await box.run([verb, '--names']);

    expect(run.code).toBe(0);
    expect(run.stdout).toBe(ids);
  });

  it('`macup plugins --help` lists disable and enable', async () => {
    // citty prints usage through consola, which stays silent under a test runner.
    const level = consola.level;
    consola.level = LogLevels.info;
    const run = await sandbox()
      .run(['--help'])
      .finally(() => {
        consola.level = level;
      });

    expect(run.code).toBe(0);
    expect(run.stdout).toMatch(/disable`?\s+Turn plugins off/);
    expect(run.stdout).toMatch(/enable`?\s+Turn disabled plugins back on/);
  });
});
