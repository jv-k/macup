import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRoundPills } from '../../../src/runtime';
import { badge, dimmedHeader, header, outdatedHeader } from '../../../src/ui/log';
import { paint } from '../../../src/ui/theme';
import { stripAnsi, visualWidth } from '../../../src/ui/width';

const LEFT = '';
const RIGHT = '';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('useRoundPills', () => {
  it('is false for a terminal that is not known to draw powerline glyphs', () => {
    expect(useRoundPills({ TERM_PROGRAM: 'Apple_Terminal', TERM: 'xterm-256color' })).toBe(false);
    expect(useRoundPills({})).toBe(false);
  });

  it.each([
    ['iTerm2', { TERM_PROGRAM: 'iTerm.app' }],
    ['Ghostty', { TERM_PROGRAM: 'ghostty' }],
    ['WezTerm', { TERM_PROGRAM: 'WezTerm' }],
    ['the VS Code terminal', { TERM_PROGRAM: 'vscode' }],
    ['kitty', { TERM: 'xterm-kitty' }],
    ['iTerm2 behind tmux', { TERM_PROGRAM: 'tmux', LC_TERMINAL: 'iTerm2' }],
  ])('is true for %s', (_name, env) => {
    expect(useRoundPills(env)).toBe(true);
  });

  it.each([
    ['the applist rounds pills in a terminal that is not known', {}, 'round', true],
    [
      'the applist squares pills in a known terminal',
      { TERM_PROGRAM: 'iTerm.app' },
      'square',
      false,
    ],
    ['the applist leaves the terminal check to auto', { TERM_PROGRAM: 'ghostty' }, 'auto', true],
    [
      'MACUP_PILLS squares pills over the terminal',
      { TERM_PROGRAM: 'iTerm.app', MACUP_PILLS: 'square' },
      'auto',
      false,
    ],
    [
      'MACUP_PILLS rounds pills over the terminal',
      { TERM_PROGRAM: 'Apple_Terminal', MACUP_PILLS: 'round' },
      'auto',
      true,
    ],
    ['MACUP_PILLS outranks the applist', { MACUP_PILLS: 'square' }, 'round', false],
  ] as const)('overrides the terminal check: %s', (_name, env, configured, round) => {
    expect(useRoundPills(env, configured)).toBe(round);
  });
});

describe('pill ends', () => {
  it('closes a pill with powerline caps when pills are round', () => {
    vi.stubEnv('MACUP_PILLS', 'round');
    for (const out of [header('usage', undefined, true), badge('macup', true)]) {
      const plain = stripAnsi(out);
      expect(plain.startsWith(LEFT)).toBe(true);
      expect(plain.endsWith(RIGHT)).toBe(true);
    }
    // One cell of padding inside each cap (#401, was #362).
    expect(stripAnsi(outdatedHeader('Outdated', 3, true))).toBe(`${LEFT} OUTDATED (3) ${RIGHT}`);
  });

  it('fills a dimmed pill in its own role, its caps in the fill colour, never the dim attribute', () => {
    vi.stubEnv('MACUP_PILLS', 'round');
    const out = dimmedHeader('Examples', undefined, true);
    const p = paint(true);
    const open = (style: (s: string) => string) => style('x').split('x')[0] as string;
    const fill = open(p.pillMuted);
    // The caps draw the fill's colour on the text: the same parameters, 38 for 48.
    const cap = fill.replace('[48;', '[38;');
    expect(out).not.toContain('\x1b[2m');
    expect(out.startsWith(`${cap}${LEFT}`)).toBe(true);
    expect(out).toContain(`${fill}${open(p.pillMutedText)}`);
    expect(out.endsWith(`${cap}${RIGHT}\x1b[39m`)).toBe(true);
  });

  it('pads a pill with spaces when pills are square', () => {
    vi.stubEnv('MACUP_PILLS', 'square');
    // A space in place of each cap, and one cell of padding inside it.
    expect(stripAnsi(header('usage', undefined, true))).toBe('  USAGE  ');
    expect(stripAnsi(badge('macup', true))).toBe('  macup  ');
  });

  it('keeps the same width in both styles, so columns do not shift', () => {
    vi.stubEnv('MACUP_PILLS', 'round');
    const round = visualWidth(dimmedHeader('Examples', 2, true));
    vi.stubEnv('MACUP_PILLS', 'square');
    expect(visualWidth(dimmedHeader('Examples', 2, true))).toBe(round);
  });

  it('prints the bare label without colour, whatever the pill style', () => {
    vi.stubEnv('MACUP_PILLS', 'round');
    expect(header('usage', 2, false)).toBe('USAGE (2)');
    expect(badge('macup', false)).toBe('macup');
  });
});
