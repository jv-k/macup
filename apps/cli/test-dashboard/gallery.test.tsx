// The gallery (#333): every view of the dashboard at 80x24, 120x40 and 200x60,
// under the default theme (Monokai Modern), basic and mono, committed so a
// change to any surface shows up as a diff a person can read. A theme sets
// colours only, so basic draws the same characters as Monokai Modern, and mono
// differs only where a key cap trades its background for brackets. The
// snapshot keeps the Monokai Modern frame whole and, for mono, only the rows
// that differ. The floating windows (#446) are scenes of their own: the
// loading card, Doctor, System, Help, About and Update. So is the Dashboard
// with Alt held, its keys shown on its tabs and buttons (#535), and the Info
// sidebar (#497), a floating window at 80x24.
//
// A frame's run of identical rows, the empty part of a tall table, is kept
// as its first row and a count, so the tall frames stay short enough to read.

import { describe, expect, it } from 'bun:test';
import { DEFAULT_THEME, type ThemeName } from '../src/ui/theme';
import {
  BREW_ONLY,
  BUNDLED,
  NO_SYSTEM_UPDATES,
  type RenderOptions,
  TAB,
  type View,
  openDoctor,
  openTab,
  renderDashboard,
  searchNpm,
  typeText,
} from './harness';

const key = (view: View, name: string) => view.press(() => view.mockInput.pressKey(name));

/** One view: how to reach it, and the applist and backends it starts from. */
interface Scene {
  readonly name: string;
  readonly options?: RenderOptions;
  readonly steps: (view: View) => Promise<void>;
}

const SCENES: readonly Scene[] = [
  { name: 'loading card, checking', options: { applist: '' }, steps: async () => {} },
  // The tracked rows under the card, and each plugin's result and time once
  // it answers, while npm still checks.
  {
    name: 'loading card, part answered',
    options: { hang: ['npm'] },
    steps: async (view) => {
      await view.wait(1300);
      await view.answerAllButHung();
    },
  },
  { name: 'ALL, tracked', steps: (view) => view.answer() },
  // Alt held over the kitty keyboard protocol: each tab and button shows its key (#535).
  {
    name: 'ALL, Alt held',
    options: { kitty: true },
    steps: async (view) => {
      await view.answer();
      await view.alt(true);
    },
  },
  {
    name: 'ALL, all installed',
    steps: async (view) => {
      await view.answer();
      await key(view, 'a');
    },
  },
  // A tab can start a read of its own as it opens (BUNDLES reads its
  // definitions), so each answers again before the frame: a frame taken while
  // the read runs pins a spinner glyph, which differs between themes by when
  // each capture lands (#418).
  ...Object.entries(TAB).map(([id, tabs]) => ({
    name: `${id.toUpperCase()}, tracked`,
    steps: async (view: View) => {
      await openTab(view, tabs);
      await view.answer();
    },
  })),
  {
    name: 'BREW, all installed',
    steps: async (view) => {
      await openTab(view, TAB.brew);
      await key(view, 'a');
    },
  },
  { name: 'doctor window', steps: openDoctor },
  { name: 'doctor window, failed', options: { doctorFails: true }, steps: openDoctor },
  {
    name: 'system window',
    steps: async (view) => {
      await view.answer();
      await key(view, 'S');
      await view.answer();
    },
  },
  {
    name: 'about window',
    steps: async (view) => {
      await view.answer();
      await key(view, 'A');
    },
  },
  // The Info sidebar for the row at the cursor (#497), which floats at 80x24.
  {
    name: 'info sidebar',
    steps: async (view) => {
      await view.answer();
      await key(view, 'I');
      await view.answer();
    },
  },
  {
    name: 'BUNDLES, read',
    options: BUNDLED,
    steps: async (view) => {
      await openTab(view, TAB.bundles);
      await view.answer();
    },
  },
  {
    name: 'BUNDLES, a bundle open',
    options: BUNDLED,
    steps: async (view) => {
      await openTab(view, TAB.bundles);
      await view.answer();
      await view.press(() => {
        for (let i = 0; i < 4; i++) view.mockInput.pressArrow('down');
      });
      await view.press(() => view.mockInput.pressEnter());
    },
  },
  {
    name: 'nothing tracked',
    options: { applist: BREW_ONLY },
    steps: (view) => openTab(view, TAB.npm),
  },
  {
    name: 'not available',
    options: { applist: BREW_ONLY, missing: ['npm'] },
    steps: (view) => openTab(view, TAB.npm),
  },
  {
    name: 'timed out',
    options: { applist: BREW_ONLY, hang: ['npm'], checkTimeoutMs: 20 },
    steps: (view) => openTab(view, TAB.npm),
  },
  {
    name: 'SYSTEM, nothing pending',
    options: { fixtures: NO_SYSTEM_UPDATES },
    steps: (view) => openTab(view, TAB.system),
  },
  {
    name: 'filter',
    steps: async (view) => {
      await view.answer();
      await key(view, '/');
      await typeText(view, 'rip');
    },
  },
  {
    name: 'filter, no match',
    steps: async (view) => {
      await view.answer();
      await key(view, '/');
      await typeText(view, 'zzz');
    },
  },
  {
    name: 'search, pick a backend',
    steps: async (view) => {
      await view.answer();
      await key(view, 's');
    },
  },
  {
    name: 'search, query',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      await key(view, 's');
      await typeText(view, 'prettier');
    },
  },
  { name: 'search, results', steps: (view) => searchNpm(view, 'prettier') },
  { name: 'search, no results', steps: (view) => searchNpm(view, 'nothing') },
  { name: 'search, failed', steps: (view) => searchNpm(view, 'zzz') },
  {
    name: 'search, no target',
    steps: async (view) => {
      await openTab(view, TAB.xcode);
      await key(view, 's');
    },
  },
  {
    name: 'help window',
    steps: async (view) => {
      await view.answer();
      await key(view, '?');
    },
  },
  {
    name: 'help window, paged to the end',
    steps: async (view) => {
      await view.answer();
      await key(view, '?');
      await key(view, 'G');
    },
  },
  {
    name: 'drawer, no output',
    steps: async (view) => {
      await view.answer();
      await key(view, 'o');
    },
  },
  {
    name: 'update window, running',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      view.hold();
      await key(view, 'u');
    },
  },
  {
    name: 'update window, finished',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      await key(view, 'u');
      await view.answer();
    },
  },
  {
    name: 'untrack, confirm',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      await key(view, 't');
    },
  },
];

const SIZES = [
  [80, 24],
  [120, 40],
  [200, 60],
] as const;

/** The themes the gallery draws in: the default, the terminal's own colours, and none. */
const THEMES: readonly ThemeName[] = [DEFAULT_THEME, 'basic', 'mono'];

/** `frame` with each run of identical rows kept as its first row and a count. */
function collapse(frame: string): string {
  const rows = frame.trimEnd().split('\n');
  const out: string[] = [];
  for (let i = 0; i < rows.length; ) {
    let j = i + 1;
    while (j < rows.length && rows[j] === rows[i]) j++;
    out.push(rows[i] as string);
    const more = j - i - 1;
    if (more > 0)
      out.push(`  ${more} more ${more === 1 ? 'row' : 'rows'} the same as the one above`);
    i = j;
  }
  return out.join('\n');
}

/** The rows of `mono` that differ from `color`, each after its row number. */
function rowsThatDiffer(color: string, mono: string): string {
  const base = color.split('\n');
  return mono
    .split('\n')
    .flatMap((row, i) => (row === base[i] ? [] : [`${String(i + 1).padStart(2)} ${row}`]))
    .join('\n');
}

describe('the gallery', () => {
  const cases = SCENES.flatMap((scene) =>
    SIZES.map(([width, height]) => ({ ...scene, size: `${width}x${height}`, width, height })),
  );

  it.each(cases)('draws $name at $size', async ({ options, steps, width, height }) => {
    const frames: string[] = [];
    for (const theme of THEMES) {
      const view = await renderDashboard(width, height, { ...options, theme });
      try {
        await steps(view);
        frames.push(view.captureCharFrame());
      } finally {
        await view.dispose();
      }
    }
    const [modern = '', basic = '', mono = ''] = frames;

    expect(basic).toBe(modern);
    expect(`${collapse(modern)}\n\nmono:\n${rowsThatDiffer(modern, mono)}\n`).toMatchSnapshot();
  });
});
