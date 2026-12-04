/**
 * Opens the dashboard on the terminal and resolves when the user quits
 * (ADR 0064). The CLI reaches this module only through a dynamic `import()`
 * behind the hidden `--dashboard` flag, so no verb loads OpenTUI or its native
 * library. While the dashboard is open, the streamed subprocess output goes
 * to its drawer rather than the terminal. On exit the session's mutation
 * report prints to scrollback, and a session that changed nothing prints
 * nothing. A verb that needs root suspends the renderer while sudo asks for
 * the password on the normal screen, then the dashboard comes back (ADR 0040).
 * An update writes its Run record through the same sink as the command line
 * (ADR 0078), so `undo --run` can put it back.
 *
 * @module
 */

import { createCliRenderer } from '@opentui/core';
import { createRoot } from '@opentui/react';
import type { CliDeps } from '../cli/types';
import { buildCheckDeps, runDoctorChecks } from '../commands/doctor';
import type { ElevatableOperation, Plugin } from '../plugins/types';
import * as log from '../ui/log';
import { THEMES, currentTheme, roundPills } from '../ui/theme';
import { Dashboard } from './app';
import { loadBundles } from './bundles';
import { checkBackend } from './checks';
import { authorizeOnNormalScreen } from './elevate';
import { trackedPackages } from './rows';
import { DashboardSession } from './session';
import { buildTabs } from './tabs';

/** Draw the dashboard full screen until the user quits, then print what the session changed. */
export async function openDashboard(deps: CliDeps): Promise<void> {
  const store = await deps.getStore();
  // The table, the badges and the plans read the adopted bundles too (#81),
  // and the warnings print here, before the screen is taken (ADR 0063).
  const view = deps.trackedView ? await deps.trackedView(store, 'act') : store;
  const tabs = buildTabs(deps.registry, view);
  const tracked = trackedPackages(deps.registry, view);
  // Quitting stops the checks and the verb still running, so a slow backend
  // does not hold the shell after the screen is gone. Ctrl-C reaches them
  // through deps.signal.
  const stop = new AbortController();
  const signal = AbortSignal.any([deps.signal, stop.signal]);
  const check = (plugin: Plugin) => checkBackend(plugin, { exec: deps.exec, signal }, view);
  // The doctor tab runs the doctor's own checks, stopped by the same quit.
  const doctor = () => runDoctorChecks({ ...buildCheckDeps(deps), signal });
  // The bundles tab reads the applist's bundles, offline (#350), and its
  // verbs act on them through the bundle operations (#351). Their plugin set
  // is the built-ins, unfiltered by PATH, as the CLI's bundle verbs use, so a
  // target whose backend is missing probes unavailable.
  const bundleDeps = {
    store,
    applistPath: deps.resolvePaths().applistPath,
    env: deps.env,
    home: deps.home,
    cwd: deps.cwd ?? process.cwd(),
  };
  const bundles = () => loadBundles({ ...bundleDeps, exec: deps.exec });
  const renderer = await createCliRenderer({ exitOnCtrlC: false });
  const authorize = (plugins: readonly Plugin[], verb: ElevatableOperation) =>
    authorizeOnNormalScreen(renderer, plugins, verb, {
      exec: deps.exec,
      signal,
      // OpenTUI captures console.log while it runs, so the line goes past it.
      print: log.printDirect,
    });
  const session = new DashboardSession({
    plugins: deps.registry,
    exec: deps.exec,
    signal,
    store,
    tracked: view,
    check,
    authorize,
    // A Dashboard update writes its Run record, as the command line's does (ADR 0078).
    ...(deps.recordRun ? { recordRun: deps.recordRun } : {}),
    bundles: bundleDeps,
  });
  const colors = THEMES[deps.color ? currentTheme() : 'mono'].colors;
  const restoreStream = deps.streamTo?.(session.sink);
  const root = createRoot(renderer);
  try {
    await new Promise<void>((resolve) => {
      const quit = () => {
        stop.abort();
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
          doctor={doctor}
          bundles={bundles}
          session={session}
          colors={colors}
          roundPills={roundPills()}
          onQuit={quit}
        />,
      );
    });
    await renderer.closed;
    // A verb cut short by the quit records how far it got before the report prints.
    await session.settled();
  } finally {
    restoreStream?.();
  }
  session.printReport(deps.color);
}
