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
  TEXT_ROLES,
  THEMES,
  THEME_NAMES,
  fallback256,
  paint,
  rgbAtRunDepth,
  setPillStyle,
  setTheme,
  setTrueColor,
  stepTheme,
  themeColors,
} from '../../../src/ui/theme';
import { fakeTerminal } from '../../fixtures/terminal';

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
  setTrueColor(true);
  vi.unstubAllEnvs();
});

describe('the theme set', () => {
  // Catches a step that stops at either end of the set rather than going
  // round, which c and C rely on (#535).
  it.each([
    ['c steps on', DEFAULT_THEME, 1, THEME_NAMES[1]],
    ['C wraps from the first theme to the last', THEME_NAMES[0], -1, THEME_NAMES.at(-1)],
    ['c wraps from the last theme to the first', THEME_NAMES.at(-1), 1, THEME_NAMES[0]],
  ] as const)('%s', (_case, from, step, to) => {
    expect(stepTheme(from ?? DEFAULT_THEME, step)).toBe(to);
  });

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

  // #446: a scheme that paints its own background picks every text colour
  // for it, so a role that falls under 4.5:1 on the background or on a
  // floating window's fill is unreadable whatever the terminal is.
  it.each(
    THEME_NAMES.filter((theme) => THEMES[theme].colors.screen !== '').flatMap((theme) =>
      (['screen', 'panel'] as const).flatMap((fill) =>
        TEXT_ROLES.map((role) => ({ theme, fill, role })),
      ),
    ),
  )("keeps the $theme theme's $role at 4.5:1 or more on its $fill", ({ theme, fill, role }) => {
    const colors = THEMES[theme].colors as Record<Role, string>;
    const [fillSpec, textSpec] = [sgrColor(colors[fill]), sgrColor(colors[role])];
    expect(fillSpec, `${theme}.${fill}`).toBeDefined();
    expect(textSpec, `${theme}.${role}`).toBeDefined();
    if (fillSpec && textSpec) expect(contrast(fillSpec, textSpec)).toBeGreaterThanOrEqual(4.5);
  });

  // #446: a terminal of 256 colours, Apple's Terminal among them, draws a
  // 24-bit parameter wrong or not at all.
  it('gives every 24-bit colour a 256-colour fallback near it, and keeps the palette ones', () => {
    for (const theme of THEME_NAMES) {
      const colors = THEMES[theme].colors as Record<Role, string>;
      const fallback = fallback256(colors);
      for (const role of ROLES) {
        const params = colors[role];
        if (!/^[34]8;2;/.test(params)) {
          expect(fallback[role], `${theme}.${role}`).toBe(params);
          continue;
        }
        expect(fallback[role].slice(0, 5), `${theme}.${role}`).toBe(`${params.slice(0, 2)};5;`);
        const [was, now] = [sgrColor(params), sgrColor(fallback[role])];
        // Near enough to read as the same colour: within a step of the cube.
        if (was && now) expect(contrast(was, now), `${theme}.${role}`).toBeLessThan(1.6);
      }
    }
  });

  // #581: bootstrap decides the run's colour depth once, and themeColors
  // with no depth, as the Dashboard calls it, reads that back. Catches a
  // default that decides the depth afresh from COLORTERM.
  it.each([
    [true, THEMES[DEFAULT_THEME].colors],
    [false, fallback256(THEMES[DEFAULT_THEME].colors)],
  ])('reads back the colour depth the run set (24-bit: %s)', (truecolor, colors) => {
    vi.stubEnv('COLORTERM', truecolor ? '' : 'truecolor');
    setTrueColor(truecolor);
    expect(themeColors(DEFAULT_THEME)).toEqual(colors);
  });

  // #661: the one way a colour that is no theme role, the wordmark's
  // gradient or the Apple's cube, reaches the terminal. A fractional channel
  // rounds before either depth.
  it.each([
    [true, '38;2;255;217;102'],
    [false, '38;5;221'],
  ])('sends r, g and b at the colour depth the run set (24-bit: %s)', (truecolor, params) => {
    setTrueColor(truecolor);
    expect(rgbAtRunDepth(255, 216.6, 102)).toBe(params);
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
    const restoreTerminal = fakeTerminal({ stdout: true });
    vi.stubEnv('NO_COLOR', '1');
    try {
      setTheme('high-contrast');
      expect(success('done')).toBe('  ✔ done');
    } finally {
      restoreTerminal();
    }
  });
});
