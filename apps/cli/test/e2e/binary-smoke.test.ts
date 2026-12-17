// Smoke test for the compiled binary (#33).
//
// Every other suite exercises the TypeScript sources through vitest. None of
// them proves that the bun-compiled artifact boots, parses argv, resolves
// backends on PATH, dispatches a command, and exits with the right code. A
// bundling or tree-shaking mistake passes all of them and fails only for a
// user, so this file drives `dist/macup-darwin-<arch>` as a child process
// against a PATH holding nothing but stub backends, and imports nothing from
// `src/`.
//
// Gating, so `pnpm test` never fails on a machine that has not built the
// binary:
//   - `MACUP_E2E_BINARY` unset: run when `dist/macup-darwin-<arch>` exists,
//     skip when it does not. Under root `pnpm test` that is always a skip: the
//     turbo `build` task runs first and owns `dist/`, so the binary is gone
//     by the time vitest starts. The binary is not a test prerequisite.
//   - `MACUP_E2E_BINARY=<path>` (relative to apps/cli): the binary is required,
//     and its absence fails the file rather than skipping it. The `test:e2e`
//     script sets this to the current arch's binary when unset, and CI's
//     compile smoke job sets it explicitly, so an e2e run can never pass as
//     a green one by skipping. Locally:
//       pnpm --filter macup build:binary && pnpm --filter macup test:e2e
//
// The same suite proves both ways the binary is installed (ADR 0065): the
// file the Homebrew tap and the release ship, and `macup` from an npm install,
// which is a node launcher that runs it. `scripts/npm-smoke.sh` installs the
// staged npm packages and points `MACUP_E2E_BINARY` at the installed launcher.
// A launcher needs `node` from PATH for its shebang, so for a script the
// sandbox PATH gains one directory that holds `node` and nothing else.

import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Recording, type StubPath, readRecording, writeStubPath } from './stub-path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RECORDINGS = join(ROOT, 'test', 'fixtures', 'recordings');

const REQUESTED = process.env.MACUP_E2E_BINARY;
const BINARY =
  REQUESTED === undefined
    ? join(ROOT, 'dist', `macup-darwin-${process.arch}`)
    : resolve(ROOT, REQUESTED);
const PRESENT = existsSync(BINARY);
if (REQUESTED !== undefined && !PRESENT) {
  throw new Error(
    `MACUP_E2E_BINARY names ${BINARY}, which does not exist. Build it with \`pnpm --filter macup build:binary\`.`,
  );
}

/** Whether the file starts with `#!`: the npm launcher, not the binary itself. */
function isScript(path: string): boolean {
  const fd = openSync(path, 'r');
  try {
    const head = Buffer.alloc(2);
    readSync(fd, head, 0, 2, 0);
    return head.toString('latin1') === '#!';
  } finally {
    closeSync(fd);
  }
}
const THROUGH_LAUNCHER = PRESENT && isScript(BINARY);

const VERSION = (
  JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }
).version;

// The recordings the plugin suites replay, merged into one PATH. Where two
// files record the same argv (mas.json and xcode.json both hold `mas list`)
// the earlier file wins.
const RECORDING_FILES = ['brew', 'npm', 'pnpm', 'mas', 'xcode', 'system'] as const;

// `doctor` probes `<requires[0]> --version` for each plugin's report line, so
// one probe per plugin's first required binary (xcode's is `mas`, already
// listed). The plugins never call it, so it is not in the recordings; without
// it every probe would be a logged miss and the doctor line would drop to the
// bare display name.
const VERSION_PROBES: readonly Recording[] = (
  [
    ['brew', 'Homebrew 4.2.7'],
    ['npm', '10.8.2'],
    ['pnpm', '9.12.0'],
    ['mas', '1.8.6'],
    ['softwareupdate', 'softwareupdate 1.0'],
  ] as const
).map(([cmd, line]) => ({
  cmd,
  args: ['--version'],
  result: { stdout: `${line}\n`, stderr: '', exitCode: 0 },
}));

// An update asks which apps are open before it runs (#254, ADR 0077): one
// `brew info` for the outdated casks' bundles, then one `lsappinfo list`. The
// plugins' recordings hold neither, so they are here. Nothing is open, so
// nothing is deferred and the dry run plans every package.
const OPEN_APP_PROBES: readonly Recording[] = [
  {
    cmd: 'brew',
    args: ['info', '--json=v2', '--cask', 'firefox'],
    result: {
      stdout: JSON.stringify({
        formulae: [],
        casks: [{ token: 'firefox', artifacts: [{ app: ['Firefox.app'] }] }],
      }),
      stderr: '',
      exitCode: 0,
    },
  },
  { cmd: 'lsappinfo', args: ['list'], result: { stdout: '', stderr: '', exitCode: 0 } },
];

interface Sandbox {
  readonly dir: string;
  readonly stubs: StubPath;
  readonly env: NodeJS.ProcessEnv;
}

function sandbox(): Sandbox {
  const dir = mkdtempSync(join(tmpdir(), 'macup-e2e-'));
  const stubs = writeStubPath(dir, [
    ...RECORDING_FILES.flatMap((name) => readRecording(join(RECORDINGS, `${name}.json`))),
    ...VERSION_PROBES,
    ...OPEN_APP_PROBES,
  ]);
  const home = join(dir, 'home');
  mkdirSync(home);
  const applist = join(home, 'applist.yaml');
  writeFileSync(applist, 'version: 1\n', 'utf8');
  const path = [stubs.bin];
  if (THROUGH_LAUNCHER) {
    const node = join(dir, 'node');
    mkdirSync(node);
    symlinkSync(process.execPath, join(node, 'node'));
    path.push(node);
  }
  return {
    dir,
    stubs,
    // Built from nothing rather than layered over process.env: the point is
    // that the only backends the binary can find are the stubs. The rest is
    // the determinism set TESTING_STRATEGY §4 and §7 prescribe.
    env: {
      PATH: path.join(':'),
      HOME: home,
      XDG_CONFIG_HOME: join(dir, 'xdg'),
      SHELL: '/bin/zsh',
      MACUP_CONFIG: applist,
      CI: 'true',
      NO_COLOR: '1',
      LC_ALL: 'C',
      TZ: 'UTC',
    },
  };
}

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function macup(box: Sandbox, args: readonly string[]): Run {
  const r = spawnSync(BINARY, [...args], {
    encoding: 'utf8',
    env: box.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 25_000,
  });
  if (r.error) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/**
 * A backend call that would change the machine, in any of the recorded verbs'
 * spellings: `brew upgrade`, `npm update -g`, `pnpm add -g`, `mas install`,
 * `softwareupdate --install`, `xcode-select --install`. The dashes are
 * optional, so the bare-verb forms match too.
 */
const MUTATING_CALL = / -{0,2}(install|upgrade|update|add)\b/;

interface OutdatedRow {
  pluginId: string;
  available: boolean;
  outdated: { ref: { name: string } }[];
}
interface OutdatedReport {
  plugins: OutdatedRow[];
  totalOutdated: number;
}

describe.skipIf(!PRESENT)('compiled binary smoke', () => {
  let box: Sandbox;
  beforeEach(() => {
    box = sandbox();
  });
  afterEach(() => {
    rmSync(box.dir, { recursive: true, force: true });
  });

  it('boots and prints its version without touching a backend', () => {
    const { status, stdout } = macup(box, ['--version']);

    expect(status).toBe(0);
    // The version, then the build tag: the commit the binary was built from.
    expect(stdout).toMatch(
      new RegExp(`macup v${VERSION.replaceAll('.', '\\.')} \\([0-9a-f]{7,}\\)`),
    );
    expect(box.stubs.calls()).toEqual([]);
  });

  it('dispatches `brew list` to the brew stub and renders what it returned', () => {
    const { status, stdout } = macup(box, ['brew', 'list']);

    expect(status).toBe(0);
    expect(stdout).toContain('HOMEBREW');
    for (const name of ['git', 'ripgrep', 'firefox', 'visual-studio-code']) {
      expect(stdout).toContain(name);
    }
    expect(box.stubs.calls()).toEqual(
      expect.arrayContaining(['brew list --versions', 'brew list --cask --versions']),
    );
    expect(box.stubs.misses()).toEqual([]);
  });

  it('emits a pristine JSON report for `outdated --json`, over exactly the backends on PATH', () => {
    const { status, stdout } = macup(box, ['outdated', '--json']);

    expect(status).toBe(0);
    // A stray log line on stdout would break this parse; that is the point.
    const report = JSON.parse(stdout) as OutdatedReport;

    // The registry drops any plugin whose binary is not on PATH. pip, go, and
    // cargo have no stub, so their absence here proves that filtering
    // survived the bundle.
    expect(report.plugins.map((p) => p.pluginId)).toEqual([
      'brew',
      'npm',
      'pnpm',
      'appstore',
      'xcode',
      'system',
    ]);
    const names = (id: string) =>
      report.plugins.find((p) => p.pluginId === id)?.outdated.map((s) => s.ref.name);
    expect(names('brew')).toEqual(['git', 'firefox']);
    expect(names('npm')).toEqual(['typescript', 'eslint']);
    expect(names('xcode')).toEqual(['Xcode']);
    expect(report.plugins.every((p) => p.available)).toBe(true);
    expect(report.totalOutdated).toBe(
      report.plugins.reduce((sum, p) => sum + p.outdated.length, 0),
    );
    expect(box.stubs.misses()).toEqual([]);
  });

  it('plans `all update --dry-run` across every backend and runs nothing that mutates', () => {
    const { status, stdout } = macup(box, ['all', 'update', '--dry-run']);

    expect(status).toBe(0);
    for (const line of [
      '[dry-run] brew upgrade git',
      '[dry-run] brew upgrade --cask firefox',
      '[dry-run] npm update -g typescript',
      '[dry-run] mas upgrade 497799835',
      '[dry-run] softwareupdate --install',
    ]) {
      expect(stdout).toContain(line);
    }
    // Everything the binary said it would run is a call the guard below
    // recognises as mutating, so the guard is proven non-vacuous by the same
    // output it protects. Then: none of those calls reached a stub.
    // Each line hangs under the step that would run it.
    const planned = stdout
      .split('\n')
      .map((line) => line.trimStart())
      .filter((line) => line.startsWith('[dry-run] '))
      .map((line) => line.slice('[dry-run] '.length));
    expect(planned.length).toBeGreaterThanOrEqual(5);
    for (const command of planned) expect(command).toMatch(MUTATING_CALL);
    const calls = box.stubs.calls();
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((c) => MUTATING_CALL.test(c))).toEqual([]);
    expect(box.stubs.misses()).toEqual([]);
  });

  it('runs `doctor` to a clean exit, naming the stub it resolved each backend to', () => {
    const { status, stdout } = macup(box, ['doctor']);

    expect(status).toBe(0);
    for (const section of ['ENVIRONMENT', 'APPLIST', 'PLUGINS']) {
      expect(stdout).toMatch(new RegExp(`^ ?${section} ?$`, 'm'));
    }
    // Piped, a detail stays on one line, so the stub's path reads whole.
    expect(stdout).toContain(`Homebrew 4.2.7 (${join(box.stubs.bin, 'brew')})`);
    // The summary leaves out a count of none, so a clean run names no errors.
    expect(stdout).toMatch(/^ {2}\d+ passed(, \d+ warnings?)?$/m);
    // Every built-in is probed, PATH-filtered or not: the three with no stub
    // show up as unavailable rather than vanishing.
    for (const missing of ['pip3', 'go', 'cargo']) {
      expect(stdout).toContain(`\`${missing}\` not on PATH`);
    }
    expect(box.stubs.misses()).toEqual([]);
  });

  it('resolves a starter bundle from inside the binary for `bundle install --dry-run` (ADR 0095)', () => {
    const { status, stdout } = macup(box, ['bundle', 'install', 'cli-essentials', '--dry-run']);

    expect(status).toBe(0);
    expect(stdout).toContain('CLI-ESSENTIALS');
    expect(stdout).toContain('built into macup');
    expect(stdout).toContain('zoxide (formula)');
    expect(box.stubs.calls().filter((c) => MUTATING_CALL.test(c))).toEqual([]);
  });

  it.each([
    ['--bogus', 'unknown option --bogus'],
    // The issue's spelling. A flag since ADR 0029 turned the nouns into
    // commands, and the rejection has to carry the redirect.
    ['--doctor', 'try `macup doctor`'],
  ])('rejects `%s` with exit 1 and the reason on stderr', (flag, reason) => {
    const { status, stderr } = macup(box, [flag]);

    expect(status).toBe(1);
    expect(stderr).toContain(reason);
  });
});
