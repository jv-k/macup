// #248: the theme tokens. A theme maps roles to colours and nothing else, so
// these hold the mapping (every role in every theme is one foreground or
// none, and the fill roles, the key cap's and the pills', one background or
// none, #327, #329), the pills' contrast, the attributes a theme must not
// touch, nesting, and NO_COLOR.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ColorSpec, sgrColor } from '../../../src/dashboard/colors';
import { header, success } from '../../../src/ui/log';
import {
  DEFAULT_THEME,
  FILL_ROLES,
  ROLES,
  type Role,
  THEMES,
  THEME_NAMES,
  paint,
  setPillStyle,
  setTheme,
} from '../../../src/ui/theme';

// xterm's default sixteen colours: the reference a theme that names the
// terminal's palette is measured against, since its real colours are the
// user's.
const XTERM_16 = [
  '000000',
  'cd0000',
  '00cd00',
  'cdcd00',
  '0000ee',
  'cd00cd',
  '00cdcd',
  'e5e5e5',
  '7f7f7f',
  'ff0000',
  '00ff00',
  'ffff00',
  '5c5cff',
  'ff00ff',
  '00ffff',
  'ffffff',
];

/** The red, green and blue of a colour spec, a palette index read through xterm's palette. */
function channels(spec: ColorSpec): readonly number[] {
  if ('rgb' in spec) return spec.rgb;
  const i = spec.index;
  if (i < 16)
    return [0, 2, 4].map((at) => Number.parseInt((XTERM_16[i] as string).slice(at, at + 2), 16));
  if (i >= 232) return [0, 0, 0].map(() => 8 + 10 * (i - 232));
  const level = (n: number) => (n === 0 ? 0 : 55 + 40 * n);
  const cube = i - 16;
  return [Math.floor(cube / 36), Math.floor(cube / 6) % 6, cube % 6].map(level);
}

/** WCAG 2 relative luminance. */
function luminance(spec: ColorSpec): number {
  const [r = 0, g = 0, b = 0] = channels(spec).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two colours, from 1 to 21. */
function contrast(a: ColorSpec, b: ColorSpec): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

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
        const form = (FILL_ROLES as readonly Role[]).includes(role) ? background : foreground;
        if (out !== 'x') expect(out, `${theme}.${role}`).toMatch(form);
      }
      // Every theme with colour gives the cap its background.
      if (theme !== 'mono') expect(p.cap('x'), theme).not.toBe('x');
    }
  });

  it.each(
    THEME_NAMES.flatMap((theme) =>
      (
        [
          ['pillSelected', 'pillSelectedText'],
          ['pillMuted', 'pillMutedText'],
        ] as const
      ).map(([fill, text]) => ({ theme, fill, text })),
    ),
  )("gives the $theme theme's $fill text a contrast of 4.5:1 or more", ({ theme, fill, text }) => {
    const colors = THEMES[theme].colors as Record<Role, string>;
    const [fillSpec, textSpec] = [sgrColor(colors[fill]), sgrColor(colors[text])];
    // A theme with no colour leaves both to the terminal, and the pill
    // inverts the terminal's own pair, which is as legible as its text.
    if (fillSpec === undefined || textSpec === undefined) {
      expect([colors[fill], colors[text]]).toEqual(['', '']);
      return;
    }
    expect(contrast(fillSpec, textSpec)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the pill inverted and bold in the no-colour theme, with no colour at all', () => {
    setPillStyle('square');
    const pill = header('usage', undefined, true);
    setTheme('mono');
    const mono = header('usage', undefined, true);
    expect(pill).toContain('\x1b[38;');
    expect(mono).toBe('\x1b[7m\x1b[1m  USAGE  \x1b[22m\x1b[27m');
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
