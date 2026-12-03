// #248: the look a run draws with is settled in bootstrap, before the first
// line prints: the applist's `ui` block picks the theme and the pill style,
// and `--theme` outranks the block. Driven through bootstrap against a real
// applist file, then read back through the painter the renderers use.

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type BootstrapInput, bootstrap } from '../../../src/cli/bootstrap';
import { ErrInvalidConfig, ErrUsage } from '../../../src/errors';
import { DEFAULT_THEME, paint, roundPills, setPillStyle, setTheme } from '../../../src/ui/theme';

let workDir: string;
let applist: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-boot-ui-'));
  applist = join(workDir, 'applist.yaml');
});

afterEach(async () => {
  setTheme(DEFAULT_THEME);
  setPillStyle('auto');
  await rm(workDir, { recursive: true, force: true });
});

const boot = (over: Partial<BootstrapInput> = {}) =>
  bootstrap({ debug: false, verbose: false, home: workDir, env: {}, applist, ...over });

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
    expect(() => boot({ theme: 'neon' })).toThrow(ErrUsage);
    expect(() => boot({ theme: 'neon' })).toThrow(
      /unknown theme "neon" \(choose one of: monokai, nord, .*mono\)/,
    );
  });

  it('reports an unknown theme in the applist as a config error, and starts in the default theme', async () => {
    await writeFile(applist, 'ui:\n  theme: neon\n');
    const deps = boot();
    expect(good()).toBe(paint(true, DEFAULT_THEME).good('x').split('x')[0]);
    await expect(deps.getStore()).rejects.toThrow(ErrInvalidConfig);
    await expect(deps.getStore()).rejects.toThrow(
      /ui\.theme: unknown theme "neon" \(choose one of/,
    );
  });
});
