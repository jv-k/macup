// End-to-end coverage for #14 / ADR 0047: bare `macup init` scaffolds an
// applist from what is installed, while `macup init <shell>` keeps emitting
// shell integration (#24). The two share a verb and nothing else, so the
// dispatch between them is worth pinning through the entry point.
//
// Drives the whole entry point in-process (#150) with a fixture runner that
// has one backend, `brew`, on PATH. The registry is filtered by what is on
// PATH, so that leaves exactly one backend to scan: the run is fast, hermetic,
// and, because the fixtures decide what is "installed", the generated applist
// can be asserted exactly rather than merely "bigger than before".
//
// MACUP_CONFIG points at a throwaway applist so the real config is never
// touched (T-1). Vitest's stdin is not a TTY, which is exactly the path that
// must refuse rather than prompt.

import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FixtureEntry } from '../../src/exec/fixtures';
import { type MainRun, runMain } from '../fixtures/run-main';

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

// Answers every brew invocation the scan makes. `leaves` is what init files
// for formulas (#128, ADR 0051), so `list` carries a dependency (pcre2, pulled
// in by ripgrep) that `leaves` leaves out: the assertions below prove the
// closure is filtered, not merely tolerated. Any other call is a fixture miss,
// so an added call fails loudly rather than reading as "nothing installed".
const BREW: readonly FixtureEntry[] = [
  {
    cmd: 'brew',
    args: ['list', '--versions'],
    result: ok('ripgrep 14.1.0\nfd 10.1.0\npcre2 10.44\n'),
  },
  { cmd: 'brew', args: ['leaves'], result: ok('ripgrep\nfd\n') },
  {
    cmd: 'brew',
    args: ['outdated', '--json=v2', '--formula'],
    result: ok('{"formulae":[],"casks":[]}'),
  },
  { cmd: 'brew', args: ['list', '--cask', '--versions'], result: ok('firefox 130.0\n') },
  { cmd: 'brew', args: ['list', '--cask'], result: ok('firefox\n') },
  {
    cmd: 'brew',
    args: ['outdated', '--json=v2', '--cask'],
    result: ok('{"formulae":[],"casks":[]}'),
  },
];

function sandbox(seed = 'version: 1\n'): { dir: string; env: NodeJS.ProcessEnv; applist: string } {
  const dir = mkdtempSync(join(tmpdir(), 'macup-init-'));
  const applist = join(dir, 'applist.yaml');
  writeFileSync(applist, seed, 'utf8');
  return { dir, applist, env: { MACUP_CONFIG: applist } };
}

const run = (env: NodeJS.ProcessEnv, args: string): Promise<MainRun> =>
  runMain(args.split(' '), { env, fixtures: BREW, onPath: ['brew'] });

/** Every file under `dir` with its bytes, to prove a run changed nothing there. */
function snapshot(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[path] = readFileSync(path, 'base64');
  }
  return files;
}

/** An applist that already tracks something, without paying for a scan. */
const POPULATED = 'version: 1\nnpm:\n  - typescript\n';

describe('`macup init <shell>` is unchanged (#24)', () => {
  it('still emits the zsh snippet', async () => {
    const { env } = sandbox();
    const { stdout, code } = await run(env, 'init zsh');
    expect(code).toBe(0);
    expect(stdout).toContain('macup shell integration (zsh)');
    expect(stdout).toContain('MACUP_CHECKED');
  });

  it('still rejects an unknown shell', async () => {
    const { env } = sandbox();
    const { stderr, code } = await run(env, 'init tcsh');
    expect(code).toBe(1);
    expect(stderr).toContain('unknown shell "tcsh"');
  });
});

describe('bare `macup init` scaffolds the applist (#14)', () => {
  it('writes exactly what the backend reported, under the right keys', async () => {
    const { env, applist } = sandbox();
    const { stdout, code } = await run(env, 'init');
    expect(code).toBe(0);
    expect(stdout).toMatch(/Found 3 installed packages/);
    // Exactly the stub's two keys and no others. This is what makes the
    // hermetic claim self-enforcing: if PATH ever leaks a real backend again,
    // an extra key shows up and this fails here rather than only on a CI runner
    // whose /usr/bin differs from a developer's.
    const keys = stdout
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^[a-z.]+: \d+$/.test(l))
      .map((l) => l.split(':')[0]);
    expect(keys.sort()).toEqual(['brew.casks', 'brew.formulas']);

    const text = readFileSync(applist, 'utf8');
    expect(text).toContain('formulas');
    expect(text).toContain('fd');
    expect(text).toContain('ripgrep');
    // A dependency the stub lists as installed but not as a leaf (#128).
    expect(text).not.toContain('pcre2');
    expect(text).toContain('casks');
    expect(text).toContain('firefox');
  });

  it('writes nothing under --dry-run', async () => {
    const { env, applist } = sandbox();
    const before = readFileSync(applist, 'utf8');
    const { stdout, code } = await run(env, 'init --dry-run');
    expect(code).toBe(0);
    expect(stdout).toContain('[dry-run]');
    expect(stdout).toContain(applist);
    expect(readFileSync(applist, 'utf8')).toBe(before);
  });

  it('writes nothing under --dry-run even when loading would migrate the applist', async () => {
    // Found in review: opening the store is itself a write when the applist
    // uses pre-1.x flat keys — ConfigStore.load() migrates in place and takes a
    // backup. Seeding `version: 1` hid it, so this seeds the legacy shape.
    // docs/CODING_STANDARDS.md: --dry-run must execute nothing, no exceptions.
    const { dir, env, applist } = sandbox('brew_formulas:\n  - jq # keep\n');
    const before = readFileSync(applist, 'utf8');
    const { code } = await run(env, 'init --dry-run');
    expect(code).toBe(0);
    expect(readFileSync(applist, 'utf8')).toBe(before);
    expect(existsSync(join(dir, 'backups'))).toBe(false);
  });

  it('is a prompt-free no-op in a script once everything found is tracked', async () => {
    // The refusal exists to guard a change. With nothing new to add there is no
    // change to guard, so failing would contradict "running it again adds only
    // what is new" (ADR 0047).
    const { env, applist } = sandbox();
    await run(env, 'init');
    const after = readFileSync(applist, 'utf8');
    const again = await run(env, 'init');
    expect(again.code).toBe(0);
    expect(again.stdout).toMatch(/nothing to add/i);
    expect(readFileSync(applist, 'utf8')).toBe(after);
  });

  it('sends the refusal to stderr, not stdout', async () => {
    // docs/CODING_STANDARDS.md: errors to stderr, normal output to stdout.
    const { env } = sandbox(POPULATED);
    const { stdout, stderr, code } = await run(env, 'init');
    expect(code).toBe(1);
    expect(stderr).toContain('--force');
    expect(stdout).not.toContain('--force');
  });

  it('refuses rather than prompting when the applist already tracks packages', async () => {
    // Non-TTY under exec: prompting would hang, and silently rewriting
    // someone's config in a script is worse. It has to fail and say how to go on.
    const { env, applist } = sandbox(POPULATED);
    const { stdout, stderr, code } = await run(env, 'init');
    expect(code).toBe(1);
    expect(stdout + stderr).toContain('--force');
    expect(readFileSync(applist, 'utf8')).toBe(POPULATED);
  });

  it('proceeds under --force, merging into what was already there', async () => {
    const { env, applist } = sandbox(POPULATED);
    const { code } = await run(env, 'init --force');
    expect(code).toBe(0);
    const text = readFileSync(applist, 'utf8');
    expect(text).toContain('typescript');
    expect(text).toContain('ripgrep');
  });

  it('leaves pins, skip lists, and comments alone', async () => {
    // The parts a user typed by hand are the ones a scan cannot regenerate, so
    // scaffolding merges rather than replacing (ADR 0047).
    const { env, applist } = sandbox(
      'version: 1\n# my notes\nnpm:\n  - typescript\npins:\n  npm:\n    typescript: 5.3.3\nskip:\n  brew:\n    - legacy-dep\n',
    );
    const { code } = await run(env, 'init --force');
    expect(code).toBe(0);
    const text = readFileSync(applist, 'utf8');
    expect(text).toContain('# my notes');
    expect(text).toContain('typescript: 5.3.3');
    expect(text).toContain('legacy-dep');
    expect(text).toContain('ripgrep');
  });

  it('is a no-op on a second --force run, so it does not churn the file', async () => {
    const { env, applist } = sandbox();
    await run(env, 'init');
    const after = readFileSync(applist, 'utf8');
    const again = await run(env, 'init --force');
    expect(again.code).toBe(0);
    expect(readFileSync(applist, 'utf8')).toBe(after);
    expect(again.stdout).toMatch(/nothing to add/i);
  });
});

// #127: merging can only grow the applist, so `--prune` is the opt-in way to
// bring it back in line with the machine. Only keys the scan covered are
// touched: the stub brew is the one backend on PATH, so a stale brew entry
// goes and an npm entry — a backend that was not there to ask — stays.
describe('`macup init --prune` untracks what the scan did not find (#127)', () => {
  // jq is tracked but the stub brew does not list it; typescript lives under a
  // key no available backend covered this run. The pin is on jq, the name that
  // gets pruned, so the assertion below can actually fail (found in review).
  const STALE =
    'version: 1\nbrew:\n  formulas:\n    - jq\n    - ripgrep\nnpm:\n  - typescript\npins:\n  brew:\n    jq: 1.7.1\n';

  it('drops the stale entry under a scanned key and leaves an unscanned key alone', async () => {
    const { env, applist } = sandbox(STALE);
    const { stdout, code } = await run(env, 'init --prune --force');
    expect(code).toBe(0);
    expect(stdout).toMatch(/Untracked 1 package/);
    const text = readFileSync(applist, 'utf8');
    expect(text).not.toMatch(/^\s+- jq$/m);
    expect(text).toContain('ripgrep');
    expect(text).toContain('typescript');
    // The pin is hand-written intent and untrack never touches pins, even
    // for the name it just pruned; dropping it is `unpin`'s decision.
    expect(text).toContain('jq: 1.7.1');
  });

  it('refuses under a pipe without --force, and untracks nothing', async () => {
    // Everything the stub reports is already tracked, so the merge has nothing
    // to guard and the refusal can only come from the prune.
    const seed =
      'version: 1\nbrew:\n  formulas:\n    - jq\n    - ripgrep\n    - fd\n  casks:\n    - firefox\n';
    const { env, applist } = sandbox(seed);
    const { stdout, stderr, code } = await run(env, 'init --prune');
    expect(code).toBe(1);
    expect(stdout).toContain('jq');
    expect(stderr).toContain('--force');
    expect(readFileSync(applist, 'utf8')).toBe(seed);
  });

  it('names the entries under --dry-run --prune and leaves the directory byte-identical (#171)', async () => {
    // jq is stale. pcre2 is a dependency the stub lists but does not report
    // as a leaf (#178), and jv-k/tap/fd is the tapped spelling of the fd it
    // lists (#170): neither is stale. The legacy layout is one the store's
    // load() would migrate and back up, so a dry run that opened the store
    // the writing way would change the directory.
    const seed =
      'brew_formulas:\n  - jq\n  - pcre2\n  - jv-k/tap/fd\n  - ripgrep\nbrew_casks:\n  - firefox\n';
    const { dir, env } = sandbox(seed);
    const before = snapshot(dir);
    const { stdout, code } = await run(env, 'init --dry-run --prune');
    expect(code).toBe(0);
    expect(stdout).toMatch(/\[dry-run\] would untrack 1 tracked package/);
    expect(snapshot(dir)).toEqual(before);

    // The live prune loads the same file the writing way and, under a pipe,
    // lists its entries before refusing. The merge has nothing to add, so it
    // does not refuse first. Its list is the dry run's.
    const live = await run(sandbox(seed).env, 'init --prune');
    const entries = (out: string) => out.split('\n').filter((l) => /^ {2}brew\.\w+: \D/.test(l));
    expect(entries(stdout)).toEqual(['  brew.formulas: jq']);
    expect(entries(live.stdout)).toEqual(entries(stdout));
  });

  it('is a no-op once the applist matches the machine', async () => {
    const { env, applist } = sandbox(STALE);
    await run(env, 'init --prune --force');
    const after = readFileSync(applist, 'utf8');
    const again = await run(env, 'init --prune --force');
    expect(again.code).toBe(0);
    expect(again.stdout).toMatch(/nothing to add or untrack/i);
    expect(readFileSync(applist, 'utf8')).toBe(after);
  });
});
