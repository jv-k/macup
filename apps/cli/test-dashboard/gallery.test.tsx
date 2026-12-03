// The gallery (#333): every view of the dashboard at 80x24, 120x40 and 200x60,
// under the default theme (monokai), basic and mono, committed so a change to
// any surface shows up as a diff a person can read. A theme sets colours only,
// so basic draws the same characters as monokai, and mono differs only where
// a key cap trades its background for brackets. The snapshot keeps the
// monokai frame whole and, for mono, only the rows that differ.
//
// A frame's run of identical rows, the empty part of a tall table, is kept
// as its first row and a count, so the tall frames stay short enough to read.

import { describe, expect, it } from 'bun:test';
import type { ThemeName } from '../src/ui/theme';
import { type RenderOptions, renderDashboard } from './harness';

type View = Awaited<ReturnType<typeof renderDashboard>>;

/** The tabs in bar order: ALL, the backends in registry order, then DOCTOR. */
const TAB = {
  brew: 1,
  npm: 2,
  pnpm: 3,
  pip: 4,
  go: 5,
  cargo: 6,
  appstore: 7,
  xcode: 8,
  system: 9,
} as const;

/** The applist with nothing tracked under npm or pnpm. */
const BREW_ONLY = 'brew:\n  formulas: [git]\n';

/** What softwareupdate says when nothing is pending. */
const NO_SYSTEM_UPDATES = [
  {
    cmd: 'softwareupdate',
    args: ['-l'],
    result: {
      stdout: 'Software Update Tool\n\nFinding available software\nNo new software available.\n',
      stderr: '',
      exitCode: 0,
    },
  },
];

const tabTo = (view: View, tabs: number) =>
  view.press(() => {
    for (let i = 0; i < tabs; i++) view.mockInput.pressTab();
  });

const typeText = async (view: View, text: string) => {
  for (const char of text) await view.press(() => view.mockInput.pressKey(char));
};

const key = (view: View, name: string) => view.press(() => view.mockInput.pressKey(name));

/** Open the tab `tabs` places right of ALL, once every check has answered. */
const openTab = async (view: View, tabs: number) => {
  await view.answer();
  await tabTo(view, tabs);
};

/** Search npm for `query` from its tab, and let the search answer. */
const searchNpm = async (view: View, query: string) => {
  await openTab(view, TAB.npm);
  await key(view, 's');
  await typeText(view, query);
  view.hold();
  await view.press(() => view.mockInput.pressEnter());
  await view.answer();
};

/** One view: how to reach it, and the applist and backends it starts from. */
interface Scene {
  readonly name: string;
  readonly options?: RenderOptions;
  readonly steps: (view: View) => Promise<void>;
}

const SCENES: readonly Scene[] = [
  { name: 'ALL, checking', options: { applist: '' }, steps: async () => {} },
  { name: 'ALL, tracked', steps: (view) => view.answer() },
  {
    name: 'ALL, all installed',
    steps: async (view) => {
      await view.answer();
      await key(view, 'a');
    },
  },
  ...Object.entries(TAB).map(([id, tabs]) => ({
    name: `${id.toUpperCase()}, tracked`,
    steps: (view: View) => openTab(view, tabs),
  })),
  {
    name: 'BREW, all installed',
    steps: async (view) => {
      await openTab(view, TAB.brew);
      await key(view, 'a');
    },
  },
  {
    name: 'DOCTOR',
    steps: async (view) => {
      await view.press(() => view.mockInput.pressTab({ shift: true }));
      await view.answer();
    },
  },
  {
    name: 'DOCTOR, failed',
    options: { doctorFails: true },
    steps: async (view) => {
      await view.press(() => view.mockInput.pressTab({ shift: true }));
      await view.answer();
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
    name: 'help',
    steps: async (view) => {
      await view.answer();
      await key(view, '?');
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
    name: 'drawer, a verb running',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      view.hold();
      await key(view, 'u');
    },
  },
  {
    name: 'drawer, a verb done',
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
const THEMES: readonly ThemeName[] = ['monokai', 'basic', 'mono'];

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
    const [monokai = '', basic = '', mono = ''] = frames;

    expect(basic).toBe(monokai);
    expect(`${collapse(monokai)}\n\nmono:\n${rowsThatDiffer(monokai, mono)}\n`).toMatchSnapshot();
  });
});
