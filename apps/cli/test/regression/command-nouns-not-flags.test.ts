// Guards ADR 0029: the command nouns are subcommands, not flags.
//
// `macup restore` runs; `macup --restore` is an unknown option. The old
// spelling was inherited from the bash tool that only had flags, and it
// left the CLI with two right answers for every stand-alone command. Note
// what this file does NOT assert: that `--restore` still works. That is
// the point.

import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FLAG_COMMAND_ALIASES } from '../../src/cli/argv';
import { COMPLETABLE_COMMANDS as TOP_LEVEL_COMMANDS } from '../../src/cli/surface';
import { completionScript } from '../../src/completions';
import { docsMetadata } from '../../src/meta';
import { BUILTIN_PLUGINS } from '../../src/plugins/registry';
import { getVersion } from '../../src/version';
import { runMain } from '../fixtures/run-main';

// The nouns that used to be flags. `version` is deliberately absent — it
// keeps both spellings, because `--version` is the universal convention.
const NOUNS = [
  'config',
  'cleanup',
  'restore',
  'undo',
  'doctor',
  'logo',
  'plugins',
  'completions',
  'install-completions',
] as const;

// In-process through the entry point (#150), with only `brew` on PATH. None
// of these runs reaches a backend: the nouns are config, completion, and
// version commands.
async function run(
  args: string[],
  env: NodeJS.ProcessEnv = {},
): Promise<{ status: number; stderr: string; stdout: string }> {
  const { code, stdout, stderr } = await runMain(args, { env: { NO_COLOR: '1', ...env } });
  return { status: code, stdout, stderr };
}

describe('regression: the old flag spellings are gone', () => {
  it.each(NOUNS)('rejects `macup --%s` with a failing exit code', async (noun) => {
    const { status, stderr } = await run([`--${noun}`]);

    expect(status).toBe(1);
    expect(stderr).toContain(`unknown option --${noun}`);
  });

  it('names the command to use instead, rather than only rejecting', async () => {
    const { stderr } = await run(['--restore']);

    // Muscle memory and old aliases deserve the one-word answer. The error
    // is pinned whole, from its `error:` on (the plugin-unavailable warnings
    // come first): the rejection is an ErrUsage the error boundary prints
    // (#507), so a doubled `error:` prefix or a hint dropped on the way
    // through the boundary would still pass a `toContain`. The exit code is
    // the `it.each` above's.
    expect(stderr.slice(stderr.indexOf('error:'))).toBe(
      'error: unknown option --restore\n    ↳ `--restore` is now a command: try `macup restore`.\n',
    );
  });

  it('leaves a genuinely bogus flag without a bogus suggestion', async () => {
    const { status, stderr } = await run(['--bogus']);

    expect(status).toBe(1);
    expect(stderr).toContain('unknown option --bogus');
    expect(stderr).not.toContain('is now a command');
  });
});

// The commands whose positional carries a value: the shell. Converting them
// to subcommands once shipped a silent no-op: the adapter, since retired (#432),
// synthesised `true` for the trigger, so `runInstallCompletions`'s
// `if (typeof value !== 'string') return` bailed without a word and exited
// 0. Nothing caught it because nothing drove these end to end.
describe('regression: the shell-taking commands actually do their work', () => {
  it('emits a completion script for an explicit shell', async () => {
    const { status, stdout } = await run(['completions', 'zsh']);

    expect(status).toBe(0);
    expect(stdout).toContain('#compdef macup');
  });

  it('auto-detects the shell when none is given', async () => {
    // Pin $SHELL rather than inheriting it: the assertion is about which
    // script auto-detection picks, so the input has to be the test's, not
    // the machine's. (CI runs under bash; a bare `expect('#compdef')` here
    // only passed because the author's $SHELL is zsh.)
    const { status, stdout } = await run(['completions'], { SHELL: '/bin/zsh' });

    // An omitted shell means "auto-detect from $SHELL" — the thing a
    // synthesised `true` once destroyed.
    expect(status).toBe(0);
    expect(stdout).toContain('#compdef macup');
  });

  it('auto-detects bash just as readily', async () => {
    const { status, stdout } = await run(['completions'], { SHELL: '/bin/bash' });

    expect(status).toBe(0);
    expect(stdout).toContain('complete -F _macup macup');
  });

  it('writes a file for install-completions rather than silently doing nothing', async () => {
    const home = mkdtempSync(join(tmpdir(), 'macup-xdg-'));
    try {
      const { status, stdout } = await run(['install-completions', 'zsh'], { XDG_DATA_HOME: home });

      expect(status).toBe(0);
      expect(stdout).toContain('wrote');
      // The assertion that would have caught the no-op: a real file.
      expect(existsSync(join(home, 'zsh', 'site-functions', '_macup'))).toBe(true);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('regression: the real modifiers survive', () => {
  it.each(['--version', '-v'])('keeps `%s`, the universal convention', async (flag) => {
    expect((await run([flag])).status).toBe(0);
  });

  it('keeps `macup version` as the one bare word mapped onto a flag', async () => {
    expect(FLAG_COMMAND_ALIASES).toEqual(['version']);
    expect((await run(['version'])).status).toBe(0);
  });

  it.each(['install', 'update'])(
    'keeps `-v` after `brew %s` meaning the version (#146)',
    async (verb) => {
      // The verb used to declare a `verbose` arg aliased to `v` that this
      // intercept made unreachable. With the alias gone, the spelling keeps
      // the one meaning it ever had.
      const { status, stdout } = await run(['brew', verb, '-v'], {
        MACUP_CONFIG: join(mkdtempSync(join(tmpdir(), 'macup-v-')), 'applist.yaml'),
      });

      expect(status).toBe(0);
      expect(stdout).toContain(getVersion());
    },
  );
});

describe('regression: nothing still advertises a flag the CLI rejects', () => {
  it('keeps the nouns out of the documented global flags', () => {
    const flags = docsMetadata().globalFlags.map((f) => f.flag);

    for (const noun of NOUNS) {
      expect(flags).not.toContain(`--${noun}`);
    }
  });

  it('documents every noun as a command instead', () => {
    const documented = docsMetadata()
      .topLevelCommands.filter((c) => c.description)
      .map((c) => c.name);

    for (const noun of NOUNS) {
      expect(documented).toContain(noun);
    }
  });

  it.each(['zsh', 'bash'] as const)(
    'offers the nouns as words in %s completion, not as flags',
    (shell) => {
      const out = completionScript(shell, BUILTIN_PLUGINS);

      for (const noun of NOUNS) {
        expect(out).toContain(noun);
        expect(out).not.toContain(`--${noun}`);
      }
    },
  );

  it('completes every command the shells know about', () => {
    // TOP_LEVEL_COMMANDS is the one list feeding both shells and the docs.
    const zsh = completionScript('zsh', BUILTIN_PLUGINS);

    for (const c of TOP_LEVEL_COMMANDS) {
      expect(zsh).toContain(`'${c.name}:`);
    }
  });
});
