/**
 * The theme tokens: every colour and glyph macup draws with (ADR 0064, Look).
 *
 * Renderers name a role (`good`, `muted`, `section`) and a glyph
 * (`GLYPHS.success`), never a colour or a character of their own, so a theme
 * restyles every surface at once: the command line now, the dashboard later.
 * A colour or glyph outside this module is a defect.
 *
 * A theme sets colours only. The look itself, pills in capitals,
 * status icons, green values and muted hints, belongs to the renderers and is
 * the same in every theme. `NO_COLOR` and a piped stdout still turn colour off
 * altogether, so a theme never reaches a pipe.
 *
 * @module
 */

import pc from 'picocolors';
import { useColor, useRoundPills } from '../runtime';

/** The one glyph vocabulary. Every view uses these characters. */
export const GLYPHS = {
  success: '✔',
  warning: '!',
  error: '✖',
  info: 'ℹ',
  /** In-progress marker for the activity header (ADR 0043). Static: the
   *  streamed output lines below it are the motion, not an animated glyph. */
  activity: '◐',
  /** A check that ran out of time, in the dashboard: a clock face, apart from a failure's cross. */
  timeout: '◷',
  bullet: '•',
  arrow: '→',
  question: '?',
  /** The secondary-line marker under a message: a hint, a failure detail. */
  trace: '↳',
  /** The dashboard's cursor, at the start of the row it is on. */
  cursor: '❯',
  /** A row marked in the dashboard's multi-select, after the cursor cell. */
  mark: '●',
  /** A row marked in the Dashboard's table (#445), apart from the prompts' {@link GLYPHS.mark}. */
  marked: '◆',
  /** A row left unmarked in a multi-select prompt, where {@link GLYPHS.mark} marks a chosen one. */
  unmarked: '○',
  /** Before a version ceiling: `≤ 1.6` on a pinned package (ADR 0057). */
  ceiling: '≤',
  /** Where text was cut short or lines were left out. */
  ellipsis: '…',
  /** Before a count of removals, as in a moved bundle's `Moved +1 −2`. */
  minus: '−',
  /** Between the two ends of a range, as in the table's `12–30 of 214`. */
  range: '–',
  /** The arrow keys, as the key hints name them. */
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  /** A horizontal rule segment, as in the pager's status line. */
  rule: '─',
  /** A box's side and its rounded corners, as the system box draws them. */
  side: '│',
  cornerTopLeft: '╭',
  cornerTopRight: '╮',
  cornerBottomLeft: '╰',
  cornerBottomRight: '╯',
  /** The thumb on a card's scroll track, heavier than the side it runs along (#445). */
  thumb: '┃',
  /** Either end of a top bar that hides tabs, before the count it hides: `‹2` and `3›`. */
  overflowLeft: '‹',
  overflowRight: '›',
  /** The thin brackets either side of a key cap where the theme gives the
   *  cap no background, as `mono` does, so the cap never rests on colour. */
  capLeft: '⟨',
  capRight: '⟩',
  /** Powerline half-circles that close a round pill's ends. */
  pillLeft: '',
  pillRight: '',
} as const;

/** The dashboard spinner's frames, in turn, while a verb runs. */
export const SPINNER_FRAMES: readonly string[] = ['◐', '◓', '◑', '◒'];

/** What a colour means. A theme gives each role a colour; a renderer only names the role. */
export const ROLES = [
  'good',
  'accent',
  'bad',
  'info',
  'muted',
  'text',
  'section',
  'question',
  'warning',
  'selection',
  /** The key cap's background, one step off the terminal's own. */
  'cap',
  /** The fill of a pill that marks what is selected, such as the open tab. */
  'pillSelected',
  /** The text on a selected pill. */
  'pillSelectedText',
  /** The fill of a pill for what is present but not the point. */
  'pillMuted',
  /** The text on a muted pill. */
  'pillMutedText',
] as const;
/** @see {@link ROLES} */
export type Role = (typeof ROLES)[number];

/**
 * The roles that colour a background: the key cap's and the pills' fills.
 * Every other role colours the text. A pill's round caps take its fill as
 * their foreground ({@link asForeground}), so the caps and the body are one
 * colour. A theme gives a pill a fill and a text colour together, or neither,
 * and a pill with neither inverts the terminal's own colours.
 */
export const FILL_ROLES = ['cap', 'pillSelected', 'pillMuted'] as const satisfies readonly Role[];

/**
 * A theme: one SGR colour parameter per role, such as `38;2;166;226;46` or
 * `32`, a background parameter such as `48;2;62;61;50` or `100` for each of
 * the {@link FILL_ROLES}. An empty string leaves the terminal's own colour.
 */
export interface Theme {
  /** One line for the docs and the `--theme` error. */
  readonly description: string;
  readonly colors: Readonly<Record<Role, string>>;
}

const rgb = (hex: string): string =>
  `38;2;${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(';')}`;
const ansi256 = (n: number): string => `38;5;${n}`;
// The background twin of a 24-bit or 256-colour foreground: `38;…` becomes `48;…`.
const asBackground = (params: string): string => `4${params.slice(1)}`;
const background = (hex: string): string => asBackground(rgb(hex));

// The cursor and selection colour every theme shares, from claude-gauge.
const SELECTION = ansi256(204);

// The selected pill every theme shares: the selection colour as its fill,
// under near-black text that keeps 5.2:1 against it.
const PILL_SELECTED = asBackground(SELECTION);
const PILL_SELECTED_TEXT = rgb('#262626');

// The text on a muted pill, white over each scheme's grey.
const PILL_MUTED_TEXT = rgb('#ffffff');

// A theme from an editor scheme's colours, mapped to roles the way the
// prototype and claude-gauge map them.
// `line` is the scheme's current-line or selection background, the step
// above its editor background that the key caps rest on. `dim` is the grey a
// muted pill fills with: the scheme's comment colour, or a darker grey of its
// own where white text on the comment colour falls under 4.5:1.
function scheme(
  description: string,
  c: Record<
    'green' | 'cyan' | 'yellow' | 'orange' | 'red' | 'purple' | 'comment' | 'info' | 'line' | 'dim',
    string
  >,
): Theme {
  return {
    description,
    colors: {
      good: rgb(c.green),
      accent: rgb(c.yellow),
      bad: rgb(c.red),
      info: rgb(c.info),
      muted: rgb(c.comment),
      text: '',
      section: rgb(c.cyan),
      question: rgb(c.purple),
      warning: rgb(c.orange),
      selection: SELECTION,
      cap: background(c.line),
      pillSelected: PILL_SELECTED,
      pillSelectedText: PILL_SELECTED_TEXT,
      pillMuted: background(c.dim),
      pillMutedText: PILL_MUTED_TEXT,
    },
  };
}

/** The selectable themes, by name. `monokai` is the default. */
export const THEMES = {
  monokai: scheme("Monokai's colours", {
    green: '#a6e22e',
    cyan: '#66d9ef',
    yellow: '#e6db74',
    orange: '#fd971f',
    red: '#f92672',
    purple: '#ae81ff',
    comment: '#75715e',
    info: '#66d9ef',
    line: '#3e3d32',
    dim: '#75715e',
  }),
  nord: scheme("Nord's aurora and frost colours", {
    green: '#a3be8c',
    cyan: '#88c0d0',
    yellow: '#ebcb8b',
    orange: '#d08770',
    red: '#bf616a',
    purple: '#b48ead',
    comment: '#616e88',
    info: '#81a1c1',
    line: '#3b4252',
    dim: '#4c566a',
  }),
  dracula: scheme("Dracula's colours", {
    green: '#50fa7b',
    cyan: '#8be9fd',
    yellow: '#f1fa8c',
    orange: '#ffb86c',
    red: '#ff5555',
    purple: '#bd93f9',
    comment: '#6272a4',
    info: '#ff79c6',
    line: '#44475a',
    dim: '#6272a4',
  }),
  'one-dark': scheme("One Dark's colours", {
    green: '#98c379',
    cyan: '#56b6c2',
    yellow: '#e5c07b',
    orange: '#d19a66',
    red: '#e06c75',
    purple: '#c678dd',
    comment: '#7f848e',
    info: '#61afef',
    line: '#3e4451',
    dim: '#5c6370',
  }),
  'solarized-dark': scheme("Solarized's accent colours on a dark terminal", {
    green: '#859900',
    cyan: '#2aa198',
    yellow: '#b58900',
    orange: '#cb4b16',
    red: '#dc322f',
    purple: '#6c71c4',
    comment: '#586e75',
    info: '#268bd2',
    line: '#073642',
    dim: '#586e75',
  }),
  basic: {
    description: "the terminal's own sixteen colours, for a terminal without 24-bit colour",
    colors: {
      good: '32',
      accent: '33',
      bad: '31',
      info: '36',
      muted: '90',
      text: '',
      section: '36',
      question: '35',
      warning: '33',
      selection: '35',
      cap: '100',
      // The palette's bright magenta and its white: the darker fills fall
      // under 4.5:1 against black text in xterm's palette.
      pillSelected: '105',
      pillSelectedText: '30',
      pillMuted: '47',
      pillMutedText: '30',
    },
  },
  'high-contrast': {
    description: "the terminal's bright colours and white details, for dim screens and low vision",
    colors: {
      good: '92',
      accent: '93',
      bad: '91',
      info: '96',
      muted: '97',
      text: '',
      section: '96',
      question: '95',
      warning: '93',
      selection: '95',
      cap: '100',
      pillSelected: '105',
      pillSelectedText: '30',
      pillMuted: '107',
      pillMutedText: '30',
    },
  },
  mono: {
    description: "no colour: the terminal's own text colour throughout, pills and bold kept",
    colors: {
      good: '',
      accent: '',
      bad: '',
      info: '',
      muted: '',
      text: '',
      section: '',
      question: '',
      warning: '',
      selection: '',
      cap: '',
      pillSelected: '',
      pillSelectedText: '',
      pillMuted: '',
      pillMutedText: '',
    },
  },
} as const satisfies Record<string, Theme>;

/** A theme's name. */
export type ThemeName = keyof typeof THEMES;

/** Every theme name, in the order the help and the docs list them. */
export const THEME_NAMES = Object.keys(THEMES) as [ThemeName, ...ThemeName[]];

/** The theme a run uses when neither `--theme` nor the applist names one. */
export const DEFAULT_THEME: ThemeName = 'monokai';

/** Whether `name` is a theme, so a caller can narrow a string from argv or YAML. */
export function isThemeName(name: string): name is ThemeName {
  return Object.hasOwn(THEMES, name);
}

/** The error text for a theme name that is not in the set, listing the ones that are. */
export function unknownThemeMessage(name: string): string {
  return `unknown theme "${name}" (choose one of: ${THEME_NAMES.join(', ')})`;
}

/** How pill ends are drawn: `auto` asks the terminal (see `useRoundPills`). */
export const PILL_STYLES = ['auto', 'round', 'square'] as const;
/** @see {@link PILL_STYLES} */
export type PillStyle = (typeof PILL_STYLES)[number];

// The run's theme and pill style: module state like the colour decision,
// set once at startup from the flag and the applist, read on every paint.
let activeTheme: ThemeName = DEFAULT_THEME;
let pillStyle: PillStyle = 'auto';

/** Select the theme every later paint uses. */
export function setTheme(name: ThemeName): void {
  activeTheme = name;
}

/** The theme later paints use, for a surface that draws without `paint()`, such as the dashboard. */
export function currentTheme(): ThemeName {
  return activeTheme;
}

/** Select how later pills end: `auto`, `round` or `square`. */
export function setPillStyle(style: PillStyle): void {
  pillStyle = style;
}

/** Whether pills get rounded caps, from `MACUP_PILLS`, then the applist's `ui.pills`, then the terminal. */
export function roundPills(env: NodeJS.ProcessEnv = process.env): boolean {
  return useRoundPills(env, pillStyle);
}

/** One styling function: text in, text with its escape codes (or none) out. */
export type Style = (s: string) => string;

/** The role colours plus the attributes the look uses, each gated on the colour decision. */
export interface Painter extends Readonly<Record<Role, Style>> {
  readonly bold: Style;
  readonly italic: Style;
  readonly underline: Style;
  readonly strikethrough: Style;
  readonly inverse: Style;
}

// Force-enabled attributes. `paint()` gates on the resolved boolean instead of
// letting picocolors second-guess with its own TTY detection, which would
// drop escapes when a pure formatter is asked for colour under a pipe or in
// tests.
const forced = pc.createColors(true);
const identity: Style = (s) => s;

/** Whether an SGR colour parameter sets the background: `48;…`, `40` to `47` or `100` to `107`. */
export function isBackground(params: string): boolean {
  const first = Number(params.split(';')[0]);
  return first === 48 || (first >= 40 && first <= 47) || (first >= 100 && first <= 107);
}

/**
 * The foreground twin of a background parameter, the same colour on the
 * text: '48;2;r;g;b' becomes '38;2;r;g;b', and '100' becomes '90'. A pill's
 * round caps draw in it, so they meet the fill with no seam. A foreground, or
 * the terminal's own colour, comes back as it is.
 */
export function asForeground(params: string): string {
  if (!isBackground(params)) return params;
  const [first = '', ...rest] = params.split(';');
  return [String(Number(first) - 10), ...rest].join(';');
}

// A colour that survives nesting: a coloured span inside it closes with the
// default-colour code, so each of those reopens this colour, the way
// picocolors' own formatters do.
function colour(params: string): Style {
  if (params === '') return identity;
  const open = `\x1b[${params}m`;
  const close = isBackground(params) ? '\x1b[49m' : '\x1b[39m';
  return (s) => `${open}${s.split(close).join(`${close}${open}`)}${close}`;
}

/**
 * The style a pill's round caps draw in: the fill role's colour on the text,
 * so a cap meets the pill's body with no seam. The identity where colour is
 * off or the theme leaves the fill to the terminal.
 */
export function pillEnd(
  fill: (typeof FILL_ROLES)[number],
  enabled: boolean = useColor(),
  theme: ThemeName = activeTheme,
): Style {
  return enabled ? colour(asForeground(THEMES[theme].colors[fill])) : identity;
}

/** Whether the theme gives `fill` a colour, or leaves the pill to invert the terminal's own pair. */
export function hasFill(
  fill: (typeof FILL_ROLES)[number],
  theme: ThemeName = activeTheme,
): boolean {
  return THEMES[theme].colors[fill] !== '';
}

const painters = new Map<string, Painter>();

/**
 * The painter for a theme, gated on an already-resolved colour decision. Pure
 * formatters that receive the decision as data (`CliDeps.color`, resolved
 * once in bootstrap) pass it; ambient callers omit it and get the live
 * `useColor()` answer. With colour off every style is the identity.
 */
export function paint(enabled: boolean = useColor(), theme: ThemeName = activeTheme): Painter {
  const key = `${enabled}:${theme}`;
  const cached = painters.get(key);
  if (cached) return cached;
  const colors = THEMES[theme].colors as Record<Role, string>;
  const roles = Object.fromEntries(
    ROLES.map((role) => [role, enabled ? colour(colors[role]) : identity]),
  ) as Record<Role, Style>;
  const painter: Painter = {
    ...roles,
    bold: enabled ? forced.bold : identity,
    italic: enabled ? forced.italic : identity,
    underline: enabled ? forced.underline : identity,
    strikethrough: enabled ? forced.strikethrough : identity,
    inverse: enabled ? forced.inverse : identity,
  };
  painters.set(key, painter);
  return painter;
}
