/**
 * Opens the dashboard on the terminal and resolves when the user quits
 * (ADR 0064). The CLI reaches this module only through a dynamic `import()`
 * behind the hidden `--dashboard` flag, so no verb loads OpenTUI or its native
 * library. While the dashboard is open, the streamed subprocess output goes
 * to its run window rather than the terminal. On exit the session's mutation
 * report prints to scrollback, and a session that changed nothing prints
 * nothing. A verb that needs root suspends the renderer while sudo asks for
 * the password on the normal screen, then the dashboard comes back (ADR 0040).
 * An update writes its Run record through the same sink as the command line
 * (ADR 0078), so `undo --run` can put it back. The first round of the
 * adopted set opens here and prints its warnings before the screen is taken.
 * A verb that changes `bundles:`, `state.yaml` or the applist's lists opens
 * the next round, which prints nothing (ADR 0093).
 *
 * With no applist at the default path, the first-run wizard opens over the
 * Dashboard (#673, ADR 0096). The check runs before the store loads, and a
 * named applist that is missing stays the store's error (ADR 0044).
 * `macup setup` opens the wizard whatever is on disk (#674), and tells it
 * whether an applist is there, so its copy says it merges rather than writes.
 *
 * As it opens, the Dashboard asks once whether a newer macup is out, through
 * the read-only check of `macup self-update` (ADR 0098), and its Update
 * macup button runs that command's update through the session.
 *
 * The renderer asks for the kitty keyboard protocol, so Alt shows each key
 * (#535). A theme that c or C picks is saved as the applist's `ui.theme`
 * through the store, unless `--theme` chose the run's theme.
 *
 * @module
 */

import { existsSync } from 'node:fs';
import { createCliRenderer } from '@opentui/core';
import { createRoot } from '@opentui/react';
import type { LaunchOptions } from '../cli/launch-dashboard';
import type { CliDeps } from '../cli/types';
import { buildCheckDeps, runDoctorChecks } from '../commands/doctor';
import { type SelfUpdateOptions, runSelfUpdate, runningCopy } from '../commands/self-update';
import { wantsGuiPrompt, writeAskpass } from '../exec/askpass';
import { NoTerminalExecRunner } from '../exec/no-terminal';
import { isOnPath } from '../exec/on-path';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { ElevatableOperation, Plugin } from '../plugins/types';
import * as log from '../ui/log';
import { type ThemeName, currentTheme, roundPills, themeColors } from '../ui/theme';
import { getVersion } from '../version';
import { Dashboard } from './app';
import { homeRelative, loadBundles } from './bundles';
import { checkBackend } from './checks';
import { copyText } from './clipboard';
import { trackForFix } from './doctor';
import { authorizeOnNormalScreen } from './elevate';
import { KITTY_KEYBOARD } from './keymap';
import { trackedPackages } from './rows';
import { newerMacup } from './self-update';
import { DashboardSession, type SupportedPlugin } from './session';
import { openGitHub } from './star';
import { buildTabs } from './tabs';
import { opensWizard } from './wizard';

/**
 * Every built-in this OS supports, in registry order, and whether it is
 * Available, for Settings (ADR 0099). A plugin in the registry is. A disabled
 * one is when its commands are on PATH, as the registry would have judged it.
 */
function supportedPlugins(deps: CliDeps): SupportedPlugin[] {
  const kept = new Set(deps.registry.map((p) => p.manifest.id));
  return BUILTIN_PLUGINS.filter((p) => p.manifest.supportedOS.includes(deps.platform)).map(
    (plugin) => ({
      plugin,
      available:
        kept.has(plugin.manifest.id) ||
        ((deps.disabled ?? []).includes(plugin) &&
          plugin.manifest.requires.every((bin) => isOnPath(bin, deps.env))),
    }),
  );
}

/** Draw the dashboard full screen until the user quits, then print what the session changed. */
export async function openDashboard(cli: CliDeps, options: LaunchOptions = {}): Promise<void> {
  // No command the dashboard runs may take the terminal: a sudo inside one
  // fails at once rather than asking over the screen. sudo itself keeps it,
  // for the one password check on the normal screen (ADR 0101, #718).
  const exec = new NoTerminalExecRunner(cli.exec);
  const deps: CliDeps = { ...cli, exec, pluginContext: { ...cli.pluginContext, exec } };
  // Read before the store loads, which never writes a missing applist.
  const paths = deps.resolvePaths();
  const existing = existsSync(paths.applistPath);
  const wizard = opensWizard(paths, () => existing, options.setup === true);
  const store = await deps.getStore();
  // The table, the badges and the plans read the adopted bundles too (#81),
  // and the first round's warnings print here, before the screen is taken
  // (ADR 0063, ADR 0093).
  let round = await deps.trackedRound(store);
  const tabs = buildTabs(deps.registry, round.view);
  const tracked = trackedPackages(deps.registry, round.view);
  // Quitting stops the checks and the verb still running, so a slow backend
  // does not hold the shell after the screen is gone. Ctrl-C reaches them
  // through deps.signal.
  const stop = new AbortController();
  const signal = AbortSignal.any([deps.signal, stop.signal]);
  // A backend's listing reads the round open now, so the check after a
  // bundle verb marks the bundle's packages tracked.
  const check = (plugin: Plugin) => checkBackend(plugin, { exec: deps.exec, signal }, round.view);
  // The doctor tab runs the doctor's own checks, stopped by the same quit.
  // Settings can change the disabled plugins while the Dashboard is open, so
  // each run reads them from the applist (ADR 0099).
  const doctor = () =>
    runDoctorChecks({ ...buildCheckDeps(deps), disabled: store.disabledPlugins(), signal });
  // The Doctor window's Fix IDs button tracks the apps with no ID again (#730).
  const fixIds = trackForFix(deps.registry, store, { exec: deps.exec, log: deps.log, signal });
  // The bundles tab reads the round's adopted set and the other bundles,
  // offline (#350), and its verbs act on them through the bundle operations
  // (#351). Their plugin set is the built-ins, unfiltered by PATH, as the
  // CLI's bundle verbs use, so a target whose backend is missing probes
  // unavailable.
  const bundleDeps = {
    store,
    applistPath: paths.applistPath,
    env: deps.env,
    home: deps.home,
    cwd: deps.cwd ?? process.cwd(),
    disabled: (deps.disabled ?? []).map((p) => p.manifest.id),
  };
  const bundles = () => loadBundles({ ...bundleDeps, exec: deps.exec }, round.set);
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    useMouse: true,
    useKittyKeyboard: KITTY_KEYBOARD,
  });
  // macup's own update (ADR 0098), as `macup self-update` runs it (ADR 0069):
  // the check reads only, and the update streams to the Update window.
  const selfUpdate = (options: SelfUpdateOptions = {}) =>
    runSelfUpdate(
      {
        exec: deps.exec,
        signal,
        ...runningCopy(process.argv, process.execPath, deps.env),
        currentVersion: getVersion(),
        env: deps.env,
        arch: process.arch,
      },
      options,
    );
  const authorize = (plugins: readonly Plugin[], verb: ElevatableOperation) =>
    authorizeOnNormalScreen(renderer, plugins, verb, {
      exec: deps.exec,
      signal,
      // OpenTUI captures console.log while it runs, so the line goes past it.
      print: log.printDirect,
      // A macOS dialog asks for the password, so the screen stays (ADR 0107).
      ...(wantsGuiPrompt(deps.env) ? { askpass: () => writeAskpass() } : {}),
    });
  const session = new DashboardSession({
    plugins: deps.registry,
    supported: supportedPlugins(deps),
    exec: deps.exec,
    signal,
    store,
    rounds: {
      first: round,
      next: async () => {
        round = await deps.trackedRound(store);
        return round;
      },
    },
    check,
    authorize,
    // A Dashboard update writes its Run record, as the command line's does (ADR 0078).
    ...(deps.recordRun ? { recordRun: deps.recordRun } : {}),
    bundles: bundleDeps,
    selfUpdate: () => selfUpdate(),
    // MACUP_PILLS outranks the pill style Settings writes (ADR 0064).
    env: deps.env,
  });
  // A terminal without 24-bit colour, Apple's Terminal among them, gets the
  // theme's 256-colour fallback (#446), at the depth bootstrap decided for the
  // run (#581), which themeColors reads when it is given no depth. Without
  // colour, every theme draws as mono.
  const colorsFor = (theme: ThemeName) => themeColors(deps.color ? theme : 'mono');
  // Copy to clipboard goes through OSC 52, but for Apple's Terminal, which
  // does not take it, where pbcopy runs through the runner (#446).
  const appleTerminal = deps.env.TERM_PROGRAM === 'Apple_Terminal';
  const copy = (text: string) =>
    copyText(text, {
      osc52: (t) => !appleTerminal && renderer.copyToClipboardOSC52(t),
      exec: deps.exec,
      signal,
    });
  // About's Star on GitHub button opens the page with open, through the runner (#564).
  const star = () => openGitHub({ exec: deps.exec, signal });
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
          fixIds={fixIds}
          copy={copy}
          star={star}
          selfUpdate={() => newerMacup(() => selfUpdate({ check: true }))}
          bundles={bundles}
          session={session}
          theme={currentTheme()}
          colorsFor={colorsFor}
          // A pick on c or C is saved as `ui.theme`, unless --theme chose the
          // run's theme, when it lasts for this run only (#535). Settings
          // saves its pick either way, through the same saver (#698). The
          // session saves it, so the exit report lists it (#732).
          saveTheme={(theme) => session.saveTheme(theme)}
          themeFromFlag={deps.themeFromFlag === true}
          plain={!deps.color}
          roundPills={roundPills()}
          onQuit={quit}
          {...(wizard
            ? { wizard: { applistPath: homeRelative(paths.applistPath, deps.home), existing } }
            : {})}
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
