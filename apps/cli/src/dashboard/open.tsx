/**
 * Opens the dashboard on the terminal and resolves when the user quits
 * (ADR 0064). The CLI reaches this module only through a dynamic `import()`
 * behind the hidden `--dashboard` flag, so no verb loads OpenTUI or its native
 * library. A session that changed nothing prints nothing on exit.
 *
 * @module
 */

import { createCliRenderer } from '@opentui/core';
import { createRoot } from '@opentui/react';
import type { CliDeps } from '../cli/types';
import type { Plugin } from '../plugins/types';
import { THEMES, currentTheme, roundPills } from '../ui/theme';
import { Dashboard } from './app';
import { checkBackend } from './checks';
import { trackedPackages } from './rows';
import { buildTabs } from './tabs';

/** Draw the dashboard full screen until the user quits. */
export async function openDashboard(deps: CliDeps): Promise<void> {
  const store = await deps.getStore();
  const tabs = buildTabs(deps.registry, store);
  const tracked = trackedPackages(deps.registry, store);
  // Quitting stops the checks still running, so a slow backend does not hold
  // the shell after the screen is gone. Ctrl-C reaches them through deps.signal.
  const checks = new AbortController();
  const signal = AbortSignal.any([deps.signal, checks.signal]);
  const check = (plugin: Plugin) => checkBackend(plugin, { exec: deps.exec, signal }, store);
  const colors = THEMES[deps.color ? currentTheme() : 'mono'].colors;
  const renderer = await createCliRenderer({ exitOnCtrlC: false });
  const root = createRoot(renderer);
  await new Promise<void>((resolve) => {
    const quit = () => {
      checks.abort();
      root.unmount();
      renderer.destroy();
      resolve();
    };
    root.render(
      <Dashboard
        tabs={tabs}
        plugins={deps.registry}
        tracked={tracked}
        check={check}
        colors={colors}
        roundPills={roundPills()}
        onQuit={quit}
      />,
    );
  });
  await renderer.closed;
}
