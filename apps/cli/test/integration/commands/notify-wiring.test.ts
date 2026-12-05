// #88: where a run decides to notify, and where a scheduled `all install`
// stops asking. The notifier itself (its words, and terminal-notifier against
// osascript) is proven in notify.test.ts; these cases own the commands that
// call it: `--notify` or `notify: true` in the applist turns it on, a dry run
// turns it off, and `--yes` lets `all install` run on a terminal unasked.

import { type CommandDef, type SubCommandsDef, runCommand } from 'citty';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CliDeps } from '../../../src/cli/types';
import { buildCompositeCommand } from '../../../src/commands/composite';
import { buildOutdatedCommand } from '../../../src/commands/outdated';
import { ErrInvalidConfig } from '../../../src/errors';
import type { ExecResult, ExecRunner, Plugin } from '../../../src/plugins/types';
import { tempApplist } from '../../fixtures/applist';
import {
  attemptedNames,
  captureConsole,
  commandFor,
  fakeDeps,
  fakePlugin,
} from '../../fixtures/fake-plugin';
import { underJson } from '../../fixtures/json-output';

// A spy that says no proves `all install --yes` never asked: had it asked,
// nothing installs.
vi.mock('../../../src/ui/prompt', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/ui/prompt')>()),
  confirm: vi.fn(async () => false),
}));

// A runner on which only osascript exists, recording what the run sent.
function notifierRunner() {
  const run = vi.fn(
    async (_cmd: string, _args: readonly string[]): Promise<ExecResult> => ({
      stdout: '',
      stderr: '',
      exitCode: 0,
    }),
  );
  const exec: ExecRunner = { run, onPath: (cmd) => cmd !== 'terminal-notifier' };
  const notifications = () =>
    run.mock.calls.filter(([cmd]) => cmd === 'osascript').map(([, args]) => args[1]);
  return { exec, notifications };
}

function allCommand(
  verb: 'install' | 'update',
  plugins: readonly Plugin[],
  deps: ReturnType<typeof fakeDeps>,
): CommandDef {
  const tree = buildCompositeCommand(plugins, deps);
  return (tree.subCommands as SubCommandsDef)[verb] as CommandDef;
}

const TTY_STREAMS = ['stdin', 'stdout'] as const;
let isTty: (PropertyDescriptor | undefined)[] = [];
beforeEach(() => {
  isTty = TTY_STREAMS.map((n) => Object.getOwnPropertyDescriptor(process[n], 'isTTY'));
});
afterEach(() => {
  TTY_STREAMS.forEach((n, i) => {
    const was = isTty[i];
    if (was) Object.defineProperty(process[n], 'isTTY', was);
    else Reflect.deleteProperty(process[n], 'isTTY');
  });
});

describe('a run notifies when it is asked to (#88)', () => {
  const applist = tempApplist();
  captureConsole();

  it.each([
    { when: 'under --notify', args: ['--notify'], yaml: '', sent: true },
    { when: 'under notify: true in the applist', args: [], yaml: 'notify: true\n', sent: true },
    { when: 'asked by neither', args: [], yaml: '', sent: false },
    {
      when: 'under --dry-run',
      args: ['--notify', '--dry-run'],
      yaml: 'notify: true\n',
      sent: false,
    },
  ])('all update $when', async (row) => {
    const { exec, notifications } = notifierRunner();
    const plugin = fakePlugin({ verb: 'update', outdated: ['alpha', 'beta'] });
    const deps = fakeDeps(applist, { exec, applist: row.yaml });
    await runCommand(allCommand('update', [plugin], deps), { rawArgs: row.args });

    expect(notifications()).toEqual(
      row.sent
        ? [
            'display notification "Updated 2 packages across 1 backend. 0 failed." with title "macup"',
          ]
        : [],
    );
  });

  it('single-plugin install --notify sends the same notification', async () => {
    const { exec, notifications } = notifierRunner();
    const plugin = fakePlugin({ verb: 'install' });
    const cmd = commandFor(plugin, applist, { exec, applist: 'npm:\n  - alpha\n' });
    await runCommand(cmd, { rawArgs: ['--notify'] });

    expect(notifications()).toEqual([
      'display notification "Installed 1 package across 1 backend. 0 failed." with title "macup"',
    ]);
  });

  it('outdated --notify sends what it found', async () => {
    const { exec, notifications } = notifierRunner();
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const plugin = fakePlugin({ verb: 'update', outdated: ['alpha'] });
    const log = { info() {}, warn() {}, error() {}, debug() {} };
    const signal = new AbortController().signal;
    const deps = {
      ...fakeDeps(applist, { exec }),
      registry: [plugin],
      color: false,
      pluginContext: { exec, log, signal },
      platform: 'darwin',
      // No applist, so it names no backend the PATH filter dropped.
      resolvePaths: () => ({ applistPath: '/nonexistent/applist.yaml', explicit: false }),
    } as unknown as CliDeps;
    await underJson(() =>
      runCommand(buildOutdatedCommand(deps) as CommandDef, { rawArgs: ['--json', '--notify'] }),
    );

    expect(notifications()).toEqual([
      'display notification "1 package outdated across 1 backend. 0 failed." with title "macup"',
    ]);
  });

  it('refuses an applist whose notify is not true or false', async () => {
    await expect(applist.store('notify: sometimes\n')).rejects.toThrow(ErrInvalidConfig);
  });
});

describe('all install --yes asks nothing (#88)', () => {
  const applist = tempApplist();
  captureConsole();

  it('installs every tracked package on a terminal without the confirmation', async () => {
    for (const n of TTY_STREAMS) {
      Object.defineProperty(process[n], 'isTTY', { value: true, configurable: true });
    }
    const plugin = fakePlugin({ verb: 'install' });
    const deps = fakeDeps(applist, { applist: 'npm:\n  - alpha\n  - beta\n' });
    await runCommand(allCommand('install', [plugin], deps), { rawArgs: ['--yes'] });

    expect(attemptedNames(plugin)).toEqual(['alpha', 'beta']);
  });
});
