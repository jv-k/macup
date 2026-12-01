// PROTOTYPE, throw away. The claude-gauge look (VerBump's pills, status
// icons, green values, dim hints, the 204 red-pink selection) with its
// --theme presets mapped to roles. A theme sets colours only.

const CUBE = [0, 95, 135, 175, 215, 255];
const hex = (n: number) => n.toString(16).padStart(2, '0');
const a256 = (i: number): string => {
  if (i >= 232) {
    const g = 8 + 10 * (i - 232);
    return `#${hex(g)}${hex(g)}${hex(g)}`;
  }
  const c = i - 16;
  return `#${hex(CUBE[Math.floor(c / 36)])}${hex(CUBE[Math.floor(c / 6) % 6])}${hex(CUBE[c % 6])}`;
};

export interface Theme {
  name: string;
  good: string; // current, values, done
  accent: string; // outdated, in progress
  bad: string; // failed
  info: string; // pins, notes
  muted: string; // details, separators, hints
  text: string; // plain text
  section: string; // section pill (cyan in VerBump)
  question: string; // question pill (magenta in VerBump)
  warn: string; // warning pill and "!" (yellow)
  select: string; // cursor and selection (256-colour 204)
}

const SELECT = a256(204);
const TEXT = '#d0d0d0';

const t = (
  name: string,
  c: Omit<Theme, 'name' | 'text' | 'select' | 'warn'> & { warn?: string },
): Theme => ({ name, text: TEXT, select: SELECT, warn: c.warn ?? c.accent, ...c });

export const THEMES: Theme[] = [
  t('default', {
    good: '#5fd75f',
    accent: '#ffd75f',
    bad: '#ff5f5f',
    info: '#5f87ff',
    muted: '#808080',
    section: '#00d7d7',
    question: '#d75fd7',
  }),
  t('pastel', {
    good: a256(151),
    accent: a256(229),
    bad: a256(210),
    info: a256(153),
    muted: a256(248),
    section: a256(152),
    question: a256(183),
  }),
  t('ocean', {
    good: a256(79),
    accent: a256(116),
    bad: a256(167),
    info: a256(75),
    muted: a256(66),
    section: a256(80),
    question: a256(176),
    warn: a256(179),
  }),
  t('forest', {
    good: a256(71),
    accent: a256(143),
    bad: a256(130),
    info: a256(109),
    muted: a256(101),
    section: a256(108),
    question: a256(139),
    warn: a256(179),
  }),
  t('sunset', {
    good: a256(186),
    accent: a256(222),
    bad: a256(198),
    info: a256(177),
    muted: a256(138),
    section: a256(215),
    question: a256(141),
  }),
  t('neon', {
    good: a256(49),
    accent: a256(226),
    bad: a256(199),
    info: a256(39),
    muted: a256(244),
    section: a256(51),
    question: a256(201),
  }),
  t('dracula', {
    good: '#50fa7b',
    accent: '#f1fa8c',
    bad: '#ff5555',
    info: '#ff79c6',
    muted: '#6272a4',
    section: '#8be9fd',
    question: '#bd93f9',
    warn: '#ffb86c',
  }),
  t('one-dark', {
    good: '#98c379',
    accent: '#e5c07b',
    bad: '#e06c75',
    info: '#61afef',
    muted: '#7f848e',
    section: '#56b6c2',
    question: '#c678dd',
    warn: '#d19a66',
  }),
  t('solarized-dark', {
    good: '#859900',
    accent: '#b58900',
    bad: '#dc322f',
    info: '#268bd2',
    muted: '#586e75',
    section: '#2aa198',
    question: '#6c71c4',
    warn: '#cb4b16',
  }),
  t('monokai', {
    good: '#a6e22e',
    accent: '#e6db74',
    bad: '#f92672',
    info: '#66d9ef',
    muted: '#75715e',
    section: '#66d9ef',
    question: '#ae81ff',
    warn: '#fd971f',
  }),
  t('nord', {
    good: '#a3be8c',
    accent: '#ebcb8b',
    bad: '#bf616a',
    info: '#81a1c1',
    muted: '#616e88',
    section: '#88c0d0',
    question: '#b48ead',
    warn: '#d08770',
  }),
  {
    name: 'mono',
    good: TEXT,
    accent: TEXT,
    bad: TEXT,
    info: TEXT,
    muted: '#808080',
    text: TEXT,
    section: TEXT,
    question: TEXT,
    warn: TEXT,
    select: '#ffffff',
  },
];

// The same look as raw ANSI, for what prints to scrollback after exit.
export const ANSI = {
  reset: '\x1b[0m',
  pill: (label: string) => `\x1b[36m\ue0b6\x1b[7;1;36m${label.toUpperCase()}\x1b[0m\x1b[36m\ue0b4\x1b[0m`,
  ok: (s: string) => `\x1b[0;32m✔\x1b[0m ${s}`,
  warn: (s: string) => `\x1b[1;33m!\x1b[0m ${s}`,
  error: (s: string) => `\x1b[0;31m✖\x1b[0m ${s}`,
  info: (s: string) => `\x1b[0;36mℹ\x1b[0m ${s}`,
  trace: (s: string) => `  \x1b[2m↳ ${s}\x1b[0m`,
  value: (s: string) => `\x1b[0;32m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
};
