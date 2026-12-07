// Regression guard for #582: #551 gave the command line's reports the theme's
// 256-colour fallback, but the wordmark `--help` prints, and the Dashboard
// draws from the same gradient, still sent 24-bit colour to a terminal that
// sets no COLORTERM, such as Apple's Terminal, which draws 256 colours.
// Driven in-process through `main` (#150) at a faked terminal, so the depth
// is the one bootstrap decides for the run.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWordmark } from '../../src/ui/wordmark';
import { runMain } from '../fixtures/run-main';

// Isolation (T-1): never let a run read or migrate the real config.
const CONFIG = join(mkdtempSync(join(tmpdir(), 'macup-wordmark-')), 'applist.yaml');

afterEach(() => vi.unstubAllEnvs());

describe('regression: the --help wordmark takes the 256-colour fallback without COLORTERM (#582)', () => {
  // The 24-bit row catches a wordmark that falls back whatever the depth.
  it.each([
    ['', /^38;5;\d+$/],
    ['truecolor', /^38;2;\d+;\d+;\d+$/],
  ])('colours the wordmark at the run’s depth (COLORTERM=%j)', async (colorterm, shape) => {
    vi.stubEnv('NO_COLOR', '');
    const env = { MACUP_CONFIG: CONFIG, COLORTERM: colorterm };
    const { code, stdout } = await runMain(['--help'], { env, tty: true });
    expect(code).toBe(0);
    // The wordmark's top row, found by its text with the escapes stripped.
    const [top] = renderWordmark(false).split('\n');
    // biome-ignore lint/suspicious/noControlCharactersInRegex: reading ANSI on purpose
    const sgr = /\x1b\[([\d;]*)m/g;
    const row = stdout.split('\n').find((l) => l.replace(sgr, '') === top);
    expect(row).toBeDefined();
    const params = [...(row ?? '').matchAll(sgr)].map((m) => m[1]).filter((p) => p !== '0');
    expect(params.length).toBeGreaterThan(0);
    for (const p of params) expect(p).toMatch(shape);
  });
});
