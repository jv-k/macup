// Regression guard for #200: since #152 a `--dry-run` health check prints its
// `[dry-run] <backend> doctor` line and runs nothing, but the host still
// wrapped it in the "Checking <id> health…" spinner, so a terminal showed
// "Checking brew health… done." around a line that said nothing ran.
//
// The spinner only draws on a TTY with the bar on, so these cases turn both
// on and read every write to stdout and stderr, the spinner's own included.
// The fake plugin is the stateful one the command suites share. The text read
// is the spinner's start and done message, written once each, never an
// animation frame, so the assertions do not depend on timing.

import { runCommand } from 'citty';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Plugin } from '../../src/plugins/types';
import { tempApplist } from '../fixtures/applist';
import {
  type FakePluginOptions,
  captureConsole,
  commandFor,
  fakePlugin,
} from '../fixtures/fake-plugin';
import { captureStreams } from '../fixtures/streams';
import { fakeTerminal } from '../fixtures/terminal';

const HEALTH_SPINNER = 'Checking fake health';

// A fake plugin of either verb that declares a health check.
function withHealthCheck(opts: FakePluginOptions): Plugin {
  const plugin = fakePlugin(opts);
  plugin.healthCheck = vi.fn(async () => {});
  return plugin;
}

describe('regression: a --dry-run health check runs without its spinner (#200)', () => {
  const applist = tempApplist();
  const io = captureConsole();
  let restoreTerminal: () => void;

  beforeEach(() => {
    restoreTerminal = fakeTerminal({ stdout: true });
  });

  afterEach(() => restoreTerminal());

  // Run the command, then return everything it wrote anywhere: console lines
  // and raw stream writes.
  const runAndCollect = async (plugin: Plugin, args: string[]) => {
    const { stdout, stderr } = await captureStreams(() =>
      runCommand(commandFor(plugin, applist, { suppressBar: false }), { rawArgs: args }),
    );
    return [io.stdout(), io.stderr(), stdout, stderr].join('\n');
  };

  it.each<{ verb: string; opts: FakePluginOptions; args: string[] }>([
    { verb: 'install', opts: { verb: 'install' }, args: ['alpha', '--dry-run'] },
    { verb: 'update', opts: { verb: 'update', outdated: ['alpha'] }, args: ['--all', '--dry-run'] },
  ])(
    '$verb --dry-run prints no health spinner and checks once with dryRun',
    async ({ opts, args }) => {
      const plugin = withHealthCheck(opts);

      expect(await runAndCollect(plugin, args)).not.toContain(HEALTH_SPINNER);
      expect(plugin.healthCheck).toHaveBeenCalledTimes(1);
      expect(plugin.healthCheck).toHaveBeenCalledWith(expect.anything(), { dryRun: true });
    },
  );

  it('without --dry-run the health check keeps its spinner', async () => {
    const plugin = withHealthCheck({ verb: 'install' });

    expect(await runAndCollect(plugin, ['alpha'])).toContain(HEALTH_SPINNER);
  });
});
