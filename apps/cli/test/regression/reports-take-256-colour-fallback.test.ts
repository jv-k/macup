// Regression guard for #551: #549 gave the Dashboard the theme's 256-colour
// fallback, but the command line's reports still sent 24-bit colour to a
// terminal that sets no COLORTERM, such as Apple's Terminal, which draws 256
// colours. Driven in-process through `main` (#150) at a faked terminal,
// against the committed brew recording, with round pills so the pills' ends
// are in the report too.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME, THEMES, fallback256 } from '../../src/ui/theme';
import { runMain } from '../fixtures/run-main';

// Isolation (T-1): never let a run read or migrate the real config.
const ENV = { MACUP_CONFIG: join(mkdtempSync(join(tmpdir(), 'macup-256-')), 'applist.yaml') };

afterEach(() => vi.unstubAllEnvs());

describe('regression: the reports take the 256-colour fallback without COLORTERM (#551)', () => {
  it('`macup brew list` paints in 256 colours on a terminal that sets no COLORTERM', async () => {
    vi.stubEnv('NO_COLOR', '');
    vi.stubEnv('MACUP_PILLS', 'round');
    const { code, stdout } = await runMain(['brew', 'list'], { env: ENV, tty: true });
    const fallback = fallback256(THEMES[DEFAULT_THEME].colors);
    expect(code).toBe(0);
    expect(stdout).toContain(`\x1b[${fallback.section}m`);
    expect(stdout).toContain(`\x1b[${fallback.good}m`);
    expect(stdout).not.toMatch(/[34]8;2;/);
  });
});
