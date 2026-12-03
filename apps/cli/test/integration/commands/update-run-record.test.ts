// A single-backend `update` hands what it is about to change to the run
// recorder before the batch (#252, ADR 0074). Which entries a run records,
// and that a dry run records none, is decided by `recordUpdateRun` and proven
// at it (test/integration/config/runs.test.ts); `all update` is driven end to
// end with `undo --run` in test/integration/commands/undo-run.test.ts.

import { runCommand } from 'citty';
import { describe, expect, it, vi } from 'vitest';
import type { RunPackage } from '../../../src/config/runs';
import { tempApplist } from '../../fixtures/applist';
import { captureConsole, commandFor, fakePlugin } from '../../fixtures/fake-plugin';

describe('update records the run (#252)', () => {
  const applist = tempApplist();
  captureConsole();

  it('records each ref with its version before, before the batch runs', async () => {
    const plugin = fakePlugin({ verb: 'update', outdated: ['alpha', 'beta'] });
    const recorded: { packages: readonly RunPackage[]; updatesBefore: number }[] = [];
    const recordRun = vi.fn(async (packages: readonly RunPackage[]) => {
      recorded.push({
        packages,
        updatesBefore: vi.mocked(plugin.update ?? vi.fn()).mock.calls.length,
      });
    });
    await runCommand(commandFor(plugin, applist, { recordRun }), { rawArgs: ['--all'] });

    expect(recorded).toEqual([
      {
        packages: [
          { plugin: 'fake', kind: 'fake', name: 'alpha', version: '1.0.0' },
          { plugin: 'fake', kind: 'fake', name: 'beta', version: '1.0.0' },
        ],
        updatesBefore: 0,
      },
    ]);
  });
});
