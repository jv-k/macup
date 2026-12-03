// Which built-ins can put a package back to an earlier version, and the
// command each runs (#252, ADR 0074). Presence of `rollback` is the
// capability (ADR 0039), so a backend that cannot install an earlier version
// reliably must not declare it.

import { describe, expect, it } from 'vitest';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import type { PluginContext } from '../../../src/plugins/types';

const EXPECTED: Readonly<Record<string, string | undefined>> = {
  npm: '[dry-run] npm install -g left-pad@1.2.0',
  pnpm: '[dry-run] pnpm add -g left-pad@1.2.0',
  pip: '[dry-run] pip3 install left-pad==1.2.0',
};

describe('Plugin.rollback', () => {
  it.each(BUILTIN_PLUGINS.map((p) => [p.manifest.id, p] as const))(
    '%s rolls back with the expected command, or not at all',
    async (id, plugin) => {
      const lines: string[] = [];
      const ctx: PluginContext = {
        // No fixtures: a dry run must reach no subprocess.
        exec: new FixtureExecRunner({ fixtures: [] }),
        log: { info: (m) => lines.push(m), warn: () => {}, error: () => {}, debug: () => {} },
        signal: new AbortController().signal,
      };
      await plugin.rollback?.(ctx, { kind: id, name: 'left-pad' }, '1.2.0', { dryRun: true });
      expect(lines.length > 0 ? lines : undefined).toEqual(
        EXPECTED[id] === undefined ? undefined : [EXPECTED[id]],
      );
    },
  );
});
