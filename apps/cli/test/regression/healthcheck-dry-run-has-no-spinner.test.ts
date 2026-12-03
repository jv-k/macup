// Regression guard for #200: since #152 a `--dry-run` health check prints its
// `[dry-run] <backend> doctor` line and runs nothing, but the host still
// wrapped it in the "Checking <id> health…" spinner, so a terminal showed
// "Checking brew health… done." around a line that said nothing ran.
//
// The spinner only draws on a TTY with the bar on, so these cases turn both
// on and read every write to stdout and stderr, the spinner's own included.
// The fake plugin is the stateful one the command suites share.

import { runCommand } from 'citty';
import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackageRef, Plugin } from '../../src/plugins/types';
import { tempApplist } from '../fixtures/applist';
import {
  type FakePluginOptions,
  captureConsole,
  commandFor,
  fakePlugin,
} from '../fixtures/fake-plugin';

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
  let out: MockInstance<typeof process.stdout.write>;
  let err: MockInstance<typeof process.stderr.write>;
  let isTty: PropertyDescriptor | undefined;

  beforeEach(() => {
    out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    isTty = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
  });

  afterEach(() => {
    out.mockRestore();
    err.mockRestore();
    if (isTty) Object.defineProperty(process.stdout, 'isTTY', isTty);
    else Reflect.deleteProperty(process.stdout, 'isTTY');
  });

  // Everything the run wrote anywhere: console lines and raw stream writes.
  const everything = () =>
    [io.stdout(), io.stderr(), ...out.mock.calls, ...err.mock.calls]
      .map((c) => String(Array.isArray(c) ? c[0] : c))
      .join('\n');

  it.each<{ verb: string; opts: FakePluginOptions; args: string[] }>([
    { verb: 'install', opts: { verb: 'install' }, args: ['alpha', '--dry-run'] },
    { verb: 'update', opts: { verb: 'update', outdated: ['alpha'] }, args: ['--all', '--dry-run'] },
  ])(
    '$verb --dry-run prints no health spinner and checks once with dryRun',
    async ({ opts, args }) => {
      const plugin = withHealthCheck(opts);
      await runCommand(commandFor(plugin, applist, { suppressBar: false }), { rawArgs: args });

      expect(everything()).not.toContain(HEALTH_SPINNER);
      expect(plugin.healthCheck).toHaveBeenCalledTimes(1);
      expect(plugin.healthCheck).toHaveBeenCalledWith(expect.anything(), { dryRun: true });
    },
  );

  it('without --dry-run the health check keeps its spinner', async () => {
    const plugin = withHealthCheck({ verb: 'install' });
    await runCommand(commandFor(plugin, applist, { suppressBar: false }), { rawArgs: ['alpha'] });

    expect(everything()).toContain(HEALTH_SPINNER);
    expect(plugin.healthCheck).toHaveBeenCalledWith(expect.anything(), { dryRun: false });
  });
});

// #216: since #142 the single-plugin health check runs after the batch and
// before the "Verifying" probe, the after-batch `list()` the report
// classifies against. Nothing pinned that order.
describe('the health check runs before the after-batch probe (#216)', () => {
  const applist = tempApplist();
  captureConsole();

  it('install calls healthCheck after the last ref and before the last list()', async () => {
    const plugin = withHealthCheck({ verb: 'install' });
    const order: string[] = [];
    const list = plugin.list;
    plugin.list = vi.fn(async (...a: Parameters<typeof list>) => {
      order.push('list');
      return list(...a);
    });
    const install = plugin.install;
    plugin.install = vi.fn(async (ctx, refs: readonly PackageRef[], o) => {
      order.push('install');
      return install?.(ctx, refs, o);
    });
    plugin.healthCheck = vi.fn(async () => {
      order.push('healthCheck');
    });

    await runCommand(commandFor(plugin, applist), { rawArgs: ['alpha', 'beta'] });

    expect(order).toEqual(['list', 'install', 'install', 'healthCheck', 'list']);
  });
});
