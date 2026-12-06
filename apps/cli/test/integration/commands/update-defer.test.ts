// #254, ADR 0077: `update` holds back a package whose app is open, and
// `--no-defer` updates it anyway, asking first on a terminal whether to quit
// the app. What the run holds back, dry or wet, is proven at the Update run
// (test/integration/plugins/run.test.ts), which apps are open and how the
// quit loop waits at the operations (test/integration/plugins/open-apps.test.ts),
// and the deferred entry at the report (test/unit/plugins/mutation-report.test.ts).
// These cases own the verb's wiring: what it prints, what it asks, and what
// it runs. The applist is a real one on disk and every subprocess is a fixture.

import { runCommand } from 'citty';
import { type Mock, describe, expect, it, vi } from 'vitest';
import type { Asker } from '../../../src/commands/open-apps';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import { tempApplist } from '../../fixtures/applist';
import { attemptedNames, captureConsole, commandFor, fakePlugin } from '../../fixtures/fake-plugin';
import { underJson } from '../../fixtures/json-output';
import { commandsRun, lsappinfo, queuedRunner } from '../../fixtures/open-apps';

const ITERM = '/Applications/iTerm.app';

const ITERM_OPEN: FixtureEntry[] = [{ cmd: 'lsappinfo', args: ['list'], result: lsappinfo(ITERM) }];

// alpha installs no app, iterm installs iTerm.app.
const plugin = (outdated = ['alpha', 'iterm']) =>
  fakePlugin({ verb: 'update', outdated, apps: { iterm: ITERM } });

const report = (log: Mock | { mock: { calls: unknown[][] } }) =>
  JSON.parse(log.mock.calls[0]?.[0] as string);

describe('update defers a package whose app is open (#254)', () => {
  const applist = tempApplist();
  const io = captureConsole();

  it('reports a run of deferred packages alone, and exits 0', async () => {
    const p = plugin(['iterm']);
    const exec = new FixtureExecRunner({ fixtures: ITERM_OPEN });
    await runCommand(commandFor(p, applist, { exec }), { rawArgs: ['--all'] });

    expect(p.update).not.toHaveBeenCalled();
    expect(io.stdout()).toMatch(/iterm\s+deferred/);
    expect(io.stdout()).toContain('app is open');
    expect(io.stdout()).not.toContain('up-to-date');
    expect(process.exitCode).toBe(io.savedExitCode);
  });

  it.each([
    {
      when: 'on a terminal with a yes',
      canPrompt: true,
      answer: true,
      args: [],
      asked: true,
      quit: true,
    },
    {
      when: 'on a terminal with a no',
      canPrompt: true,
      answer: false,
      args: [],
      asked: true,
      quit: false,
    },
    {
      when: 'with no terminal',
      canPrompt: false,
      answer: true,
      args: [],
      asked: false,
      quit: false,
    },
    {
      when: 'under --yes',
      canPrompt: true,
      answer: true,
      args: ['--yes'],
      asked: false,
      quit: false,
    },
  ])('--no-defer $when updates every package, and quits the app only after a yes', async (row) => {
    const p = plugin();
    const { exec, run } = queuedRunner([lsappinfo(ITERM), lsappinfo()]);
    const ask: Asker = { canPrompt: () => row.canPrompt, confirm: vi.fn(async () => row.answer) };
    await runCommand(commandFor(p, applist, { exec, ask }), {
      rawArgs: ['--all', '--no-defer', ...row.args],
    });

    expect(attemptedNames(p)).toEqual(['alpha', 'iterm']);
    expect(ask.confirm).toHaveBeenCalledTimes(row.asked ? 1 : 0);
    const quits = run.mock.calls.flatMap((c, i) => (c[0] === 'osascript' ? [i] : []));
    expect(quits.length).toBe(row.quit ? 1 : 0);
    if (row.quit) {
      expect(run.mock.calls[quits[0] as number]).toEqual([
        'osascript',
        ['-e', 'quit app "iTerm"'],
        expect.anything(),
      ]);
      const quitOrder = run.mock.invocationCallOrder[quits[0] as number] as number;
      expect(quitOrder).toBeLessThan((p.update as Mock).mock.invocationCallOrder[0] as number);
    }
    expect(io.stdout()).not.toContain('deferred');
  });

  // The preview shows only the quits a real run could ask for: none under
  // --yes, as the real run quits nothing there.
  it.each([
    { when: 'on a terminal', args: [] as string[], printed: true },
    { when: 'under --yes', args: ['--yes'], printed: false },
  ])('--dry-run --no-defer $when prints what it would quit and runs none', async (row) => {
    const p = plugin();
    (p.update as Mock).mockImplementation(async () => {});
    const { exec, run } = queuedRunner([lsappinfo(ITERM)]);
    const lines: string[] = [];
    const log = {
      info: (m: string) => lines.push(m),
      warn: () => {},
      error: () => {},
      debug: () => {},
    };
    const ask: Asker = { canPrompt: () => true, confirm: vi.fn(async () => true) };
    await runCommand(commandFor(p, applist, { exec, ask, log }), {
      rawArgs: ['--all', '--dry-run', '--no-defer', ...row.args],
    });

    const quit = `[dry-run] osascript -e 'quit app "iTerm"'`;
    expect(lines.includes(quit)).toBe(row.printed);
    expect(commandsRun(run)).toEqual(['lsappinfo list']);
    expect(attemptedNames(p)).toEqual(['alpha', 'iterm']);
  });
});
