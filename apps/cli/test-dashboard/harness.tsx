// The render harness for the dashboard suite (ADR 0066): renders the shell
// into OpenTUI's test renderer at a given size and hands back the frame and
// the mock keys. Its data comes the way the vitest suite's does: the registry
// filtered through a FixtureExecRunner's PATH and a real ConfigStore over a
// throwaway applist, so nothing here runs a backend or reads the user's files.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testRender } from '@opentui/react/test-utils';
import { act } from 'react';
import { Dashboard } from '../src/dashboard/app';
import { buildTabs } from '../src/dashboard/tabs';
import { FixtureExecRunner } from '../src/exec/fixtures';
import { BUILTIN_PLUGINS, buildRegistry } from '../src/plugins/registry';
import { THEMES } from '../src/ui/theme';
import { writeApplistStore } from '../test/fixtures/applist-store';

/** The applist every render test reads: two backends track packages. */
export const APPLIST = 'brew:\n  formulas: [git, ripgrep]\n  casks: [iterm2]\nnpm: [typescript]\n';

/** Every built-in backend on the fake PATH, so the bar holds all of them. */
const runner = new FixtureExecRunner({
  fixtures: [],
  onPath: BUILTIN_PLUGINS.flatMap((p) => p.manifest.requires),
});

/** The shell at `width` by `height`, after its first frame. Dispose it when done. */
export async function renderDashboard(width: number, height: number) {
  const dir = await mkdtemp(join(tmpdir(), 'macup-dashboard-'));
  const registry = buildRegistry(BUILTIN_PLUGINS, {
    platform: 'darwin',
    onPath: (bin) => runner.onPath(bin),
  });
  const tabs = buildTabs(registry, await writeApplistStore(dir, APPLIST));
  const quits: number[] = [];
  const setup = await testRender(
    <Dashboard
      tabs={tabs}
      colors={THEMES.monokai.colors}
      roundPills
      onQuit={() => quits.push(1)}
    />,
    { width, height },
  );
  await setup.renderOnce();
  return {
    ...setup,
    quits,
    async dispose() {
      // The renderer unmounts the tree as it closes, a React update like a key press.
      await act(() => setup.dispose());
      await rm(dir, { recursive: true, force: true });
    },
  };
}
