// End-to-end coverage for ADR 0031: the applist verbs are `track`/`untrack`,
// with `add`/`remove` kept as deprecated aliases that dispatch to the same
// commands, warn on stderr, and stay out of help and completions.
//
// Drives the whole entry point in-process (#150) against a sandbox
// MACUP_CONFIG so the real applist is never touched. `track`/`untrack` are
// config-only and never shell out; the fixture runner puts `brew` on PATH so
// the brew plugin is registered to dispatch.

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import brewPlugin from '../../plugins/brew';
import { commandsFromManifest } from '../../src/commands/from-manifest';
import type { ConfigStore } from '../../src/config/store';
import { FixtureExecRunner } from '../../src/exec/fixtures';
import { runMain } from '../fixtures/run-main';

// Each case gets its own throwaway applist so tracking state can't leak
// between tests (T-1: never read or migrate the real config).
function sandbox(): { env: NodeJS.ProcessEnv; configPath: string } {
  const configPath = join(mkdtempSync(join(tmpdir(), 'macup-track-')), 'applist.yaml');
  return { env: { MACUP_CONFIG: configPath }, configPath };
}

const run = (env: NodeJS.ProcessEnv, args: string) => runMain(args.split(' '), { env });

describe('track / untrack verbs (ADR 0031)', () => {
  it('`brew track <pkg>` records the package in the applist', async () => {
    const { env, configPath } = sandbox();
    const { stdout } = await run(env, 'brew track ripgrep');
    expect(stdout).toContain('Tracked in brew.formulas: ripgrep');
    expect(readFileSync(configPath, 'utf8')).toContain('ripgrep');
  });

  it('`brew untrack <pkg>` removes the package from the applist', async () => {
    const { env, configPath } = sandbox();
    await run(env, 'brew track ripgrep');
    const { stdout } = await run(env, 'brew untrack ripgrep');
    expect(stdout).toContain('Untracked from brew.formulas: ripgrep');
    expect(readFileSync(configPath, 'utf8')).not.toContain('ripgrep');
  });

  it('deprecated `add` still tracks, but warns on stderr', async () => {
    const { env, configPath } = sandbox();
    const { stdout, stderr } = await run(env, 'brew add ripgrep');
    expect(stderr).toContain('add is deprecated; use track');
    expect(stdout).toContain('Tracked in brew.formulas: ripgrep');
    expect(readFileSync(configPath, 'utf8')).toContain('ripgrep');
  });

  it('deprecated `remove` still untracks, but warns on stderr', async () => {
    const { env, configPath } = sandbox();
    await run(env, 'brew track ripgrep');
    const { stderr } = await run(env, 'brew remove ripgrep');
    expect(stderr).toContain('remove is deprecated; use untrack');
    expect(readFileSync(configPath, 'utf8')).not.toContain('ripgrep');
  });

  it('resolves the alias even when a global flag precedes the plugin', async () => {
    // The alias rewrite runs after the verbosity flags are stripped, so a
    // leading `--verbose`/`--debug` does not push the plugin out of argv[2].
    const { env, configPath } = sandbox();
    const { stderr } = await run(env, '--verbose brew add ripgrep');
    expect(stderr).toContain('add is deprecated; use track');
    expect(readFileSync(configPath, 'utf8')).toContain('ripgrep');
  });

  it('does not warn about deprecation for a plugin that has no track verb', async () => {
    // `all` has no track/untrack, so `add` is not rewritten — no misleading
    // "use track" notice pointing at a verb `all` lacks. citty reports the
    // unknown command and the run resolves to 1.
    const { env } = sandbox();
    const res = await run(env, 'all add ripgrep');
    expect(res.code).toBe(1);
    expect(`${res.stdout}${res.stderr}`).not.toContain('deprecated');
  });
});

// The deprecated aliases are handled by an argv rewrite (cli/argv.ts), NOT
// registered as citty subcommands — that is what keeps them out of the
// per-plugin `macup <plugin> --help` (which citty renders from subCommands)
// and the generated completions. Asserting on the built subcommand set is
// both the faithful check and a stable one: spawning `--help` and scraping
// citty/consola output is silenced under vitest's test env.
describe('track / untrack subcommand registration (ADR 0031)', () => {
  const built = commandsFromManifest(brewPlugin, {
    exec: new FixtureExecRunner({ fixtures: [], onPath: ['brew'] }),
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    getStore: async () => ({ list: () => [] }) as unknown as ConfigStore,
    suppressBar: true,
    signal: new AbortController().signal,
  });
  const verbs = Object.keys((built.subCommands ?? {}) as Record<string, unknown>);

  it('registers `track` and `untrack` as real subcommands', () => {
    expect(verbs).toContain('track');
    expect(verbs).toContain('untrack');
  });

  it('does not register `add`/`remove` — so citty help and completions never list them', () => {
    expect(verbs).not.toContain('add');
    expect(verbs).not.toContain('remove');
  });
});
