// Guards #428: `macup completions <shell>` prints the same script that
// `macup install-completions <shell>` writes, and that script offers `all`.
//
// The gap opened in c9391a3 (#140), which appended the composite's
// declaration in `install-completions.ts` and left `completions.ts` alone, so
// every script `macup completions` printed left `all` out. The Homebrew
// formula generates its completions with `macup completions` (ADR 0071), so a
// brew install would have shipped without `all`. The completions module now
// appends the composite itself (ADR 0053, amendment of 2026-12-04).

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type InstallDeps, resolveInstallPath } from '../../src/commands/install-completions';
import type { Shell } from '../../src/commands/shell';
import { runMain } from '../fixtures/run-main';

/** How each shell's script offers `all` as the first word. */
const OFFERS_ALL: Record<Shell, RegExp> = {
  zsh: /^\s*plugins=\(.*'all:All backends'/m,
  bash: /COMPREPLY=\( \$\(compgen -W "(?:[^"]* )?all [^"]*--[^"]*" -- "\$cur"\) \)/,
  fish: /-n "__fish_use_subcommand" -a "all"/,
};

describe('regression: every completion script offers `all` (#428)', () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it.each(['zsh', 'bash', 'fish'] as const)(
    '%s: `completions` prints what `install-completions` writes, and it offers `all`',
    async (shell) => {
      dir = mkdtempSync(join(tmpdir(), 'macup-completions-'));
      const env = {
        NO_COLOR: '1',
        XDG_DATA_HOME: dir,
        XDG_CONFIG_HOME: dir,
        MACUP_CONFIG: join(dir, 'applist.yaml'),
      };
      const sandbox = { env, home: dir };

      const printed = await runMain(['completions', shell], sandbox);
      const installed = await runMain(['install-completions', shell], sandbox);

      expect(printed.code).toBe(0);
      expect(installed.code).toBe(0);
      const deps: InstallDeps = { home: dir, env };
      const written = readFileSync(resolveInstallPath(shell, deps), 'utf8');
      // `console.log` adds one trailing newline to the printed script.
      expect(printed.stdout).toBe(`${written}\n`);
      expect(written).toMatch(OFFERS_ALL[shell]);
    },
  );
});
