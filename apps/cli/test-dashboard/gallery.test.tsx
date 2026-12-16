// The gallery (#333): every view of the dashboard at 80x24, 120x40 and 200x60,
// under every theme (#447), committed so a change to any surface shows up as a
// diff a person can read. A theme sets colours only, so every theme but mono
// draws the same characters as Monokai Modern, the default, and mono differs
// only where a key cap trades its background for brackets. The
// snapshot keeps the Monokai Modern frame whole and, for mono, only the rows
// that differ. The floating windows (#446) are scenes of their own: the
// loading card, Doctor, System, Help, About and Update. So is the Dashboard
// with Alt held, its keys shown on its tabs and buttons (#535), and the Info
// sidebar (#497), a floating window at 80x24. So are the views the final
// review found missing (#447): marked rows, the Actions menu, the Update all
// and Uninstall dialogs, a bundle's install and back-out previews, a back-out
// refused, the run window with a back-out's output, a verb running with its
// window closed, the Actions row's hint while Shortcuts is off over the
// kitty protocol, and the question a quit asks while a verb runs
// (layout H). So is each step of the
// first-run wizard (#673), its skip question, and the ALL tab a skip leaves
// (#740). So are the top bar's
// Refresh menu and the rescan window it opens (#677). So are the rows `update`
// holds back, skipped and pinned (#734). Every scene's top bar
// shows where the Refresh button hides as the terminal narrows.
//
// The Info sidebar is also drawn under every theme (#497, owner, 2026-12-06):
// each theme's frame is checked against Monokai Modern's, character for
// character, and each part of the sidebar against the colour its role takes
// in that theme. The snapshot lists those colours, a row a theme.
//
// A frame's run of identical rows, the empty part of a tall table, is kept
// as its first row and a count, so the tall frames stay short enough to read.

import { describe, expect, it } from 'bun:test';
import { RGBA } from '@opentui/core';
import { sgrColor } from '../src/dashboard/colors';
import { INFO_DOCK_MIN_WIDTH } from '../src/dashboard/layout';
import {
  DEFAULT_THEME,
  GLYPHS,
  type Role,
  THEME_NAMES,
  type ThemeName,
  themeColors,
} from '../src/ui/theme';
import {
  APPLIST,
  BREW_ONLY,
  BUNDLED,
  FIRST_RUN,
  NO_SYSTEM_UPDATES,
  type RenderOptions,
  SKIPPED,
  TAB,
  type View,
  gesture,
  locate,
  openDoctor,
  openTab,
  pressAlt,
  pressKey,
  renderDashboard,
  searchNpm,
  skipSetup,
  toBundle,
  typeText,
  wizardSteps,
} from './harness';

/** Move the cursor down `times` rows, one frame. */
const down = (view: View, times: number) =>
  view.press(() => {
    for (let i = 0; i < times; i++) view.mockInput.pressArrow('down');
  });

/**
 * Mark git and typescript, the two outdated rows of the ALL tab at its top.
 * Each arrow takes its own frame: arrows pressed in one frame move one row.
 */
async function markGitAndTypescript(view: View): Promise<void> {
  await pressKey(view, ' ');
  await down(view, 1);
  await down(view, 1);
  await pressKey(view, ' ');
}

/** Open the BUNDLES tab, let its read answer, and move to the bundle named `name`. */
async function onBundle(view: View, name: string): Promise<void> {
  await openTab(view, TAB.bundles);
  await view.answer();
  await toBundle(view, name);
}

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
  // The two held-back row states (#734): git skipped, typescript pinned under its newest version.
  {
    name: 'ALL, held back',
    options: {
      applist: `${APPLIST}skip:\n  brew: [git]\npins:\n  npm:\n    typescript: 5.3.3\n`,
    },
    steps: (view) => view.answer(),
  },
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
    name: 'ALL, two marked',
    steps: async (view) => {
      await view.answer();
      await pressKey(view, ' ');
      await down(view, 3);
      await pressKey(view, ' ');
    },
  },
  {
    name: 'actions menu',
    steps: async (view) => {
      await view.answer();
      await view.press(() => view.mockInput.pressEnter());
    },
  },
  {
    name: 'update all, confirm',
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, 'U');
    },
  },
  // Update over two marked rows asks first, and its window lists them (#718 follow-up).
  {
    name: 'update two marked, confirm',
    steps: async (view) => {
      await view.answer();
      await markGitAndTypescript(view);
      await pressAlt(view, 'u');
    },
  },
  {
    name: 'update window, two queued',
    steps: async (view) => {
      await view.answer();
      await markGitAndTypescript(view);
      await pressAlt(view, 'u');
      view.hold();
      await pressKey(view, 'y');
    },
  },
  {
    name: 'uninstall, confirm',
    steps: async (view) => {
      await view.answer();
      await view.press(() => view.mockInput.pressEnter());
      await pressKey(view, 'd');
    },
  },
  {
    name: 'ALL, all installed',
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, 'a');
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
      await pressAlt(view, 'a');
    },
  },
  { name: 'doctor window', steps: openDoctor },
  { name: 'doctor window, failed', options: { doctorFails: true }, steps: openDoctor },
  {
    name: 'system window',
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, 'S');
      await view.answer();
    },
  },
  {
    name: 'about window',
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, 'A');
    },
  },
  // The Info sidebar for the row at the cursor (#497), which floats at 80x24.
  {
    name: 'info sidebar',
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, 'I');
      await view.answer();
    },
  },
  // The same while the command runs: the command after its `$`, the spinner
  // under it (ADR 0094).
  {
    name: 'info sidebar, running',
    steps: async (view) => {
      await view.answer();
      view.hold();
      await pressAlt(view, 'I');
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
      await onBundle(view, 'stack');
      await view.press(() => view.mockInput.pressEnter());
    },
  },
  {
    name: 'BUNDLES, install preview',
    options: BUNDLED,
    steps: async (view) => {
      await onBundle(view, 'stack');
      await pressAlt(view, 'i');
      await view.answer();
    },
  },
  {
    name: 'BUNDLES, back-out preview',
    options: BUNDLED,
    steps: async (view) => {
      await onBundle(view, 'team');
      await pressAlt(view, 'x');
      await view.answer();
    },
  },
  // base is not adopted, so there is nothing to back out, and the activity line says why.
  {
    name: 'BUNDLES, back-out refused',
    options: BUNDLED,
    steps: async (view) => {
      await onBundle(view, 'base');
      await pressAlt(view, 'x');
      await view.answer();
    },
  },
  // The back-out's report streams into the run window.
  {
    name: 'run window, backed out',
    options: BUNDLED,
    steps: async (view) => {
      await onBundle(view, 'team');
      await pressAlt(view, 'x');
      await view.answer();
      await pressKey(view, 'y');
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
      await typeText(view, 'rip');
    },
  },
  {
    name: 'filter, no match',
    steps: async (view) => {
      await view.answer();
      await typeText(view, 'zzz');
    },
  },
  {
    name: 'search, every plugin',
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, 's');
      await typeText(view, 'iterm');
      view.hold();
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();
    },
  },
  {
    name: 'search, query',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      await pressAlt(view, 's');
      await typeText(view, 'prettier');
    },
  },
  { name: 'search, results', steps: (view) => searchNpm(view, 'prettier') },
  {
    name: 'search, choose',
    steps: async (view) => {
      await searchNpm(view, 'prettier');
      await view.press(() => view.mockInput.pressEnter());
    },
  },
  { name: 'search, no results', steps: (view) => searchNpm(view, 'nothing') },
  { name: 'search, failed', steps: (view) => searchNpm(view, 'zzz') },
  {
    name: 'search, no target',
    steps: async (view) => {
      await openTab(view, TAB.xcode);
      await pressAlt(view, 's');
    },
  },
  {
    name: 'help window',
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, '?');
    },
  },
  {
    name: 'help window, paged to the end',
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, '?');
      await view.press(() => view.mockInput.pressKey('G'));
    },
  },
  // The window closed while the update runs, so the Update button spins.
  {
    name: 'update running, window closed',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      await view.answer();
      view.hold();
      await pressAlt(view, 'u');
      await view.pressEscape();
    },
  },
  // Shortcuts starts off only over the kitty protocol, where a held Alt shows the bar.
  {
    name: 'shortcuts off',
    options: { kitty: true },
    steps: (view) => view.answer(),
  },
  {
    name: 'quit while running, confirm',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      await view.answer();
      view.hold();
      await pressAlt(view, 'u');
      await view.pressEscape();
      const close = locate(view, GLYPHS.close);
      await gesture(view, (m) => m.click(close.x, close.y));
    },
  },
  {
    name: 'update window, running',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      view.hold();
      await pressAlt(view, 'u');
    },
  },
  {
    name: 'update window, finished',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      await pressAlt(view, 'u');
      await view.answer();
    },
  },
  {
    name: 'untrack, confirm',
    steps: async (view) => {
      await openTab(view, TAB.npm);
      await pressAlt(view, 't');
    },
  },
  // The first-run wizard's steps (#673): each after its work answered.
  ...(['welcome', 'plugins', 'scan', 'bundles'] as const).map((step, enters) => ({
    name: `wizard, ${step}`,
    options: FIRST_RUN,
    steps: (view: View) => wizardSteps(view, enters),
  })),
  {
    name: 'wizard, review',
    options: FIRST_RUN,
    steps: async (view) => {
      await wizardSteps(view, 3);
      await pressKey(view, ' ');
      await view.press(() => view.mockInput.pressEnter());
    },
  },
  {
    name: 'refresh menu',
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, 'R');
    },
  },
  {
    name: 'rescan window',
    options: { missing: ['pip3', 'go', 'cargo'] },
    steps: async (view) => {
      await view.answer();
      await pressAlt(view, 'R');
      view.hold();
      await pressKey(view, 'n');
      await view.answer();
    },
  },
  {
    name: 'wizard, skip question',
    options: FIRST_RUN,
    steps: async (view) => {
      await wizardSteps(view, 0);
      await pressKey(view, 'q');
    },
  },
  // The ALL tab a skipped setup leaves, which names the way back (#740).
  {
    name: 'wizard, skipped',
    options: SKIPPED,
    steps: skipSetup,
  },
];

const SIZES = [
  [80, 24],
  [120, 40],
  [200, 60],
] as const;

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

/**
 * How long one gallery case may take. Each case draws its scene once per
 * theme, so a large size on a CI runner can pass bun's 5-second default. A
 * case cut off there keeps drawing into the next ones and fails them too,
 * as `run window, backed out` did on CI.
 */
const CASE_TIMEOUT_MS = 30_000;

describe('the gallery', () => {
  const cases = SCENES.flatMap((scene) =>
    SIZES.map(([width, height]) => ({ ...scene, size: `${width}x${height}`, width, height })),
  );

  it.each(cases)(
    'draws $name at $size',
    async ({ options, steps, width, height }) => {
      const frames = new Map<ThemeName, string>();
      for (const theme of [DEFAULT_THEME, ...THEME_NAMES.filter((t) => t !== DEFAULT_THEME)]) {
        const view = await renderDashboard(width, height, { ...options, theme });
        try {
          await steps(view);
          frames.set(theme, view.captureCharFrame());
        } finally {
          await view.dispose();
        }
      }
      const modern = frames.get(DEFAULT_THEME) ?? '';
      const mono = frames.get('mono') ?? '';

      for (const [theme, frame] of frames)
        if (theme !== 'mono') expect([theme, frame]).toEqual([theme, modern]);
      expect(`${collapse(modern)}\n\nmono:\n${rowsThatDiffer(modern, mono)}\n`).toMatchSnapshot();
    },
    CASE_TIMEOUT_MS,
  );
});

/**
 * The parts of the Info sidebar for git (#497) at `width`, each with the theme
 * role it is drawn in: the title (muted on the docked card, accent on the
 * floating window, as every card and window titles itself), the faint `$` and
 * the command after it, a `==>` heading in the accent colour, and an output
 * line in the muted colour.
 */
const infoParts = (width: number): readonly { part: string; text: string; role: Role }[] => [
  // The floating window's title, or the docked card's folder tab: its label, then the name.
  ...(width < INFO_DOCK_MIN_WIDTH
    ? [{ part: 'title', text: 'Info git', role: 'accent' as const }]
    : [
        { part: 'tab', text: 'INFO', role: 'accent' as const },
        { part: 'name', text: 'git │', role: 'muted' as const },
      ]),
  { part: '$', text: '$', role: 'muted' },
  { part: 'command', text: 'brew info git', role: 'text' },
  { part: '==> heading', text: '==> git: stable', role: 'accent' },
  { part: 'output', text: 'Distributed revision', role: 'muted' },
];

/**
 * The ink a role draws in: the theme's colour, or the terminal's own (white in
 * the test renderer) where the theme leaves it unset. A theme that paints its
 * own background draws body text in its own ink (#446).
 */
function ink(theme: ThemeName, role: Role): string {
  const colors = themeColors(theme, true);
  const paints = colors.screen !== '' && colors.ink !== '';
  const colour = role === 'text' && paints ? colors.ink : colors[role];
  const spec = sgrColor(colour);
  if (spec === undefined) return '#ffffff';
  const rgba = 'rgb' in spec ? RGBA.fromInts(...spec.rgb) : RGBA.fromIndex(spec.index);
  const [r, g, b] = rgba.toInts();
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

describe('the Info sidebar under every theme', () => {
  const scene = SCENES.find((s) => s.name === 'info sidebar');
  if (scene === undefined) throw new Error('the gallery has no info sidebar scene');

  it.each(SIZES.map(([width, height]) => ({ size: `${width}x${height}`, width, height })))(
    'draws the same characters, each part in its role colour, at $size',
    async ({ width, height }) => {
      let modern = '';
      const rows: string[] = [];
      for (const theme of [DEFAULT_THEME, ...THEME_NAMES.filter((t) => t !== DEFAULT_THEME)]) {
        const view = await renderDashboard(width, height, { ...scene.options, theme });
        try {
          await scene.steps(view);
          const frame = view.captureCharFrame();
          if (theme === DEFAULT_THEME) modern = frame;
          // mono trades a key cap's fill for brackets, so only its differing rows are kept.
          const differs = rowsThatDiffer(modern, frame);
          if (theme !== 'mono') expect(differs).toBe('');
          const inks = infoParts(width).map(({ part, text, role }) => {
            // The name's run ends on the tab's edge, which draws in the edge's colour.
            const runs = view.styleOf(text).filter((run) => run.text.trim() !== '│');
            for (const run of runs) expect(run.fg).toBe(ink(theme, role));
            return `${part} ${runs[0]?.fg}`;
          });
          rows.push(`${theme}: ${inks.join(', ')}${differs === '' ? '' : `\n${differs}`}`);
        } finally {
          await view.dispose();
        }
      }
      expect(rows).toHaveLength(THEME_NAMES.length);
      expect(`${rows.join('\n')}\n`).toMatchSnapshot();
    },
  );
});
