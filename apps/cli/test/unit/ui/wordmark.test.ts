import { afterEach, describe, expect, it } from 'vitest';
import { setTrueColor } from '../../../src/ui/theme';
import { renderWordmark } from '../../../src/ui/wordmark';

afterEach(() => {
  setTrueColor(true);
});

describe('the wordmark', () => {
  // #582: `--help` and the Dashboard draw the wordmark from the one gradient,
  // so a terminal of 256 colours, Apple's Terminal among them, gets the
  // nearest of xterm's 256 at the depth bootstrap set for the run. Catches a
  // gradient that sends 24-bit colour whatever the run's depth.
  it.each([
    [true, /^38;2;\d+;\d+;\d+$/],
    [false, /^38;5;\d+$/],
  ])('colours every cell at the run’s colour depth (24-bit: %s)', (truecolor, shape) => {
    setTrueColor(truecolor);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: reading ANSI on purpose
    const params = [...renderWordmark(true).matchAll(/\x1b\[([\d;]+)m/g)]
      .map((m) => m[1])
      .filter((p) => p !== '0');
    expect(params.length).toBeGreaterThan(0);
    for (const p of params) expect(p).toMatch(shape);
  });
});
