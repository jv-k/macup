// The render harness for the dashboard suite (ADR 0066): renders the dashboard
// into OpenTUI's test renderer at a given size and hands back the frame and
// the mock keys. Its data comes the way the vitest suite's does: the registry
// filtered through a FixtureExecRunner's PATH, the plugins' committed
// recordings, and a real ConfigStore over a throwaway applist, so nothing here
// runs a backend or reads the user's files.
//
// Every backend's check waits behind one gate, so a frame is taken at a known
// point: before `answer()` every backend is checking, after it every check has
// landed. `hold()` closes the gate again for the next round of checks. A verb
// waits behind the same gate, so a frame can be taken while it runs, and
// `answer()` lets it finish.
//
// The runner streams a user-action's recorded stdout to the dashboard's sink,
// as a live backend's output would arrive, and once a verb has run, a listing
// in AFTER_VERB answers in place of its recording, so the listing that judges
// the verb sees the package changed. A search answers from SEARCHES, behind
// the same gate.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testRender } from '@opentui/react/test-utils';
import { act } from 'react';
import { Dashboard } from '../src/dashboard/app';
import { checkBackend } from '../src/dashboard/checks';
import { trackedPackages } from '../src/dashboard/rows';
import { DashboardSession } from '../src/dashboard/session';
import { buildTabs } from '../src/dashboard/tabs';
import { type FixtureEntry, FixtureExecRunner, loadFixtures } from '../src/exec/fixtures';
import { StreamingExecRunner } from '../src/exec/streaming';
import { BUILTIN_PLUGINS, buildRegistry } from '../src/plugins/registry';
import type { ExecResult, ExecRunOptions, ExecRunner, Plugin } from '../src/plugins/types';
import { THEMES } from '../src/ui/theme';
import { writeApplistStore } from '../test/fixtures/applist-store';

/**
 * The applist every render test reads. brew and npm answer from their
 * recordings, and pnpm has no recording, so its check fails.
 */
export const APPLIST =
  'brew:\n  formulas: [git, ripgrep]\n  casks: [iterm2]\nnpm: [typescript]\npnpm: [turbo]\n';

/** The recordings the backends answer from. A backend with none fails its check. */
const RECORDINGS = ['brew', 'npm', 'mas', 'xcode', 'system'];

/** What npm's outdated listing says once a verb has updated typescript. */
const AFTER_VERB: readonly FixtureEntry[] = [
  {
    cmd: 'npm',
    args: ['outdated', '-g', '--json'],
    result: { stdout: '{}', stderr: '', exitCode: 0 },
  },
];

/** What the backends' searches find: npm's for `prettier`, and brew's casks for `iterm`. */
const SEARCHES: readonly FixtureEntry[] = [
  {
    cmd: 'npm',
    args: ['search', '--json', 'prettier'],
    result: {
      stdout: JSON.stringify([
        { name: 'prettier', description: 'Prettier is an opinionated code formatter' },
        {
          name: 'eslint-config-prettier',
          description: 'Turns off rules that conflict with Prettier',
        },
        {
          name: 'typescript',
          description: 'TypeScript is a language for application-scale JavaScript',
        },
      ]),
      stderr: '',
      exitCode: 0,
    },
  },
  {
    cmd: 'brew',
    args: ['search', '--cask', 'iterm'],
    result: { stdout: 'iterm2\niterm2@beta\n', stderr: '', exitCode: 0 },
  },
];

/** A runner that waits for its gate before it answers. */
class GatedRunner implements ExecRunner {
  private gate!: Promise<void>;
  private release!: () => void;
  private readonly after = new FixtureExecRunner({ fixtures: AFTER_VERB });
  private changed = false;

  constructor(private readonly inner: FixtureExecRunner) {
    this.hold();
  }

  hold(): void {
    this.gate = new Promise((resolve) => {
      this.release = resolve;
    });
  }

  open(): void {
    this.release();
  }

  async run(cmd: string, args: readonly string[], opts: ExecRunOptions = {}): Promise<ExecResult> {
    await this.gate;
    if (opts.kind === 'user-action') {
      this.changed = true;
      const result = await this.inner.run(cmd, args);
      opts.onStdout?.(result.stdout);
      return result;
    }
    return this.changed
      ? this.after.run(cmd, args).catch(() => this.inner.run(cmd, args))
      : this.inner.run(cmd, args);
  }

  onPath(cmd: string): boolean {
    return this.inner.onPath(cmd);
  }
}

/** The dashboard at `width` by `height`, after its first frame. Dispose it when done. */
export async function renderDashboard(width: number, height: number) {
  const dir = await mkdtemp(join(tmpdir(), 'macup-dashboard-'));
  const recordings = await Promise.all(
    RECORDINGS.map((name) =>
      loadFixtures(join(import.meta.dir, `../test/fixtures/recordings/${name}.json`)),
    ),
  );
  const runner = new GatedRunner(
    new FixtureExecRunner({
      fixtures: [...recordings.flat(), ...SEARCHES],
      // Every built-in backend on the fake PATH, so the bar holds all of them.
      onPath: BUILTIN_PLUGINS.flatMap((p) => p.manifest.requires),
    }),
  );
  const registry = buildRegistry(BUILTIN_PLUGINS, {
    platform: 'darwin',
    onPath: (bin) => runner.onPath(bin),
  });
  const store = await writeApplistStore(dir, APPLIST);
  const inFlight: Promise<unknown>[] = [];
  const signal = new AbortController().signal;
  const check = (plugin: Plugin) => {
    const outcome = checkBackend(plugin, { exec: runner, signal }, store);
    inFlight.push(outcome);
    return outcome;
  };
  // The verbs stream through the session's sink, as the CLI's runner does
  // while the dashboard is open.
  const streaming = new StreamingExecRunner(runner);
  const session = new DashboardSession({
    plugins: registry,
    exec: streaming,
    signal,
    store,
    check,
    // No render test elevates: OpenTUI's test renderer cannot suspend.
    authorize: async () => undefined,
  });
  streaming.setSink(session.sink);
  const quits: number[] = [];
  const setup = await testRender(
    <Dashboard
      tabs={buildTabs(registry, store)}
      plugins={registry}
      tracked={trackedPackages(registry, store)}
      check={check}
      session={session}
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
    session,
    /** Let every check started so far, and the verb running, answer, then draw the frame. */
    async answer() {
      await act(async () => {
        runner.open();
        await session.settled();
        await Promise.all(inFlight);
      });
      await setup.renderOnce();
    },
    /** Keep the next round of checks waiting until the next `answer()`. */
    hold() {
      runner.hold();
    },
    /** Press keys, then draw the frame. */
    async press(keys: () => void) {
      await act(async () => keys());
      await setup.renderOnce();
    },
    async dispose() {
      // The renderer unmounts the tree as it closes, a React update like a key press.
      await act(() => setup.dispose());
      await rm(dir, { recursive: true, force: true });
    },
  };
}
