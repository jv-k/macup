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
// the same gate, as does an info command, from INFO.
//
// A backend can be made to hang, so its check runs out of time, and to come
// back, so r can check it again. A command can be taken off the checks' PATH,
// so its backend's check finds it missing. The doctor answers with a fixed
// report behind the same gate, or fails when asked to. Copy to clipboard
// keeps what it copied, and copies nothing when asked not to.
//
// The bundles tab reads bundle files and a state file written into the same
// sandbox, with XDG_CONFIG_HOME, XDG_STATE_HOME and XDG_CACHE_HOME inside it,
// and its read waits behind the same gate.
//
// A frame can be read for its style as well as its characters: `styleOf`
// finds a piece of text in the frame and says the colours and attributes its
// cells are drawn in, from the renderer's cell buffer.
//
// A dashboard can open on a first run (#673): no applist on disk, and the
// first-run wizard over it, its writes landing in the same sandbox.
//
// A dashboard can open with a newer macup out (ADR 0098): the copy under
// test is then a Homebrew install of 1.0.0, and the real self-update asks
// and upgrades through the fixture runner, its check behind the same gate.
//
// A dashboard can take its keys over the kitty keyboard protocol, as the
// Dashboard asks a terminal for it, so a test can hold Alt down and let it go
// (#535). Such a terminal reports the protocol after the first frame, as a
// real one answers the renderer's query. A theme that c or C picks is saved
// through the same store, unless the test says --theme chose the run's theme.

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CapturedFrame, RGBA } from '@opentui/core';
import {
  ManualClock,
  type TerminalCapabilitiesOverrides,
  setRendererCapabilities,
} from '@opentui/core/testing';
import { testRender } from '@opentui/react/test-utils';
import { act } from 'react';
import { openAdoptedSet } from '../src/bundles/adopted';
import { statePath } from '../src/bundles/state';
import { check as checkApplist } from '../src/commands/doctor/checks/config';
import {
  type CheckDeps,
  type DoctorFix,
  type DoctorReport,
  buildReport,
} from '../src/commands/doctor/report';
import { runSelfUpdate } from '../src/commands/self-update';
import { bundlesDir } from '../src/config/paths';
import { ConfigStore } from '../src/config/store';
import { Dashboard } from '../src/dashboard/app';
import { type BundleSourceLabel, homeRelative, loadBundles } from '../src/dashboard/bundles';
import { checkBackend } from '../src/dashboard/checks';
import { trackForFix } from '../src/dashboard/doctor';
import { KITTY_KEYBOARD } from '../src/dashboard/keymap';
import { trackedPackages } from '../src/dashboard/rows';
import { newerMacup } from '../src/dashboard/self-update';
import { DashboardSession } from '../src/dashboard/session';
import { buildTabs } from '../src/dashboard/tabs';
import { themeSaver } from '../src/dashboard/theme-cycle';
import { type FixtureEntry, FixtureExecRunner, loadFixtures } from '../src/exec/fixtures';
import { StreamingExecRunner } from '../src/exec/streaming';
import { BUILTIN_PLUGINS, buildRegistry, splitDisabled } from '../src/plugins/registry';
import type { ExecResult, ExecRunOptions, ExecRunner, Plugin } from '../src/plugins/types';
import { DEFAULT_THEME, GLYPHS, THEMES, type ThemeName } from '../src/ui/theme';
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

/**
 * What the backends' searches find: npm's for `prettier` and `nothing`, and
 * for `iterm`, which the ALL tab asks every plugin that can search, brew's
 * casks find two and the rest nothing.
 */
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
    cmd: 'npm',
    args: ['search', '--json', 'nothing'],
    result: { stdout: '[]', stderr: '', exitCode: 0 },
  },
  {
    cmd: 'brew',
    args: ['search', '--cask', 'iterm'],
    result: { stdout: 'iterm2\niterm2@beta\n', stderr: '', exitCode: 0 },
  },
  {
    cmd: 'brew',
    args: ['search', '--formula', 'iterm'],
    result: { stdout: '', stderr: '', exitCode: 0 },
  },
  {
    cmd: 'npm',
    args: ['search', '--json', 'iterm'],
    result: { stdout: '[]', stderr: '', exitCode: 0 },
  },
  {
    cmd: 'pnpm',
    args: ['search', '--json', 'iterm'],
    result: { stdout: '[]', stderr: '', exitCode: 0 },
  },
  {
    cmd: 'cargo',
    args: ['search', 'iterm', '--limit', '20'],
    result: { stdout: '', stderr: '', exitCode: 0 },
  },
  {
    cmd: 'mas',
    args: ['search', '--json', 'iterm'],
    result: {
      stdout: '',
      stderr: 'Error: No apps found in the App Store for search term: iterm\n',
      exitCode: 1,
    },
  },
];

/** What the backends' info commands print (#497): brew's for git and ripgrep, and npm's for typescript. */
const INFO: readonly FixtureEntry[] = [
  {
    cmd: 'brew',
    args: ['info', 'git'],
    result: {
      stdout: [
        '==> git: stable 2.43.0 (bottled), HEAD',
        'Distributed revision control system',
        'https://git-scm.com',
        'Installed',
        '/opt/homebrew/Cellar/git/2.40.0 (1,671 files, 53.9MB) *',
        '  Poured from bottle using the formulae.brew.sh API on 2026-03-02 at 10:12:01',
        'From: https://github.com/Homebrew/homebrew-core/blob/HEAD/Formula/g/git.rb',
        'License: GPL-2.0-only',
        '==> Dependencies',
        'Required: gettext ✔, pcre2 ✔',
        '==> Analytics',
        'install: 152,331 (30 days)',
        '',
      ].join('\n'),
      stderr: '',
      exitCode: 0,
    },
  },
  {
    cmd: 'brew',
    args: ['info', 'ripgrep'],
    result: {
      stdout:
        '==> ripgrep: stable 14.1.0 (bottled)\nSearch tool like grep and The Silver Searcher\n',
      stderr: '',
      exitCode: 0,
    },
  },
  {
    cmd: 'npm',
    args: ['view', 'typescript'],
    result: {
      stdout: 'typescript@5.4.5 | Apache-2.0 | deps: none | versions: 3253\n',
      stderr: '',
      exitCode: 0,
    },
  },
];

/**
 * Milliseconds the clock moves on after a lone Escape: past the input's wait
 * for the rest of an escape sequence, so the Escape lands as a key.
 */
const ESCAPE_FLUSH = 1000;

/** One run of cells drawn in the same style: their text, colours and attributes. */
export interface StyleRun {
  readonly text: string;
  /** `#rrggbb`, with an alpha byte after it when the colour is not opaque. */
  readonly fg: string;
  readonly bg: string;
  /** The `TextAttributes` bits, `BOLD | INVERSE` for example. */
  readonly attributes: number;
}

const hex = (color: RGBA): string => {
  const [r, g, b, a] = color.toInts();
  const bytes = a === 255 ? [r, g, b] : [r, g, b, a];
  return `#${bytes.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
};

/**
 * The style runs that draw the first `text` in `frame`, reading the rows top
 * to bottom. Text that crosses no style change is one run. Throws when the
 * frame does not hold `text`, so a test fails on the text and not on a style.
 */
export function styleOf(frame: CapturedFrame, text: string): StyleRun[] {
  for (const line of frame.lines) {
    const start = line.spans
      .map((s) => s.text)
      .join('')
      .indexOf(text);
    if (start < 0) continue;
    const end = start + text.length;
    const runs: StyleRun[] = [];
    let at = 0;
    for (const span of line.spans) {
      const from = Math.max(start, at);
      const to = Math.min(end, at + span.text.length);
      if (from < to) {
        runs.push({
          text: span.text.slice(from - at, to - at),
          fg: hex(span.fg),
          bg: hex(span.bg),
          attributes: span.attributes,
        });
      }
      at += span.text.length;
    }
    return runs;
  }
  throw new Error(`The frame does not hold "${text}"`);
}

/** What the doctor tab reports: the system box's facts, and sections with a finding of each level, one with detail lines. */
const DOCTOR_REPORT: DoctorReport = buildReport(
  '1.0.0',
  [
    {
      title: 'Environment',
      results: [
        { level: 'ok', label: 'node', detail: 'v22.11.0' },
        {
          level: 'warn',
          label: 'PATH',
          detail: 'Homebrew is not first on PATH',
          detailLines: ['/usr/bin comes before /opt/homebrew/bin'],
          hint: 'Put /opt/homebrew/bin before /usr/bin',
        },
      ],
    },
    {
      title: 'Applist',
      results: [{ level: 'ok', label: 'applist.yaml', detail: 'valid (0 pins, 0 skips)' }],
    },
    {
      title: 'Plugins',
      results: [
        {
          level: 'error',
          label: 'pnpm',
          detail: 'list probe failed',
          detailLines: ['pnpm ls -g exited 1: ERR_PNPM_NO_GLOBAL_BIN_DIR'],
        },
      ],
    },
    {
      title: 'Cache',
      results: [
        {
          level: 'ok',
          label: 'Bundles',
          detail: '3 entries, 48.0 KB (/Users/me/.cache/macup/bundles)',
        },
      ],
    },
  ],
  {
    os: { name: 'macOS', version: '15.1', build: '24B83' },
    model: 'Mac16,11',
    chip: 'Apple M4 Pro',
    arch: 'arm64',
    memoryBytes: 24 * 2 ** 30,
    disk: { freeBytes: 412e9, totalBytes: 994e9 },
    shell: '/bin/zsh',
    macupVersion: '1.0.0',
    backends: [
      { bin: 'brew', version: '4.4.6' },
      { bin: 'npm', version: '10.9.0' },
    ],
  },
);

/** A runner that waits for its gate before it answers. */
class GatedRunner implements ExecRunner {
  private gate!: Promise<void>;
  private release!: () => void;
  private readonly after = new FixtureExecRunner({ fixtures: AFTER_VERB });
  private changed = false;
  /** Commands that never answer, until {@link unhang}. */
  private readonly hung: Set<string>;
  /** Commands the checks find missing from PATH. */
  private readonly missing: ReadonlySet<string>;

  constructor(
    private readonly inner: FixtureExecRunner,
    hang: readonly string[],
    missing: readonly string[],
  ) {
    this.hung = new Set(hang);
    this.missing = new Set(missing);
    this.hold();
  }

  /** Let every hung command answer from now on. */
  unhang(): void {
    this.hung.clear();
  }

  /** Resolves when the gate opens. */
  wait(): Promise<void> {
    return this.gate;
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
    if (this.hung.has(cmd)) {
      // Answers only when the check gives up on it.
      await new Promise<never>((_, reject) =>
        opts.signal?.addEventListener('abort', () => reject(new Error(`${cmd} was stopped`)), {
          once: true,
        }),
      );
    }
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
    return !this.missing.has(cmd) && this.inner.onPath(cmd);
  }
}

/** How a render test may vary the dashboard: the theme, the pill style and the applist. */
export interface RenderOptions {
  /** The theme the dashboard draws in. Monokai Modern, the default theme, when absent. */
  readonly theme?: ThemeName;
  /** Whether pills get round caps. Round when absent. */
  readonly roundPills?: boolean;
  /** The applist the dashboard reads. {@link APPLIST} when absent. */
  readonly applist?: string;
  /** Commands whose runs never answer until `unhang()`. None when absent. */
  readonly hang?: readonly string[];
  /** How long each check may take, in milliseconds. The dashboard's own limits when absent. */
  readonly checkTimeoutMs?: number;
  /** Commands the checks find missing, though the registry holds their backend. */
  readonly missing?: readonly string[];
  /** Whether the doctor's checks fail rather than answer with their report. */
  readonly doctorFails?: boolean;
  /**
   * Whether the doctor's Applist section is the real check of the applist,
   * so it reports App Store apps with no ID and offers Fix IDs (#730).
   */
  readonly checkApplist?: boolean;
  /** Whether Copy to clipboard fails, as it does where neither OSC 52 nor pbcopy works. */
  readonly copyFails?: boolean;
  /** Answers that take the place of the recordings' for the same command. */
  readonly fixtures?: readonly FixtureEntry[];
  /** Bundle files by name, written into the bundles directory. None when absent. */
  readonly bundles?: Readonly<Record<string, string>>;
  /** The text of `state.yaml`. No state file when absent. */
  readonly state?: string;
  /** Whether the keys come over the kitty keyboard protocol, so Alt arrives on its own, and the terminal reports it. */
  readonly kitty?: boolean;
  /** Whether `--theme` chose the run's theme, so c and C save nothing, and Settings saves for a later run. */
  readonly themeFromFlag?: boolean;
  /** The pill style `MACUP_PILLS` holds, which outranks the applist's. None when absent. */
  readonly pillsVariable?: 'round' | 'square';
  /** Whether the terminal takes no colour, so every theme draws as mono. */
  readonly plain?: boolean;
  /** Whether no applist is on disk, so the first-run wizard opens over the Dashboard (#673). */
  readonly firstRun?: boolean;
  /** Whether `macup setup` opened the wizard over the applist on disk (#674). */
  readonly setup?: boolean;
  /**
   * The newest macup Homebrew publishes, for a copy at {@link MACUP_VERSION}
   * that Homebrew installed (ADR 0098). Absent, the Dashboard never asks.
   */
  readonly macupLatest?: string;
}

/** The version of the copy under test when {@link RenderOptions.macupLatest} is set. */
export const MACUP_VERSION = '1.0.0';

/** What Homebrew answers the self-update with, when it publishes macup `latest`. */
const macupFixtures = (latest: string): readonly FixtureEntry[] => [
  {
    cmd: 'brew',
    args: ['update'],
    result: { stdout: 'Already up-to-date.\n', stderr: '', exitCode: 0 },
  },
  {
    cmd: 'brew',
    args: ['info', '--json=v2', 'macup'],
    result: {
      stdout: JSON.stringify({ formulae: [{ versions: { stable: latest } }] }),
      stderr: '',
      exitCode: 0,
    },
  },
  {
    cmd: 'brew',
    args: ['upgrade', 'macup'],
    result: {
      stdout: `==> Upgrading macup\n==> Pouring macup--${latest}\n`,
      stderr: '',
      exitCode: 0,
    },
  },
];

/** The kitty protocol's left Alt key, pressed and let go. */
const ALT_DOWN = '\x1b[57443;3u';
const ALT_UP = '\x1b[57443;1:3u';

/** The dashboard at `width` by `height`, after its first frame. Dispose it when done. */
export async function renderDashboard(width: number, height: number, options: RenderOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'macup-dashboard-'));
  const recordings = await Promise.all(
    RECORDINGS.map((name) =>
      loadFixtures(join(import.meta.dir, `../test/fixtures/recordings/${name}.json`)),
    ),
  );
  const fixtures = new FixtureExecRunner({
    fixtures: [
      ...(options.fixtures ?? []),
      ...(options.macupLatest === undefined ? [] : macupFixtures(options.macupLatest)),
      ...recordings.flat(),
      ...SEARCHES,
      ...INFO,
    ],
    // Every built-in backend on the fake PATH, so the bar holds all of them.
    onPath: BUILTIN_PLUGINS.flatMap((p) => p.manifest.requires),
  });
  const runner = new GatedRunner(fixtures, options.hang ?? [], options.missing ?? []);
  const available = buildRegistry(BUILTIN_PLUGINS, {
    platform: 'darwin',
    onPath: (bin) => fixtures.onPath(bin),
  });
  const applistPath = join(dir, 'applist.yaml');
  const store = options.firstRun
    ? new ConfigStore({ applistPath, backupDir: join(dir, 'backups') })
    : await writeApplistStore(dir, options.applist ?? APPLIST);
  if (options.firstRun) await store.load();
  // As bootstrap splits it: a plugin the applist disables has no tab (ADR 0099).
  const registry = splitDisabled(available, store.disabledPlugins(), 'darwin').enabled;
  const env = {
    XDG_CONFIG_HOME: join(dir, 'config'),
    XDG_STATE_HOME: join(dir, 'state'),
    XDG_CACHE_HOME: join(dir, 'cache'),
  };
  for (const [name, text] of Object.entries(options.bundles ?? {})) {
    const path = join(bundlesDir(env, dir), `${name}.yaml`);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text, 'utf8');
  }
  if (options.state !== undefined) {
    const path = statePath(env, dir);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, options.state, 'utf8');
  }
  const inFlight: Promise<unknown>[] = [];
  // The checks of hung backends, which answer only when their time runs out.
  const hungFlight = new Set<Promise<unknown>>();
  // Aborted on dispose, so a hung check stops with its view rather than run to its time limit.
  const stop = new AbortController();
  const signal = stop.signal;
  const check = (plugin: Plugin) => {
    // Behind the gate too, so a check that runs no command, as a missing
    // backend's does, still lands when the test lets it.
    const outcome = runner
      .wait()
      .then(() => checkBackend(plugin, { exec: runner, signal }, store, options.checkTimeoutMs));
    inFlight.push(outcome);
    if (options.hang?.includes(plugin.manifest.id)) hungFlight.add(outcome);
    return outcome;
  };
  // Told of the doctor's next run, which the Fix IDs button starts once it has written.
  let nextDoctor: (outcome: Promise<unknown>) => void = () => {};
  const doctor = () => {
    const outcome = runner.wait().then(async () => {
      if (options.doctorFails) throw new Error('The config check could not read the applist');
      if (!options.checkApplist) return DOCTOR_REPORT;
      // The fields the Applist section reads.
      const deps: Pick<CheckDeps, 'paths' | 'plugins'> = {
        plugins: registry,
        paths: {
          applistPath,
          configDir: dir,
          backupDir: join(dir, 'backups'),
          source: 'home-macup',
          explicit: false,
        },
      };
      const applist = await checkApplist(deps);
      return buildReport(
        DOCTOR_REPORT.version,
        DOCTOR_REPORT.sections.map((s) => (s.title === applist.title ? applist : s)),
      );
    });
    inFlight.push(outcome.catch(() => undefined));
    nextDoctor(outcome);
    return outcome;
  };
  // The Doctor window's Fix IDs button runs the real track, behind the gate (#730).
  const trackFix = trackForFix(registry, store, {
    exec: runner,
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    signal,
  });
  // One `answer()` lets the fix and the checks it runs again both land.
  const fixIds = (fix: DoctorFix) => {
    const rerun = new Promise<unknown>((resolve) => {
      nextDoctor = (checks) => {
        nextDoctor = () => {};
        resolve(checks.catch(() => undefined));
      };
    });
    const outcome = runner.wait().then(() => trackFix(fix));
    inFlight.push(outcome.then(() => rerun).catch(() => undefined));
    return outcome;
  };
  // Each read opens the adopted set again: the render tests do not run the
  // Dashboard's rounds, which test/unit/dashboard/bundle-session.test.ts proves.
  const bundles = () => {
    const input = {
      store,
      applistPath: join(dir, 'applist.yaml'),
      env,
      home: dir,
      cwd: dir,
      exec: runner,
    };
    const outcome = runner
      .wait()
      .then(async () => loadBundles(input, await openAdoptedSet(store, input)));
    inFlight.push(outcome.catch(() => undefined));
    return outcome;
  };
  // The verbs stream through the session's sink, as the CLI's runner does
  // while the dashboard is open.
  const streaming = new StreamingExecRunner(runner);
  // The wizard's availability checks run no command, so they wait behind the
  // gate here, as the checks do, and land when the test lets them (#673).
  class GatedSession extends DashboardSession {
    override availability(id: string) {
      const outcome = runner.wait().then(() => super.availability(id));
      inFlight.push(outcome);
      return outcome;
    }
  }
  // The real self-update over a Homebrew copy, through the streaming runner (ADR 0098).
  const selfUpdate = (check: boolean) =>
    runSelfUpdate(
      {
        exec: streaming,
        signal,
        paths: [`/opt/homebrew/Cellar/macup/${MACUP_VERSION}/bin/macup`],
        currentVersion: MACUP_VERSION,
        env: {},
        compiled: false,
        arch: 'arm64',
      },
      { check },
    );
  const askSelfUpdate = () => {
    const outcome = runner.wait().then(() => newerMacup(() => selfUpdate(true)));
    inFlight.push(outcome);
    return outcome;
  };
  const session = new GatedSession({
    plugins: registry,
    // Every built-in is on the fake PATH, so Settings lists each one Available.
    supported: available.map((plugin) => ({ plugin, available: true })),
    exec: streaming,
    signal,
    store,
    check,
    // No render test elevates: OpenTUI's test renderer cannot suspend.
    authorize: async () => undefined,
    bundles: { store, applistPath: join(dir, 'applist.yaml'), env, home: dir, cwd: dir },
    selfUpdate: () => selfUpdate(false),
    env: options.pillsVariable === undefined ? {} : { MACUP_PILLS: options.pillsVariable },
  });
  streaming.setSink(session.sink);
  const quits: number[] = [];
  const copies: string[] = [];
  // How many times About's Star on GitHub button was pressed. It opens nothing here.
  let starPresses = 0;
  const star = async () => {
    starPresses += 1;
    return { opened: true } as const;
  };
  const copy = async (text: string) => {
    if (options.copyFails) return { via: 'none', reason: 'pbcopy was not found' } as const;
    copies.push(text);
    return { via: 'osc52' } as const;
  };
  // A theme save is in flight until the next `answer()`, as a check is. A
  // save that fails is the Dashboard's to report, so `answer()` does not throw.
  const save = themeSaver(store);
  const saveTheme = (theme: ThemeName) => {
    const saved = save(theme);
    inFlight.push(saved.catch(() => undefined));
    return saved;
  };
  // The renderer's timers run on this clock, so a test moves time on rather than waiting.
  const clock = new ManualClock();
  const setup = await testRender(
    <Dashboard
      tabs={buildTabs(registry, store)}
      plugins={registry}
      tracked={trackedPackages(registry, store)}
      check={check}
      doctor={doctor}
      fixIds={fixIds}
      copy={copy}
      star={star}
      {...(options.macupLatest === undefined ? {} : { selfUpdate: askSelfUpdate })}
      bundles={bundles}
      session={session}
      theme={options.theme ?? DEFAULT_THEME}
      colorsFor={(theme) => THEMES[options.plain ? 'mono' : theme].colors}
      plain={options.plain ?? false}
      saveTheme={saveTheme}
      themeFromFlag={options.themeFromFlag ?? false}
      roundPills={options.roundPills ?? true}
      onQuit={() => quits.push(1)}
      {...(options.firstRun || options.setup
        ? {
            wizard: {
              applistPath: homeRelative(applistPath, dir),
              existing: options.setup === true,
            },
          }
        : {})}
    />,
    {
      width,
      height,
      clock,
      // As `open.tsx` does: Ctrl-C reaches the Dashboard's Key map rather than closing the renderer.
      exitOnCtrlC: false,
      ...(options.kitty ? { kittyKeyboard: true, useKittyKeyboard: KITTY_KEYBOARD } : {}),
    },
  );
  // The terminal's answer to the renderer's query, which comes after the first frame.
  const report = async (overrides: TerminalCapabilitiesOverrides) => {
    await act(async () => {
      setup.renderer.emit('capabilities', setRendererCapabilities(setup.renderer, overrides));
    });
    await setup.renderOnce();
  };
  await setup.renderOnce();
  if (options.kitty) await report({ kitty_keyboard: true });
  return {
    ...setup,
    quits,
    /** Report the terminal's capabilities, as a terminal answers the renderer's query, then draw the frame. */
    report,
    /** What Copy to clipboard copied, each copy in turn. */
    copies,
    /** How many times About's Star on GitHub button was pressed. */
    starPresses: () => starPresses,
    session,
    /** The store the session writes, so a test can make its save fail. */
    store,
    /** Let every hung command answer from now on. */
    unhang() {
      runner.unhang();
    },
    /** The applist file as the store last saved it. */
    applist(): Promise<string> {
      return readFile(join(dir, 'applist.yaml'), 'utf8');
    },
    /** The style runs that draw the first `text` in the frame. */
    styleOf(text: string) {
      return styleOf(setup.captureSpans(), text);
    },
    /** Let every check started so far, and the verb running, answer, then draw the frame. */
    async answer() {
      await act(async () => {
        runner.open();
        await session.settled();
        await Promise.all(inFlight);
      });
      await setup.renderOnce();
    },
    /** Let every check but a hung backend's answer, then draw the frame, so a check still runs. */
    async answerAllButHung() {
      await act(async () => {
        runner.open();
        await Promise.all(inFlight.filter((outcome) => !hungFlight.has(outcome)));
      });
      await setup.renderOnce();
    },
    /** Keep the next round of checks waiting until the next `answer()`. */
    hold() {
      runner.hold();
    },
    /** Move the renderer's clock on by `ms`, as the spinner's timer counts it, then draw the frame. */
    async wait(ms: number) {
      await act(async () => clock.advance(ms));
      await setup.renderOnce();
    },
    /** Press keys, then draw the frame. */
    async press(keys: () => void) {
      await act(async () => keys());
      await setup.renderOnce();
    },
    /** Hold Alt down, or let it go, over the kitty protocol, then draw the frame. */
    async alt(down: boolean) {
      await act(async () => {
        setup.renderer.stdin.emit('data', Buffer.from(down ? ALT_DOWN : ALT_UP));
      });
      await setup.renderOnce();
    },
    /** Press a lone Escape, move the clock past the escape-sequence wait, then draw the frame. */
    async pressEscape() {
      await act(async () => {
        setup.mockInput.pressEscape();
        clock.advance(ESCAPE_FLUSH);
      });
      await setup.renderOnce();
    },
    async dispose() {
      // The renderer unmounts the tree as it closes, a React update like a key press.
      await act(() => setup.dispose());
      stop.abort();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

/** A dashboard {@link renderDashboard} drew, with its keys and its frames. */
export type View = Awaited<ReturnType<typeof renderDashboard>>;

/** The tabs in bar order: ALL, the backends in registry order, then BUNDLES. */
export const TAB = {
  brew: 1,
  npm: 2,
  pnpm: 3,
  pip: 4,
  go: 5,
  cargo: 6,
  appstore: 7,
  xcode: 8,
  system: 9,
  bundles: 10,
} as const;

// The bundles tab's fixture: stand-alone bundles that share packages (stack
// holds what cli and web hold, and both hold base's), a moved bundle with a
// surplus package (team), and a shadowed name (the editors file, under the
// inline editors).
const BUNDLE_APPLIST = `brew:
  formulas: [git]
bundles: [stack, editors, team]
bundle-definitions:
  editors:
    description: Editors for every machine
    brew:
      casks: [visual-studio-code]
`;

const BUNDLE_FILES = {
  base: 'description: Tools for every machine\nbrew:\n  formulas: [git, ripgrep]\n',
  cli: 'brew:\n  formulas: [git, ripgrep, jq]\n',
  web: 'brew:\n  formulas: [git, ripgrep]\nnpm: [typescript, prettier]\n',
  stack:
    "description: The whole stack\nbrew:\n  formulas: [git, ripgrep, jq]\nnpm: [typescript, prettier, eslint]\npins:\n  npm:\n    typescript: '5.3'\n",
  editors: 'brew:\n  casks: [firefox]\n',
  team: 'description: Team tools\nbrew:\n  formulas: [curl, wget]\n',
};

// team was last installed as curl and fd, and macup installed fd, so the moved
// definition drops fd as surplus.
const BUNDLE_STATE = `version: 1
provenance:
  - { target: brew, kind: formula, name: fd, at: '2026-12-01T10:00:00Z' }
bundles:
  team:
    source: { kind: file, origin: team }
    resolvedAt: '2026-12-01T10:00:00Z'
    packages:
      - { target: brew, kind: formula, name: curl }
      - { target: brew, kind: formula, name: fd }
`;

/** The options that render the bundles tab's fixture. */
export const BUNDLED: RenderOptions = {
  applist: BUNDLE_APPLIST,
  bundles: BUNDLE_FILES,
  state: BUNDLE_STATE,
};

/** The applist with nothing tracked under npm or pnpm. */
export const BREW_ONLY = 'brew:\n  formulas: [git]\n';

/** What softwareupdate says when nothing is pending. */
export const NO_SYSTEM_UPDATES: readonly FixtureEntry[] = [
  {
    cmd: 'softwareupdate',
    args: ['-l'],
    result: {
      stdout: 'Software Update Tool\n\nFinding available software\nNo new software available.\n',
      stderr: '',
      exitCode: 0,
    },
  },
];

/** What brew says as cli-essentials installs (#673): each formula installs, and the doctor is content. */
const STARTER_INSTALLS: readonly FixtureEntry[] = [
  ...['git', 'gh', 'jq', 'ripgrep', 'fd', 'bat', 'fzf', 'eza', 'zoxide', 'tmux'].map((name) => ({
    cmd: 'brew',
    args: ['install', name],
    result: { stdout: `==> Pouring ${name}\n`, stderr: '', exitCode: 0 },
  })),
  { cmd: 'brew', args: ['doctor'], result: { stdout: '', stderr: '', exitCode: 0 } },
];

/**
 * The first-run wizard's fixture (#673): no applist on disk, and brew, npm
 * and pnpm on PATH. pnpm has no recording, so its scan fails, and mas, pip3,
 * go and cargo are missing, so their plugins are unavailable.
 */
export const FIRST_RUN: RenderOptions = {
  firstRun: true,
  missing: ['mas', 'pip3', 'go', 'cargo'],
  fixtures: STARTER_INSTALLS,
};

/** `macup setup` (#674): the wizard over the applist on disk, on the first run's machine. */
export const SETUP: RenderOptions = { ...FIRST_RUN, firstRun: false, setup: true };

/** The first run's machine with no system update pending, so a skipped setup leaves the ALL tab empty (#740). */
export const SKIPPED: RenderOptions = {
  ...FIRST_RUN,
  fixtures: [...STARTER_INSTALLS, ...NO_SYSTEM_UPDATES],
};

/** Skip the setup from the wizard's first step, and let the empty Dashboard answer. */
export async function skipSetup(view: View): Promise<void> {
  await wizardSteps(view, 0);
  await pressKey(view, 'q');
  await pressKey(view, 'y');
  await view.answer();
}

/**
 * Let the wizard's first work answer, then press enter `times` times, each
 * step's work held until the press lands and then let answer.
 */
export async function wizardSteps(view: View, times: number): Promise<void> {
  await view.answer();
  for (let i = 0; i < times; i++) {
    view.hold();
    await view.press(() => view.mockInput.pressEnter());
    await view.answer();
  }
}

/** Move `tabs` tabs to the right. */
export const tabTo = (view: View, tabs: number) =>
  view.press(() => {
    for (let i = 0; i < tabs; i++) view.mockInput.pressTab();
  });

/** Open the tab `tabs` places right of ALL, once every check has answered. */
export async function openTab(view: View, tabs: number): Promise<void> {
  await view.answer();
  await tabTo(view, tabs);
}

/**
 * The open folder tab's label, such as `BREW ↓2`: the tab whose left edge
 * turns out into the panel's top edge (`╯`), where the other tabs stand on
 * it (`┴`). Only the left edge is read, as a window can cover the right. The
 * breadcrumb stops at the plugin count, so a test reads the open tab here.
 */
export function shownTab(view: View): string {
  const lines = view.captureCharFrame().split('\n');
  const labels = lines.findIndex((line) => line.includes('││'));
  const edge = lines[labels + 1] ?? '';
  const label = lines[labels] ?? '';
  for (let col = edge.indexOf('╯'); col >= 0; col = edge.indexOf('╯', col + 1)) {
    if (label[col] !== '│') continue;
    const end = label.indexOf('│', col + 1);
    return label.slice(col + 1, end < 0 ? undefined : end).trim();
  }
  return '';
}

/** Press a key, one frame. */
export const pressKey = (view: View, name: string) =>
  view.press(() => view.mockInput.pressKey(name));

/** Press Alt with a key, one frame: a table's shortcuts take Alt, since typing filters (#558). */
export const pressAlt = (view: View, name: string) =>
  view.press(() => view.mockInput.pressKey(name, { meta: true }));

/** Let the first checks answer, so the loading card closes, then open the Doctor window and let its checks answer. */
export async function openDoctor(view: View): Promise<void> {
  await view.answer();
  await pressAlt(view, 'D');
  await view.answer();
}

/** Type `text`, one key a frame, as a person types it. */
export async function typeText(view: View, text: string): Promise<void> {
  for (const char of text) await view.press(() => view.mockInput.pressKey(char));
}

/** Search npm for `query` from its tab, and let the search answer. */
export async function searchNpm(view: View, query: string): Promise<void> {
  await openTab(view, TAB.npm);
  await pressAlt(view, 's');
  await typeText(view, query);
  view.hold();
  await view.press(() => view.mockInput.pressEnter());
  await view.answer();
}

/** Run a mouse gesture, then draw the frame. */
export async function gesture(
  view: View,
  run: (mouse: View['mockMouse']) => Promise<void>,
): Promise<void> {
  await act(async () => run(view.mockMouse));
  await view.renderOnce();
}

/** The cell where `text` first starts in the frame. */
export function locate(view: View, text: string): { x: number; y: number } {
  const lines = view.captureCharFrame().split('\n');
  const y = lines.findIndex((line) => line.includes(text));
  if (y < 0) throw new Error(`${text} is not in the frame`);
  return { x: (lines[y] as string).indexOf(text), y };
}

/**
 * Click the Shortcuts button in the top bar, which turns Shortcuts on, so the
 * shortcuts bar keeps a row of its own under the Actions row, or off again
 * (layout H).
 */
export async function toggleShortcuts(view: View): Promise<void> {
  const button = locate(view, 'Shortcuts');
  await gesture(view, (m) => m.click(button.x, button.y));
}

/** The line the cursor is on. */
export const cursorLine = (view: View): string | undefined =>
  view
    .captureCharFrame()
    .split('\n')
    .find((line) => line.includes(GLYPHS.cursor));

/**
 * Move the BUNDLES cursor to the bundle named `name`, one row a frame, down
 * and then up, so a test names the bundle it wants and the catalog's order
 * can change under it. `source` picks one of two definitions that share a
 * name.
 * @throws Error when no row of the table holds the bundle.
 */
export async function toBundle(
  view: View,
  name: string,
  source?: BundleSourceLabel,
): Promise<void> {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const row = new RegExp(`${GLYPHS.cursor} +${escaped} +${source ? `${source} ` : '\\S'}`);
  for (const direction of ['down', 'up'] as const) {
    // A row the cursor has been on ends the direction: the cursor stopped at
    // the table's edge, or came round to where it started.
    const seen = new Set<string | undefined>();
    for (let line = cursorLine(view); !seen.has(line); line = cursorLine(view)) {
      if (line && row.test(line)) return;
      seen.add(line);
      await view.press(() => view.mockInput.pressArrow(direction));
    }
  }
  throw new Error(`no bundle ${name}${source ? ` (${source})` : ''} in the BUNDLES table`);
}
