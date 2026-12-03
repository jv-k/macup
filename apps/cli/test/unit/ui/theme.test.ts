// #248: the theme tokens. A theme maps roles to colours and nothing else, so
// these hold the mapping (every role in every theme is one foreground or
// none, and the key cap's role one background or none, #327), the attributes
// a theme must not touch, nesting, and NO_COLOR.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { header, success } from '../../../src/ui/log';
import {
  DEFAULT_THEME,
  ROLES,
  THEME_NAMES,
  paint,
  setPillStyle,
  setTheme,
} from '../../../src/ui/theme';

afterEach(() => {
  setTheme(DEFAULT_THEME);
  setPillStyle('auto');
  vi.unstubAllEnvs();
});

describe('the theme set', () => {
  it('paints every role in every theme as one colour, or leaves it plain', () => {
    const foreground =
      // biome-ignore lint/suspicious/noControlCharactersInRegex: reading ANSI on purpose
      /^\x1b\[(3[0-7]|9[0-7]|38;5;\d{1,3}|38;2;\d{1,3};\d{1,3};\d{1,3})mx\x1b\[39m$/;
    // The key cap's role is the one background.
    const background =
      // biome-ignore lint/suspicious/noControlCharactersInRegex: reading ANSI on purpose
      /^\x1b\[(4[0-7]|10[0-7]|48;5;\d{1,3}|48;2;\d{1,3};\d{1,3};\d{1,3})mx\x1b\[49m$/;
    for (const theme of THEME_NAMES) {
      const p = paint(true, theme);
      for (const role of ROLES) {
        const out = p[role]('x');
        const form = role === 'cap' ? background : foreground;
        if (out !== 'x') expect(out, `${theme}.${role}`).toMatch(form);
      }
      // Every theme with colour gives the cap its background.
      if (theme !== 'mono') expect(p.cap('x'), theme).not.toBe('x');
    }
  });

  it('keeps the pill inverted and bold in the no-colour theme, with no colour at all', () => {
    setPillStyle('square');
    const pill = header('usage', undefined, true);
    setTheme('mono');
    const mono = header('usage', undefined, true);
    expect(pill).toContain('\x1b[38;');
    expect(mono).toBe('\x1b[7m\x1b[1m USAGE \x1b[22m\x1b[27m');
  });

  it('reopens the outer colour after a nested role span closes', () => {
    const p = paint(true);
    const out = p.warning(`a ${p.muted('b')} c`);
    const [warn, muted] = [p.warning(''), p.muted('')].map((s) =>
      s.slice(0, s.indexOf('\x1b[39m')),
    );
    expect(out).toBe(`${warn}a ${muted}b\x1b[39m${warn} c\x1b[39m`);
  });

  it('prints no colour on a terminal when NO_COLOR is set, whatever the theme', () => {
    const isTTY = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    vi.stubEnv('NO_COLOR', '1');
    try {
      setTheme('high-contrast');
      expect(success('done')).toBe('  ✔ done');
    } finally {
      if (isTTY) Object.defineProperty(process.stdout, 'isTTY', isTTY);
      else Reflect.deleteProperty(process.stdout, 'isTTY');
    }
  });
});
