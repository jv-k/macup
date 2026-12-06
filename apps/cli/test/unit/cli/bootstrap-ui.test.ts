// #248: the look a run draws with is settled in bootstrap, before the first
// line prints: the applist's `ui` block picks the theme and the pill style,
// and `--theme` outranks the block. Driven through bootstrap against a real
// applist file, then read back through the painter the renderers use.

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type BootstrapInput, bootstrap } from '../../../src/cli/bootstrap';
import { ErrInvalidConfig, ErrUsage } from '../../../src/errors';
import { dimmedHeader, header } from '../../../src/ui/log';
import {
  DEFAULT_THEME,
  THEMES,
  fallback256,
  paint,
  roundPills,
  setPillStyle,
  setTheme,
  setTrueColor,
} from '../../../src/ui/theme';

let workDir: string;
let applist: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-boot-ui-'));
  applist = join(workDir, 'applist.yaml');
});

afterEach(async () => {
  setTheme(DEFAULT_THEME);
  setPillStyle('auto');
  setTrueColor(true);
  await rm(workDir, { recursive: true, force: true });
});

// A terminal that draws 24-bit colour, unless a test says otherwise.
const boot = (over: Partial<BootstrapInput> = {}) =>
  bootstrap({
    debug: false,
    verbose: false,
    home: workDir,
    env: { COLORTERM: 'truecolor' },
    applist,
    ...over,
  });

// The colour the good role paints in, as the SGR parameters a renderer emits.
const good = (): string => paint(true).good('x').split('x')[0] as string;
const NORD_GREEN = '\x1b[38;2;163;190;140m';
const DRACULA_GREEN = '\x1b[38;2;80;250;123m';

describe('the ui block and --theme (#248)', () => {
  it('takes the theme and the pill style from the applist ui block', async () => {
    await writeFile(applist, 'ui:\n  theme: nord\n  pills: square\n');
    boot();
    expect(good()).toBe(NORD_GREEN);
    expect(roundPills({ TERM_PROGRAM: 'iTerm.app' })).toBe(false);
  });

  it('lets --theme outrank the applist', async () => {
    await writeFile(applist, 'ui:\n  theme: nord\n');
    boot({ theme: 'dracula' });
    expect(good()).toBe(DRACULA_GREEN);
  });

  it('refuses an unknown --theme with the names it accepts', async () => {
    await writeFile(applist, 'npm: []\n');
    try {
      boot({ theme: 'neon' });
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ErrUsage);
      expect((err as ErrUsage).exitCode).toBe(1);
      expect((err as ErrUsage).message).toMatch(
        /unknown theme "neon" \(choose one of: monokai-modern, monokai, .*mono\)/,
      );
    }
  });

  it('warns about an unknown theme in the applist, keeps the valid pills beside it, and the store refuses the file', async () => {
    await writeFile(applist, 'ui:\n  theme: neon\n  pills: square\n');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const deps = boot();
    const warned = warn.mock.calls.map((c) => String(c[0]));
    warn.mockRestore();
    expect(warned).toEqual([
      expect.stringMatching(
        /applist setting ignored: ui\.theme: unknown theme "neon" \(choose one of/,
      ),
    ]);
    expect(good()).toBe(paint(true, DEFAULT_THEME).good('x').split('x')[0]);
    expect(roundPills({ TERM_PROGRAM: 'iTerm.app' })).toBe(false);
    const err = await deps.getStore().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErrInvalidConfig);
    expect((err as ErrInvalidConfig).exitCode).toBe(1);
    expect((err as ErrInvalidConfig).message).toMatch(/ui\.theme: unknown theme "neon"/);
  });

  // #551: Apple's Terminal sets no COLORTERM and draws 256 colours, so the
  // command line's reports take the theme's 256-colour fallback, as the
  // Dashboard does, the pills' fills and round ends among them.
  it('paints with the 256-colour fallback on a terminal that does not draw 24-bit colour', async () => {
    await writeFile(applist, 'npm: []\n');
    boot({ env: {} });
    setPillStyle('round');
    const fallback = fallback256(THEMES[DEFAULT_THEME].colors);
    expect(good()).toBe(`\x1b[${fallback.good}m`);
    const out = `${header('list', 2, true)}\n${dimmedHeader('doctor', undefined, true)}`;
    expect(out).toContain(`\x1b[${fallback.pillMuted}m`);
    expect(out).not.toMatch(/[34]8;2;/);
  });
});
