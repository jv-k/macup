// The generated applist subcommands (track, untrack, pin, unpin, skip, unskip)
// render what the operations return (#143, ADR 0054): the same lines as
// before, the "Already tracked" and "Not tracked" hints included, the
// flat-versus-subtype rule for pin and skip (ADR 0035), the backup trace, and
// the "failed to save" line plus exit code when the store cannot write. Driven
// through citty against a real ConfigStore on a mkdtemp applist, so what the
// test reads back off disk is what the user's applist would hold.

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type CommandDef, runCommand } from 'citty';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import appstorePlugin from '../../../plugins/appstore';
import brewPlugin from '../../../plugins/brew';
import { withErrorBoundary } from '../../../src/cli/error-boundary';
import { commandsFromManifest } from '../../../src/commands/from-manifest';
import { ConfigStore } from '../../../src/config/store';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import { captureConsole } from '../../fixtures/fake-plugin';

let workDir: string;
let applistPath: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-applist-verbs-'));
  applistPath = join(workDir, 'applist.yaml');
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

interface Sandbox {
  /** Seed the applist with this text; absent means no file yet. */
  readonly applist?: string;
  /** Replaces the store's `save()` so the disk-failure path can be driven. */
  readonly failSave?: Error;
}

async function verb(name: string, sandbox: Sandbox = {}): Promise<CommandDef> {
  if (sandbox.applist !== undefined) await writeFile(applistPath, sandbox.applist, 'utf8');
  const tree = commandsFromManifest(brewPlugin, {
    exec: new FixtureExecRunner({ fixtures: [], onPath: ['brew'] }),
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    getStore: async () => {
      const store = new ConfigStore({ applistPath, backupDir: join(workDir, 'backups') });
      await store.load();
      if (sandbox.failSave) {
        const err = sandbox.failSave;
        store.save = async () => {
          throw err;
        };
      }
      return store;
    },
    suppressBar: true,
    signal: new AbortController().signal,
  });
  return (tree.subCommands as Record<string, CommandDef>)[name] as CommandDef;
}

async function onDisk(): Promise<unknown> {
  return parse(await readFile(applistPath, 'utf8'));
}

describe('track renders what the operation returns', () => {
  const io = captureConsole();

  it('names what it tracked, the key, and the backup', async () => {
    await runCommand(await verb('track', { applist: 'brew:\n  formulas:\n    - git\n' }), {
      rawArgs: ['jq'],
    });
    const out = io.stdout();
    expect(out).toContain('Tracked in brew.formulas: jq');
    expect(out).toMatch(/Backup: .*applist_track_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.yaml/);
    expect(await onDisk()).toMatchObject({ brew: { formulas: ['git', 'jq'] } });
    expect(process.exitCode).toBe(io.savedExitCode);
  });

  it('lists the names that were already tracked under the success line', async () => {
    await runCommand(await verb('track', { applist: 'brew:\n  formulas:\n    - git\n' }), {
      rawArgs: ['git', 'jq'],
    });
    const out = io.stdout();
    expect(out).toContain('Tracked in brew.formulas: jq');
    expect(out).toContain('Already tracked: git');
  });

  it('hints at install when every name was already tracked, and prints no backup line', async () => {
    await runCommand(await verb('track', { applist: 'brew:\n  casks:\n    - firefox\n' }), {
      rawArgs: ['--cask', 'firefox'],
    });
    const out = io.stdout();
    expect(out).toContain('Already tracked in brew.casks: firefox');
    expect(out).toContain('macup brew install --cask firefox');
    expect(out).not.toContain('Backup:');
  });

  it('prints the failed-save line to stderr, exits 1, and reports nothing tracked', async () => {
    await runCommand(
      await verb('track', {
        applist: 'brew:\n  formulas:\n    - git\n',
        failSave: new Error('EACCES: permission denied'),
      }),
      { rawArgs: ['jq'] },
    );
    expect(io.stderr()).toContain(
      'error: failed to save track changes (EACCES: permission denied)',
    );
    expect(io.stdout()).not.toContain('Tracked');
    expect(process.exitCode).toBe(1);
  });
});

describe('untrack renders what the operation returns', () => {
  const io = captureConsole();

  it('names what it untracked and what was not present', async () => {
    await runCommand(
      await verb('untrack', { applist: 'brew:\n  formulas:\n    - git\n    - jq\n' }),
      { rawArgs: ['jq', 'curl'] },
    );
    const out = io.stdout();
    expect(out).toContain('Untracked from brew.formulas: jq');
    expect(out).toContain('Not present: curl');
    expect(await onDisk()).toMatchObject({ brew: { formulas: ['git'] } });
  });

  it('hints at list when nothing matched', async () => {
    await runCommand(await verb('untrack', { applist: 'brew:\n  formulas:\n    - git\n' }), {
      rawArgs: ['curl'],
    });
    const out = io.stdout();
    expect(out).toContain('Not tracked in brew.formulas: curl');
    expect(out).toContain('macup brew list');
    expect(out).not.toContain('Backup:');
  });

  it('exits 1 on a name two entries answer to, and lists both spellings (#268)', async () => {
    const before = 'brew:\n  formulas: [a/tap/foo, b/tap/foo, bar]\n';
    const untrack = withErrorBoundary(await verb('untrack', { applist: before }));
    await runCommand(untrack, { rawArgs: ['foo', 'bar'] });

    expect(io.stderr()).toContain(
      'foo matches more than one entry in brew.formulas: a/tap/foo, b/tap/foo',
    );
    expect(io.stderr()).toContain('Give the full spelling');
    expect(io.stdout()).not.toContain('Untracked');
    expect(process.exitCode).toBe(1);
  });
});

describe('pin and skip follow the flat-versus-subtype rule (ADR 0035)', () => {
  const io = captureConsole();

  it('pin without a subtype flag writes the flat form', async () => {
    await runCommand(await verb('pin', { applist: 'brew:\n  formulas:\n    - git\n' }), {
      rawArgs: ['git', '2.40'],
    });
    expect(io.stdout()).toContain('Pinned git to 2.40 (brew)');
    expect(await onDisk()).toMatchObject({ pins: { brew: { git: '2.40' } } });
  });

  it('pin with --cask writes the subtype form', async () => {
    await runCommand(await verb('pin', { applist: 'brew:\n  casks:\n    - docker\n' }), {
      rawArgs: ['--cask', 'docker', '4.0'],
    });
    expect(io.stdout()).toContain('Pinned docker to 4.0 (brew)');
    expect(await onDisk()).toMatchObject({ pins: { brew: { casks: { docker: '4.0' } } } });
  });

  it('unpin lifts the ceiling', async () => {
    await runCommand(await verb('unpin', { applist: 'pins:\n  brew:\n    git: "2.40"\n' }), {
      rawArgs: ['git'],
    });
    expect(io.stdout()).toContain('Unpinned git (brew)');
    expect(await onDisk()).toMatchObject({ pins: { brew: {} } });
  });

  it('skip without a subtype flag writes the flat list', async () => {
    await runCommand(await verb('skip', { applist: 'brew:\n  formulas:\n    - git\n' }), {
      rawArgs: ['docker', 'wireshark'],
    });
    expect(io.stdout()).toContain('Skipped from brew updates: docker, wireshark');
    expect(await onDisk()).toMatchObject({ skip: { brew: ['docker', 'wireshark'] } });
  });

  it('skip with --cask writes the subtype list', async () => {
    await runCommand(await verb('skip', { applist: 'brew:\n  casks:\n    - docker\n' }), {
      rawArgs: ['--cask', 'docker'],
    });
    expect(io.stdout()).toContain('Skipped from brew updates: docker');
    expect(await onDisk()).toMatchObject({ skip: { brew: { casks: ['docker'] } } });
  });

  it('unskip takes the names off the list', async () => {
    await runCommand(
      await verb('unskip', { applist: 'skip:\n  brew:\n    - docker\n    - wireshark\n' }),
      { rawArgs: ['docker'] },
    );
    expect(io.stdout()).toContain('Unskipped (brew): docker');
    expect(await onDisk()).toMatchObject({ skip: { brew: ['wireshark'] } });
  });

  it('a failed save on skip prints the verb’s failed-save line and exits 1', async () => {
    await runCommand(
      await verb('skip', {
        applist: 'brew:\n  formulas:\n    - git\n',
        failSave: new Error('ENOSPC: no space left on device'),
      }),
      { rawArgs: ['docker'] },
    );
    expect(io.stderr()).toContain(
      'error: failed to save skip changes (ENOSPC: no space left on device)',
    );
    expect(io.stdout()).not.toContain('Skipped');
    expect(process.exitCode).toBe(1);
  });
});

// `macup appstore track` writes each app's id beside its name (#730): from
// `mas list` for an installed app, else from the one exact title in
// `mas search`, and the name `mas` reports for an id. Driven against a
// FixtureExecRunner, so no live `mas` runs.
describe('appstore track writes the App Store id', () => {
  const io = captureConsole();

  const mas = (args: readonly string[], stdout: string): FixtureEntry => ({
    cmd: 'mas',
    args,
    result: { stdout, stderr: '', exitCode: 0 },
  });
  const MAS: readonly FixtureEntry[] = [
    mas(['list'], '904280696  Things 3  (3.21.3)\n497799835  Xcode  (15.2)\n'),
    mas(['search', 'Bear'], '1091189122  Bear  (2.3.1)\n1016366447  Bear Notes Lite  (1.0)\n'),
    mas(['search', 'Day One'], '1055511498  Day One  (2024.1)\n1044867788  Day One  (1.0)\n'),
    mas(['search', 'Notez'], '1474276998  Notezilla  (5.0)\n'),
    mas(
      ['info', '409183694'],
      // mas 7's output, as `mas info 409183694` prints it.
      'App ▁▁▁▁▁▁▁▁ Keynote\nVersion ▁▁▁▁ 14.2\nPrice ▁▁▁▁▁▁ Free\nBy ▁▁▁▁▁▁▁▁▁ Apple\n',
    ),
  ];

  async function appstoreTrack(applist: string, args: readonly string[]): Promise<void> {
    await writeFile(applistPath, applist, 'utf8');
    const tree = commandsFromManifest(appstorePlugin, {
      exec: new FixtureExecRunner({ fixtures: MAS.map((f) => ({ ...f })), onPath: ['mas'] }),
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      getStore: async () => {
        const store = new ConfigStore({ applistPath, backupDir: join(workDir, 'backups') });
        await store.load();
        return store;
      },
      suppressBar: true,
      signal: new AbortController().signal,
    });
    const track = (tree.subCommands as Record<string, CommandDef>).track as CommandDef;
    await runCommand(track, { rawArgs: [...args] });
  }

  // Catches an id taken from the wrong source, a search hit that is not the
  // exact title, a name-only entry left without its id, and an id typed in
  // place of a name written as the number rather than the name mas reports.
  it.each([
    [
      'an installed app, from mas list',
      'notify: true\n',
      'Things 3',
      '  - { name: Things 3, id: 904280696 }\n',
    ],
    [
      'an app not installed, from the one exact search title',
      'notify: true\n',
      'Bear',
      '  - { name: Bear, id: 1091189122 }\n',
    ],
    [
      'an id, with the name mas reports',
      'notify: true\n',
      '409183694',
      '  - { name: Keynote, id: 409183694 }\n',
    ],
    [
      'a name-only entry, which takes its id',
      'appstore:\n  - Things 3\n',
      'Things 3',
      'appstore:\n  - { name: Things 3, id: 904280696 }\n',
    ],
    [
      'a name-only entry in other case, which keeps its spelling',
      'appstore:\n  - things 3\n',
      'things 3',
      'appstore:\n  - { name: things 3, id: 904280696 }\n',
    ],
  ])('writes %s', async (_case, applist, arg, written) => {
    await appstoreTrack(applist, [arg]);
    expect(await readFile(applistPath, 'utf8')).toContain(written);
    expect(process.exitCode).toBe(io.savedExitCode);
  });

  // Catches a guess written for an ambiguous or unmatched name, candidates
  // not shown with their ids, an exit of 0, and the matched app not written.
  it('writes nothing for an ambiguous or unmatched name, lists the candidates with their ids, and exits 1', async () => {
    await appstoreTrack('notify: true\n', ['Day One', 'Notez', 'Things 3']);
    const text = await readFile(applistPath, 'utf8');
    expect(text).toContain('{ name: Things 3, id: 904280696 }');
    expect(text).not.toContain('Day One');
    expect(text).not.toContain('Notez');
    const err = io.stderr();
    expect(err).toContain('Day One: 2 apps have this name');
    expect(err).toContain('1055511498  Day One');
    expect(err).toContain('1044867788  Day One');
    expect(err).toContain('Notez: no app has this name');
    expect(err).toContain('1474276998  Notezilla');
    expect(err).toContain('macup appstore track <id>');
    expect(process.exitCode).toBe(1);
  });

  // Catches a dry run that writes the applist, or that prints no id.
  it('resolves and prints the ids under --dry-run, and writes nothing', async () => {
    await appstoreTrack('appstore:\n  - Things 3\n', ['--dry-run', 'Things 3', 'Bear']);
    expect(await readFile(applistPath, 'utf8')).toBe('appstore:\n  - Things 3\n');
    const out = io.stdout();
    expect(out).toContain('[dry-run] would track in appstore: Bear (1091189122)');
    expect(out).toContain('[dry-run] would add the ID of Things 3 (904280696)');
  });
});
