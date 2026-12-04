// A single-backend `update` hands the Run record to the recorder its deps
// carry (#252, ADR 0078). When the run writes it, and over which refs, is the
// Update run's rule (test/integration/plugins/run.test.ts); which entries a
// record holds is `recordUpdateRun`'s (test/integration/config/runs.test.ts);
// `all update` is driven end to end with `undo --run` in
// test/integration/commands/undo-run.test.ts.

import { runCommand } from 'citty';
import { describe, expect, it, vi } from 'vitest';
import type { RunPackage } from '../../../src/config/runs';
import { tempApplist } from '../../fixtures/applist';
import { captureConsole, commandFor, fakePlugin } from '../../fixtures/fake-plugin';

describe('update records the run (#252)', () => {
  const applist = tempApplist();
  captureConsole();

  it('hands each ref with its version before to the recorder', async () => {
    const plugin = fakePlugin({ verb: 'update', outdated: ['alpha', 'beta'] });
    const recordRun = vi.fn(async (_packages: readonly RunPackage[]) => {});
    await runCommand(commandFor(plugin, applist, { recordRun }), { rawArgs: ['--all'] });

    expect(recordRun.mock.calls).toEqual([
      [
        [
          { plugin: 'fake', kind: 'fake', name: 'alpha', version: '1.0.0' },
          { plugin: 'fake', kind: 'fake', name: 'beta', version: '1.0.0' },
        ],
      ],
    ]);
  });
});
