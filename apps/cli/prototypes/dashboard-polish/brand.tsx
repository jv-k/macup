// PROTOTYPE, throw away. The macup wordmark in the style of VerBump's: figlet's
// "future" font, three rows of box-drawing cells, with a diagonal gradient
// through Monokai Pro's yellow, green, cyan and purple. VerBump draws its
// wordmark the same way in lib/usage.sh and lib/styles.sh.

import { renderAppleLogo } from '../../src/ui/logo';
import type { Theme } from './theme';

// The two update buttons' fills: one fixed pair at the same lightness, so
// they read as a pair in every theme. Update is a soft orchid between
// claude-gauge's violet and the wordmark's purple. Update all is a stronger
// fuchsia, claude-gauge's pink turned away from the red of "failed". Bold
// dark text gives at least 4.99:1 on both, and each fill stays at least
// 3.86:1 from every theme's background and panel.
export const BUTTON = { update: '#a97cc9', updateAll: '#dd56b8', text: '#1d1a21' };

export const ABOUT = {
  name: 'macup',
  version: '1.0.0',
  description:
    'Install bundles of apps and tools for your workflows, and keep every package and app on your Mac up to date from one place.',
  author: 'John Valai <git@jvk.to>',
  homepage: 'https://github.com/jv-k/macup',
  license: 'MIT',
};

// One string per row. Each letter is three cells wide, with no gap, as in VerBump.
const ROWS = ['┏┳┓┏━┓┏━╸╻ ╻┏━┓', '┃┃┃┣━┫┃  ┃ ┃┣━┛', '╹ ╹╹ ╹┗━╸┗━┛╹  '];
const STOPS = ['#ffd866', '#a9dc76', '#78dce8', '#ab9df2'];
const SHIFT = 2; // the diagonal: a cell's place is x + SHIFT * y

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const hex = (c: number[]) =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

// The colour at place k of a span, blended in even segments between the stops.
export function gradient(k: number, span: number): string {
  const seg = STOPS.length - 1;
  const at = (Math.max(0, Math.min(span, k)) * seg) / Math.max(1, span);
  const i = Math.min(seg - 1, Math.floor(at));
  const f = at - i;
  const a = rgb(STOPS[i]);
  const b = rgb(STOPS[i + 1]);
  return hex(a.map((v, n) => v + (b[n] - v) * f));
}

export const WORDMARK_WIDTH = ROWS[0].length;

export function Wordmark() {
  const span = WORDMARK_WIDTH - 1 + SHIFT * (ROWS.length - 1);
  return (
    <box flexDirection="column">
      {ROWS.map((row, y) => (
        <text key={y}>
          {[...row].map((c, x) => (
            <span key={x} fg={gradient(x + SHIFT * y, span)}>
              {c}
            </span>
          ))}
        </text>
      ))}
    </box>
  );
}

// The Apple logo for the loading card, from macup's own renderer
// (src/ui/logo.ts, the same art as `macup logo [scale]`), scaled down. The CLI
// colours each character with a random 256-colour foreground. Here a seeded
// random keeps the colours still between frames, and it picks from the
// 6x6x6 colour cube without its darkest cells, so every character shows on a
// dark background.

// The owner's pick is 0.6. A smaller terminal gets the largest that fits.
export const APPLE_SCALES = [0.6, 0.5, 0.41, 0.34];

// The art has a few full-width characters (＠, ＃, ＊, ～) that take two cells
// and push a row out of line in a fixed-width card. Fold them to ASCII.
function appleRows(scale: number): string[] {
  return renderAppleLogo({ color: false, scale })
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .split('\n');
}
export const APPLES = APPLE_SCALES.map((scale) => {
  const rows = appleRows(scale);
  return { scale, rows, width: Math.max(...rows.map((r) => r.length)), height: rows.length };
});

const CUBE = [0, 95, 135, 175, 215, 255];
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function brightColour(random: () => number): string {
  while (true) {
    const [r, g, b] = [0, 0, 0].map(() => Math.floor(random() * 6));
    if (r + g + b >= 6) return hex([CUBE[r], CUBE[g], CUBE[b]]);
  }
}

export function Apple({ rows }: { rows: string[] }) {
  const random = seeded(1864090);
  return (
    <box flexDirection="column" width={Math.max(...rows.map((r) => r.length))}>
      {rows.map((row, y) => (
        <text key={y}>
          {[...row].map((c, x) => (
            <span key={x} fg={c === ' ' ? undefined : brightColour(random)}>
              {c}
            </span>
          ))}
        </text>
      ))}
    </box>
  );
}

// Pills: square on the left edge and pointed on the right, with the
// Powerline arrow (U+E0B0, a Nerd Font glyph). A pill that stands alone can
// point on the left too (U+E0B2).
export const POINT = { right: '\ue0b0', left: '\ue0b2' };

export function Pill({
  label,
  fg,
  bg,
  both = false,
}: {
  label: string;
  fg: string;
  bg: string;
  both?: boolean;
}) {
  return (
    <text flexShrink={0}>
      {both ? <span fg={bg}>{POINT.left}</span> : null}
      <strong fg={fg} bg={bg}>{` ${label} `}</strong>
      <span fg={bg}>{POINT.right}</span>
    </text>
  );
}

// The label pills that name a bar, PLUGINS at the top and SHORTCUTS at the
// bottom: dark letters on the muted grey, quieter than the brand pill.
export function LabelPill({ t, label }: { t: Theme; label: string }) {
  return <Pill label={label} fg={t.bg ?? t.onAccent} bg={t.muted} />;
}

// The name in the top bar, in a pill: dark letters on the theme's good colour
// (green in Monokai Pro), the colour of the loader's version pill.
export function BrandName({ t }: { t: Theme }) {
  return <Pill label={ABOUT.name} fg={t.onAccent} bg={t.good} />;
}

// The About window's body: the wordmark, the name and version, the
// description, then the author, the homepage and the licence.
export function AboutBody({ t, width }: { t: Theme; width: number }) {
  const words = ABOUT.description.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if (line && line.length + 1 + w.length > width) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  const row = (label: string, value: string) => (
    <text key={label}>
      <span fg={t.accent}>{'• '}</span>
      <span fg={t.muted}>{label.padEnd(10)}</span>
      <span fg={t.text}>{value}</span>
    </text>
  );
  return (
    <box flexDirection="column">
      <Wordmark />
      <text> </text>
      <text>
        <strong fg={t.onAccent} bg={t.accent}>{` ${ABOUT.name} `}</strong>
        <strong fg={t.onAccent} bg={t.good}>{` v${ABOUT.version} `}</strong>
      </text>
      <text> </text>
      {lines.map((l, i) => (
        <text key={i} fg={t.muted}>
          {l}
        </text>
      ))}
      <text> </text>
      {row('Author', ABOUT.author)}
      {row('Homepage', ABOUT.homepage)}
      {row('License', ABOUT.license)}
    </box>
  );
}
