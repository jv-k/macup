// #739: the shared check names the missing command, and says how to install
// it when the plugin gives a hint for that command.

import { describe, expect, it } from 'vitest';
import { ErrPluginUnavailable } from '../../../src/errors';
import { defaultCheck } from '../../../src/plugins/defaults';
import type { InstallHint } from '../../../src/plugins/install-hints';
import type { PluginContext } from '../../../src/plugins/types';

const silentLog = { info() {}, warn() {}, error() {}, debug() {} };

function ctx(onPath: readonly string[]): PluginContext {
  return {
    exec: {
      run: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      onPath: (bin: string) => onPath.includes(bin),
    },
    log: silentLog,
    signal: new AbortController().signal,
  };
}

describe('defaultCheck', () => {
  const hints: Readonly<Record<string, InstallHint>> = {
    brew: { from: 'https://brew.sh' },
    go: { run: 'brew install go' },
  };

  it.each([
    ['a page hint', ['brew'], hints, '`brew` was not found on PATH (install from https://brew.sh)'],
    [
      'a command hint',
      ['go'],
      hints,
      '`go` was not found on PATH (install with `brew install go`)',
    ],
    ['no hint for the command', ['pkgutil'], hints, '`pkgutil` was not found on PATH'],
    ['no hints passed', ['brew'], undefined, '`brew` was not found on PATH'],
  ])('names the first missing command, with %s', async (_, requires, given, reason) => {
    const err = await defaultCheck('demo', requires, given)(ctx([])).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErrPluginUnavailable);
    expect((err as ErrPluginUnavailable).reason).toBe(reason);
  });

  it('resolves when every required command is on PATH', async () => {
    await expect(defaultCheck('demo', ['brew'], hints)(ctx(['brew']))).resolves.toBeUndefined();
  });
});
