// #436: under `--json`, stdout holds one JSON document and every line for a
// person goes to stderr (ADR 0056 rule 6, ADR 0067). One scene for every verb
// whose args in `surface.ts` declare `json`, each run through the whole entry
// point with a faked terminal on both streams, so bootstrap's real
// `suppressBar`, the stream sink and the TTY-gated spinners all take part.
// Per-verb tests build their deps with `fakeDeps`, whose `suppressBar`
// defaults to true, and so missed every leak a terminal causes (80814e9). This
// suite subsumes list-json-error.test.ts's terminal case, which ran on those deps.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUNDLE_VERBS, TOP_LEVEL_COMMANDS, pluginSurface } from '../../src/cli/surface';
import { COMPOSITE_MANIFEST } from '../../src/commands/composite';
import { RunStore, runsDir } from '../../src/config/runs';
import { FixtureExecRunner } from '../../src/exec/fixtures';
import { BUILTIN_PLUGINS } from '../../src/plugins/registry';
import type { ExecRunOptions, ExecRunner } from '../../src/plugins/types';
import { setWrapColumns } from '../../src/ui/log';
import { stripAnsi } from '../../src/ui/width';
import { type BundleCli, bundleCli } from '../fixtures/bundle-cli';
import { MachineRunner } from '../fixtures/machine-runner';
import { recording, runMain } from '../fixtures/run-main';

/**
 * Every `--json` verb, keyed as a scene names it: a noun (`outdated`), a noun
 * and its verb (`bundle install`), a plugin verb under `<plugin>`, since every
 * backend's verbs come from one factory, and the composite's under `all`.
 */
function jsonVerbs(): string[] {
  const keys = new Set<string>();
  for (const noun of TOP_LEVEL_COMMANDS) {
    if (noun.args && 'json' in noun.args) keys.add(noun.name);
  }
  for (const verb of BUNDLE_VERBS) if ('json' in verb.args) keys.add(`bundle ${verb.name}`);
  for (const plugin of BUILTIN_PLUGINS) {
    for (const verb of pluginSurface(plugin.manifest).verbs) {
      if ('json' in verb.args) keys.add(`<plugin> ${verb.name}`);
    }
  }
  for (const verb of pluginSurface(COMPOSITE_MANIFEST).verbs) {
    if ('json' in verb.args) keys.add(`all ${verb.name}`);
  }
  return [...keys].sort();
}

interface Scene {
  readonly args: readonly string[];
  /** Writes the sandbox and returns the machine the run talks to. */
  readonly setup: (cli: BundleCli) => Promise<ExecRunner>;
  /** A human line the run prints, which must land on stderr. */
  readonly human: (cli: BundleCli) => string;
}

const formula = (name: string) => ({ target: 'brew', kind: 'formula', name });

// The startup notice for a built-in whose binary is missing. The verbs whose
// text is all report print no line of their own under `--json`, so this is
// the human line their runs carry.
const NPM_MISSING = 'Plugin "npm" unavailable';

// jq is installed and behind, and wget is tracked and missing.
async function brewMachine(cli: BundleCli, applist: object = {}): Promise<ExecRunner> {
  await cli.put(cli.applistPath, { brew: { formulas: ['jq', 'wget'] }, ...applist });
  return new MachineRunner({ formulas: ['jq'], outdated: { jq: '1.7.0' } });
}

// dev, adopted and installed by macup with jq and fd. Its file now lists jq
// and wget.
async function adoptedDev(cli: BundleCli): Promise<ExecRunner> {
  await cli.put(cli.applistPath, { bundles: ['dev'] });
  await cli.put(cli.bundleFile('dev'), { brew: { formulas: ['jq', 'wget'] } });
  const packages = [formula('jq'), formula('fd')];
  await cli.state({
    provenance: packages.map((p) => ({ ...p, at: '2026-12-01T10:00:00Z' })),
    bundles: {
      dev: {
        source: { kind: 'file', origin: 'dev' },
        resolvedAt: '2026-12-01T10:00:00Z',
        packages,
        pins: [],
      },
    },
  });
  return new MachineRunner({ formulas: ['jq', 'fd'], outdated: { jq: '1.7.0' } });
}

const SCENES: Record<string, Scene> = {
  '<plugin> list': {
    args: ['brew', 'list', '--json'],
    setup: (cli) => brewMachine(cli, { brew: {} }),
    human: () => 'No tracked packages. Showing all installed.',
  },
  '<plugin> install': {
    args: ['brew', 'install', '--json', '--yes'],
    setup: (cli) => brewMachine(cli),
    human: () => 'INSTALLING HOMEBREW (2)',
  },
  '<plugin> update': {
    args: ['brew', 'update', '--json', '--yes'],
    setup: (cli) => brewMachine(cli),
    human: () => 'UPDATING HOMEBREW (1)',
  },
  '<plugin> info': {
    args: ['brew', 'info', 'git', '--json'],
    async setup() {
      const info = { stdout: '==> git: stable 2.43.0\n', stderr: '', exitCode: 0 };
      return new MachineRunner({
        fixtures: [{ cmd: 'brew', args: ['info', 'git'], result: info }],
      });
    },
    human: () => NPM_MISSING,
  },
  'all list': {
    args: ['all', 'list', '--json'],
    setup: (cli) => brewMachine(cli),
    human: () => NPM_MISSING,
  },
  'all install': {
    args: ['all', 'install', '--json', '--yes'],
    setup: (cli) => brewMachine(cli),
    human: () => 'INSTALLING ALL BACKENDS',
  },
  'all update': {
    args: ['all', 'update', '--json', '--yes'],
    setup: (cli) => brewMachine(cli),
    human: () => 'UPDATING ALL BACKENDS',
  },
  outdated: {
    args: ['outdated', '--json'],
    setup: (cli) => brewMachine(cli),
    human: () => 'OUTDATED',
  },
  diff: {
    args: ['diff', '--json'],
    setup: (cli) => brewMachine(cli),
    human: () => NPM_MISSING,
  },
  doctor: {
    args: ['doctor', '--json'],
    setup: (cli) => brewMachine(cli),
    human: () => NPM_MISSING,
  },
  undo: {
    args: ['undo', '--run', '--json', '--yes'],
    async setup(cli) {
      await new RunStore(runsDir(cli.env, cli.home)).write([
        { plugin: 'npm', kind: 'npm', name: 'typescript', version: '5.3.3' },
      ]);
      const rollback = {
        cmd: 'npm',
        args: ['install', '-g', 'typescript@5.3.3'],
        result: { stdout: '', stderr: '', exitCode: 0 },
      };
      return new FixtureExecRunner({ fixtures: [...recording('npm'), rollback], onPath: ['npm'] });
    },
    human: () => 'npm  typescript  back to 5.3.3',
  },
  'bundle list': {
    args: ['bundle', 'list', '--json'],
    setup: adoptedDev,
    human: () => NPM_MISSING,
  },
  'bundle install': {
    args: ['bundle', 'install', 'dev', '--json'],
    async setup(cli) {
      await cli.put(cli.bundleFile('dev'), { brew: { formulas: ['jq', 'wget'] } });
      return new MachineRunner({ formulas: ['jq'] });
    },
    human: () => 'brew  wget (formula)  planned',
  },
  'bundle uninstall': {
    args: ['bundle', 'uninstall', 'dev', '--json', '--yes'],
    setup: adoptedDev,
    // The pill header, which the bundle verbs once dropped under --json.
    human: () => ' DEV ',
  },
  'bundle update': {
    args: ['bundle', 'update', 'dev', '--json', '--yes'],
    setup: adoptedDev,
    human: (cli) => `file ${cli.bundleFile('dev')}`,
  },
  'bundle diff': {
    args: ['bundle', 'diff', 'dev', '--json'],
    setup: adoptedDev,
    human: () => NPM_MISSING,
  },
};

describe('under --json at a terminal, stdout holds one JSON document (#436)', () => {
  const cli = bundleCli();

  // A faked terminal has no width, but a real one running the suite might.
  beforeEach(() => setWrapColumns(0));
  afterEach(() => setWrapColumns(undefined));

  it('has a scene for every verb that declares --json', () => {
    expect(Object.keys(SCENES).sort()).toEqual(jsonVerbs());
  });

  for (const scene of Object.values(SCENES)) {
    it(`macup ${scene.args.join(' ')}`, async () => {
      const exec = await scene.setup(cli);
      const r = await runMain(scene.args, {
        env: cli.env,
        home: cli.home,
        cwd: cli.home,
        exec,
        tty: true,
      });
      // JSON.parse refuses an empty stdout, a line around the document and a
      // second document after it.
      expect(() => JSON.parse(r.stdout), r.stdout).not.toThrow();
      expect(stripAnsi(r.stderr)).toContain(scene.human(cli));
    });
  }

  // At a terminal bootstrap attaches the stream sink, which prints a backend's
  // live output and the warnings its queries raise. The fixture runners above
  // never stream, so this one does: each install line on stdout, and a
  // warning on stderr from every query.
  it('macup brew install --json --yes, with a backend that streams', async () => {
    const machine = await brewMachine(cli);
    const exec: ExecRunner = {
      onPath: (cmd) => machine.onPath(cmd),
      async run(cmd: string, args: readonly string[], opts: ExecRunOptions = {}) {
        if (opts.kind === 'user-action') opts.onStdout?.(`==> Pouring ${args.at(-1)}\n`);
        else opts.onStderr?.('Warning: the core tap is stale\n');
        return machine.run(cmd, args);
      },
    };
    const r = await runMain(['brew', 'install', '--json', '--yes'], {
      env: cli.env,
      home: cli.home,
      cwd: cli.home,
      exec,
      tty: true,
    });

    expect(() => JSON.parse(r.stdout), r.stdout).not.toThrow();
    expect(stripAnsi(r.stderr)).toContain('==> Pouring wget');
    expect(stripAnsi(r.stderr)).toContain('the core tap is stale');
  });
});
