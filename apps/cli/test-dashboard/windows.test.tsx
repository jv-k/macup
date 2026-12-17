// The floating windows (#446): Doctor, System, Help and About open on their
// key and on their top bar button, and close on esc, on q, on a click
// outside them and on a click on the `✕` in their top edge (layout H). The loading card closes by itself once every plugin has
// answered. Doctor groups its checks and runs them again on r, Update shows
// the run and copies it, and the large windows page their lines.

import { describe, expect, it } from 'bun:test';
import { TextAttributes } from '@opentui/core';
import { act } from 'react';
import { ABOUT } from '../src/dashboard/brand';
import { DEFAULT_THEME, GLYPHS, SPINNER_FRAMES } from '../src/ui/theme';
import {
  APPLIST,
  TAB,
  type View,
  openDoctor,
  openTab,
  pressAlt,
  pressKey,
  renderDashboard,
} from './harness';

/** Run a mouse gesture, then draw the frame. */
async function gesture(view: View, run: (mouse: View['mockMouse']) => Promise<void>) {
  await act(async () => run(view.mockMouse));
  await view.renderOnce();
}

/** The cell where `text` first starts in the frame. */
function locate(view: View, text: string): { x: number; y: number } {
  const lines = view.captureCharFrame().split('\n');
  const y = lines.findIndex((line) => line.includes(text));
  if (y < 0) throw new Error(`${text} is not in the frame`);
  return { x: (lines[y] as string).indexOf(text), y };
}

/** A window's title as its top edge draws it. */
const titled = (title: string) => `─ ${title} ─`;

/** The cell of the `✕` in the top edge of the window titled `title`. */
function closeOf(view: View, title: string): { x: number; y: number } {
  const lines = view.captureCharFrame().split('\n');
  const y = lines.findIndex((line) => line.includes(titled(title)));
  return { x: (lines[y] ?? '').indexOf(GLYPHS.close), y };
}

/**
 * The bottom edge of a pager: the lowest row that says which lines show, or,
 * while every line is in view, the lowest edge that holds the window's button.
 */
const statusRow = (view: View): string =>
  [...view.captureCharFrame().split('\n')]
    .reverse()
    .find(
      (line) =>
        /Lines \d+ → \d+ \/ \d+|\d+→\d+ \/ \d+/.test(line) ||
        (line.includes('╰') && /Copy to clipboard|Fix IDs/.test(line)),
    ) ?? '';

/** A run window's status row: the lowest row that gives a step as `index / total` and a bar. */
const stepRow = (view: View): string =>
  [...view.captureCharFrame().split('\n')].reverse().find((line) => / \d+ \/ \d+ ─+ /.test(line)) ??
  '';

describe('the floating windows', () => {
  // Catches a window that one of its ways out cannot close, its `✕`
  // included, a top bar button that opens nothing, and a window that leaves
  // the Dashboard changed.
  it.each([
    { name: 'Doctor', key: 'D' },
    { name: 'System', key: 'S' },
    { name: 'Help', key: '?' },
    { name: 'About', key: 'A' },
  ])(
    'opens $name on $key and on its button, and closes it on esc, q, its ✕ and a click outside',
    async ({ name, key }) => {
      // Wide enough for the buttons' words.
      const view = await renderDashboard(200, 60);
      try {
        await view.answer();
        const dashboard = view.captureCharFrame();

        await pressAlt(view, key);
        await view.answer();
        expect(view.captureCharFrame()).toContain(titled(name));
        await view.pressEscape();
        expect(view.captureCharFrame()).toBe(dashboard);

        await pressAlt(view, key);
        await pressKey(view, 'q');
        expect(view.captureCharFrame()).toBe(dashboard);
        expect(view.quits).toEqual([]);

        const button = locate(view, ` ${name} `);
        await gesture(view, (m) => m.click(button.x + 1, button.y));
        expect(view.captureCharFrame()).toContain(titled(name));
        // The screen's bottom left corner is outside every window.
        await gesture(view, (m) => m.click(0, 59));
        expect(view.captureCharFrame()).toBe(dashboard);

        await pressAlt(view, key);
        const close = closeOf(view, name);
        await gesture(view, (m) => m.click(close.x, close.y));
        expect(view.captureCharFrame()).toBe(dashboard);
        expect(view.quits).toEqual([]);
      } finally {
        await view.dispose();
      }
    },
  );

  // Catches a loading card that waits for a key to close, and one that opens
  // again when r checks every plugin after the first load.
  it('shows each plugin in the loading card while it checks, and closes it once all have answered', async () => {
    const view = await renderDashboard(120, 40);
    try {
      const loading = view.captureCharFrame();
      expect(loading).toContain(titled('Checking for updates'));
      // The version sits in the card's bottom edge (layout H).
      expect(loading).toMatch(new RegExp(`╰─+ +v${ABOUT.version.replaceAll('.', '\\.')} +─+╯`));
      expect(loading).toContain('Checked 0 / 9 plugins');
      expect(loading).toMatch(/◐ brew +Checking/);

      await view.answer();
      expect(view.captureCharFrame()).not.toContain('Checking for updates');

      view.hold();
      await pressAlt(view, 'r');
      const again = view.captureCharFrame();
      expect(again).not.toContain('Checking for updates');
      expect(again).toContain('Checking 9 of 9 plugins');
      await view.answer();
    } finally {
      await view.dispose();
    }
  });

  // Catches checks that lose their group or their fix, a detail line drawn
  // anywhere but between the message and the fix under the message's column,
  // an r that does not run them again, and a Checking line counted as a
  // page or offered scroll keys while nothing scrolls.
  it('groups the doctor checks under a rule that counts them, and r runs them again', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await openDoctor(view);
      const report = view.captureCharFrame();
      for (const text of [
        `${GLYPHS.error} 3 passed, 1 warning, 1 error`,
        '── Environment ',
        ' 2 checks ──',
        `${GLYPHS.trace} Put /opt/homebrew/bin before /usr/bin`,
        '── Plugins ',
        'r Run again',
      ])
        expect(report).toContain(text);
      expect(report).toMatch(/! PATH +Homebrew is not first on PATH/);
      expect(report.split('\n')[0]).not.toContain('DOCTOR');
      const rows = report.split('\n');
      const row = (text: string) => rows.findIndex((r) => r.includes(text));
      const message = row('Homebrew is not first on PATH');
      expect(row('/usr/bin comes before /opt/homebrew/bin')).toBe(message + 1);
      expect(row(`${GLYPHS.trace} Put /opt/homebrew/bin`)).toBe(message + 2);
      expect(rows[message + 1]?.indexOf('/usr/bin comes')).toBe(
        rows[message]?.indexOf('Homebrew is not'),
      );

      view.hold();
      await pressKey(view, 'r');
      const checking = view.captureCharFrame();
      expect(checking).toMatch(/◐ Checking/);
      // One Checking line is no page to count, and nothing to scroll.
      expect(checking).not.toContain('Lines 1');
      expect(checking).not.toContain('Scroll');
      await view.answer();
      expect(view.captureCharFrame()).toBe(report);
    } finally {
      await view.dispose();
    }
  });

  // Catches a finding with a fix but no Fix IDs button or f key, a click on
  // the button that runs nothing, IDs written but not said, an app it could
  // not match shown without its candidates, and checks not run again (#730).
  it('offers Fix IDs for App Store apps with no ID, writes the IDs on a click, and names the candidates of the rest', async () => {
    const view = await renderDashboard(120, 40, {
      applist: `${APPLIST}appstore:\n  - GarageBand\n  - Notez\n`,
      checkApplist: true,
      fixtures: [
        {
          cmd: 'mas',
          args: ['search', 'Notez'],
          result: { stdout: '1474276998  Notezilla  (5.0)\n', stderr: '', exitCode: 0 },
        },
      ],
    });
    try {
      // Held, so the checks' read of the applist lands inside the next answer.
      await view.answer();
      view.hold();
      await pressAlt(view, 'D');
      await view.answer();
      const before = view.captureCharFrame();
      expect(before).toMatch(
        /Mac App Store IDs +2 apps have no ID, so a new Mac cannot install them: GarageBand, Notez/,
      );
      expect(before).toContain('f Fix IDs');
      expect(statusRow(view)).toMatch(/╰─+ {2}Fix IDs +─╯/);

      const button = locate(view, ' Fix IDs ');
      view.hold();
      await gesture(view, (m) => m.click(button.x + 1, button.y));
      await view.answer();
      const after = view.captureCharFrame();
      expect(after).toContain(`${GLYPHS.success} Wrote the ID of GarageBand (682658836)`);
      expect(after).toMatch(/Notez +No app has this name\. Its candidates:/);
      expect(after).toContain('1474276998  Notezilla');
      expect(after).toMatch(
        /Mac App Store IDs +1 app has no ID, so a new Mac cannot install it: Notez/,
      );
      expect(await view.applist()).toContain(
        '  - { name: GarageBand, id: 682658836 }\n  - Notez\n',
      );
    } finally {
      await view.dispose();
    }
  });

  // Catches an update that opens no window, a step without its heading rule,
  // a copy that carries colour or never says it copied, and a Copy button or
  // a place back in the status row, out of the bottom edge (layout H).
  it('runs u in the run window, then copies the run as plain text on y', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await openTab(view, TAB.npm);
      await pressAlt(view, 'u');
      await view.answer();
      const done = view.captureCharFrame();
      expect(done).toContain(titled('Update finished'));
      expect(done).toMatch(/── 1 \/ 1 {3}Update typescript {2}5\.3\.3 → 5\.4\.0 ─+ npm ──/);
      expect(done).toContain(`${GLYPHS.success} Updated: typescript`);
      expect(done).toContain('── Summary ');
      expect(statusRow(view)).toMatch(/╰─+ {2}Copy to clipboard +─╯/);

      await pressKey(view, 'y');
      expect(view.copies).toHaveLength(1);
      expect(view.copies[0]).toContain('1 / 1  Update typescript  5.3.3 → 5.4.0  (npm)');
      expect(view.copies[0]).toContain(`${GLYPHS.success} Updated: typescript`);
      expect(view.captureCharFrame()).toContain(`${GLYPHS.success} Copied`);
      await view.wait(2000);
      expect(view.captureCharFrame()).toContain('Copy to clipboard');
    } finally {
      await view.dispose();
    }
  });

  // Catches a run log that keeps recording once its verb ends, so a later
  // search's or rescan's lines join the finished run's window and its Copy.
  it('keeps a line said after the run ends out of the run window', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await openTab(view, TAB.npm);
      await pressAlt(view, 'u');
      await view.answer();
      await act(async () => {
        view.session.sink.onUserAction('a later search line\n', 'stdout');
      });
      await view.renderOnce();
      expect(view.captureCharFrame()).toContain(titled('Update finished'));
      expect(view.captureCharFrame()).not.toContain('a later search line');
    } finally {
      await view.dispose();
    }
  });

  // Catches a running status row that counts the step as `1 of 1`, where the
  // design (#446, #548) gives it as `1 / 1`, or drops the spinner, the bar or the label.
  it('shows the running step in the run window status row as index / total, a bar, then the step', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await openTab(view, TAB.npm);
      view.hold();
      await pressAlt(view, 'u');
      // Any spinner frame, so the check does not hang on which frame is drawn.
      const spinner = `[${SPINNER_FRAMES.join('')}]`;
      expect(stepRow(view)).toMatch(new RegExp(`${spinner} 1 / 1 ─+ Update typescript`));
      await view.answer();
    } finally {
      await view.dispose();
    }
  });

  // Catches a pager that counts its lines wrong or does not move on space,
  // G, the wheel or the arrows.
  it('pages the help on space and G, and the wheel and the arrows scroll it', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      await pressAlt(view, '?');
      const first = statusRow(view);
      const [, rows = '0', total = '0'] = first.match(/(?:Lines 1 → |1→)(\d+) \/ (\d+)/) ?? [];
      expect(first).toMatch(/(Lines 1 → \d+ \/ \d+|1→\d+ \/ \d+)/);
      expect(Number(total)).toBeGreaterThan(Number(rows));

      await view.press(() => view.mockInput.pressKey(' '));
      expect(statusRow(view)).toMatch(
        new RegExp(`(Lines ${Number(rows) + 1} →|${Number(rows) + 1}→)`),
      );
      await view.press(() => view.mockInput.pressKey('G'));
      expect(statusRow(view)).toMatch(
        new RegExp(`(Lines \\d+ → ${total} / ${total}|\\d+→${total} / ${total})`),
      );
      await view.press(() => view.mockInput.pressKey('g'));
      expect(statusRow(view)).toBe(first);

      const body = locate(view, 'About macup');
      await gesture(view, (m) => m.scroll(body.x, body.y + 2, 'down'));
      expect(statusRow(view)).toMatch(/(Lines 4 →|4→)/);
      await view.press(() => view.mockInput.pressArrow('up'));
      expect(statusRow(view)).toMatch(/(Lines 3 →|3→)/);
    } finally {
      await view.dispose();
    }
  });

  // Catches a loading card or a run window that one of the ways out
  // cannot close, so a person is stuck behind it.
  it.each([
    { window: 'Checking for updates', way: 'esc' },
    { window: 'Checking for updates', way: 'q' },
    { window: 'Checking for updates', way: 'a click outside' },
    { window: 'Update finished', way: 'esc' },
    { window: 'Update finished', way: 'q' },
    { window: 'Update finished', way: 'a click outside' },
  ])('closes the $window window on $way', async ({ window, way }) => {
    const view = await renderDashboard(120, 40);
    try {
      if (window === 'Update finished') {
        await openTab(view, TAB.npm);
        await pressAlt(view, 'u');
        await view.answer();
      }
      expect(view.captureCharFrame()).toContain(titled(window));
      if (way === 'esc') await view.pressEscape();
      else if (way === 'q') await pressKey(view, 'q');
      else await gesture(view, (m) => m.click(0, 39));
      expect(view.captureCharFrame()).not.toContain(titled(window));
      expect(view.quits).toEqual([]);
    } finally {
      await view.dispose();
    }
  });

  // Catches a version drawn as a rounded pill, or with a macup pill beside
  // it again under the wordmark that already names macup (#535).
  it('draws the version in About as a plain square tag, dark text on green', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      await pressAlt(view, 'A');
      const tag = ` v${ABOUT.version} `;
      // The window's part of the row, between its sides, past the table under it.
      const row =
        view
          .captureCharFrame()
          .split('\n')
          .find((line) => line.includes(tag)) ?? '';
      expect(
        row
          .split('│')
          .find((part) => part.includes(tag))
          ?.trim(),
      ).toBe(tag.trim());
      // Monokai Modern's background under its green, in bold.
      expect(view.styleOf(tag)).toEqual([
        { text: tag, fg: '#2d2a2e', bg: '#a9dc76', attributes: TextAttributes.BOLD },
      ]);
    } finally {
      await view.dispose();
    }
  });

  // Catches an About window too tall for 80x24 that covers the folder
  // tabs and cuts their labels: it gives up its gaps and sits under them.
  it('keeps About under the folder tabs at 80x24', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      const tabs = view.captureCharFrame().split('\n').slice(0, 3);
      await pressAlt(view, 'A');
      const frame = view.captureCharFrame();
      expect(frame.split('\n').slice(0, 3)).toEqual(tabs);
      expect(frame).toContain(titled('About'));
      expect(frame).toContain(`${GLYPHS.star} Star on GitHub`);
    } finally {
      await view.dispose();
    }
  });

  // Catches a Star on GitHub button drawn anywhere but last in About (#564),
  // and an s or a click on it that does not open the page.
  it('ends About with Star on GitHub, which s and a click both press', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      await pressAlt(view, 'A');
      const frame = view.captureCharFrame().split('\n');
      const button = locate(view, `${GLYPHS.star} Star on GitHub`);
      // The window's left side, and its bottom edge under the button.
      const left = (frame[button.y] as string).lastIndexOf('│', button.x);
      const bottom = frame.findIndex((line, y) => y > button.y && line[left] === '╰');
      const inside = (line: string) => line.slice(left + 1, line.indexOf('│', left + 1)).trim();
      expect(frame.slice(button.y + 1, bottom).map(inside)).toEqual(
        Array(bottom - button.y - 1).fill(''),
      );
      expect(locate(view, 'Licence').y).toBeLessThan(button.y);

      await pressKey(view, 's');
      expect(view.starPresses()).toBe(1);
      await gesture(view, (m) => m.click(button.x + 1, button.y));
      expect(view.starPresses()).toBe(2);
      expect(view.captureCharFrame()).toContain(titled('About'));
    } finally {
      await view.dispose();
    }
  });

  // Catches a top bar that drops every window button on a tab other than
  // ALL (#547), one that shows only key caps at 120 columns, on the loading
  // card or after it, and a Doctor button that takes no click.
  it.each([
    // At 80 columns the bar drops buttons and keeps Doctor as a word.
    { width: 80, height: 24, words: ['Doctor', 'System', 'Help'] },
    {
      width: 120,
      height: 40,
      words: ['Shortcuts', 'Refresh', 'Doctor', 'System', 'Help', 'About'],
    },
  ])(
    'shows the Doctor button at $width x $height on BREW, and a click on it opens the doctor',
    async ({ width, height, words }) => {
      const view = await renderDashboard(width, height);
      const bar = () => view.captureCharFrame().split('\n')[0] ?? '';
      const doctor = ' Doctor ';
      try {
        expect(view.captureCharFrame()).toContain(titled('Checking for updates'));
        for (const word of words) expect(bar()).toContain(` ${word} `);
        await openTab(view, TAB.brew);
        for (const word of words) expect(bar()).toContain(` ${word} `);
        const x = bar().lastIndexOf(doctor);
        expect(x).toBeGreaterThan(0);
        await gesture(view, (m) => m.click(x + 1, 0));
        await view.answer();
        expect(view.captureCharFrame()).toContain(titled('Doctor'));
      } finally {
        await view.dispose();
      }
    },
  );
});

/** Where a rounded box sits in a frame: its top and bottom rows and its two sides. */
interface Edges {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** The edges of the rounded box whose top edge holds `title`. */
function boxEdges(frame: string, title: string): Edges {
  const lines = frame.split('\n');
  const top = lines.findIndex((line) => line.includes(title));
  const edge = lines[top] ?? '';
  const left = edge.lastIndexOf('╭', edge.indexOf(title));
  const right = edge.indexOf('╮', left);
  let bottom = top + 1;
  while (bottom < lines.length && lines[bottom]?.[left] !== '╰') bottom++;
  return { top, bottom, left, right };
}

/** The cells of `frame` between a box's edges, a row at a time. */
const within = (frame: string, { top, bottom, left, right }: Edges): string[] =>
  frame
    .split('\n')
    .slice(top + 1, bottom)
    .map((line) => line.slice(left + 1, right));

describe('the Actions menu and the Update all dialog', () => {
  // Catches a menu or dialog that takes the table's place rather than float
  // over it, one whose blank cells let the rows under it show through, a
  // theme without a painted background that leaves the box unfilled, and a
  // click outside that no longer closes it.
  it.each([
    { what: 'menu', width: 80, height: 24, theme: DEFAULT_THEME },
    { what: 'menu', width: 120, height: 40, theme: DEFAULT_THEME },
    { what: 'menu', width: 80, height: 24, theme: 'mono' },
    { what: 'dialog', width: 80, height: 24, theme: DEFAULT_THEME },
    { what: 'dialog', width: 120, height: 40, theme: DEFAULT_THEME },
    { what: 'dialog', width: 120, height: 40, theme: 'basic' },
  ] as const)(
    'floats the $what over the table at $width x $height in $theme',
    async ({ what, width, height, theme }) => {
      const view = await renderDashboard(width, height, { theme });
      try {
        await view.answer();
        // Every installed package, so table rows lie under the window at both sizes.
        await pressAlt(view, 'a');
        const dashboard = view.captureCharFrame();
        if (what === 'menu') await view.press(() => view.mockInput.pressEnter());
        else await pressAlt(view, 'U');
        const frame = view.captureCharFrame();
        const title = titled(what === 'menu' ? 'Actions for git' : 'Update all');
        // The table stays drawn under the window.
        expect(frame).toContain('All installed');
        expect(frame).toContain('Failed');
        // The menu's rule, which spans the window, reads as one cell of it.
        const said =
          what === 'menu'
            ? ['', 'Update', 'Untrack', 'Show the info', GLYPHS.rule, `Uninstall${GLYPHS.ellipsis}`]
            : [
                '',
                'Update 5 outdated packages in every plugin?',
                // The columns line up (#447).
                `git                          brew    2.40.0 ${GLYPHS.arrow} 2.43.0`,
                `typescript                   npm     5.3.3 ${GLYPHS.arrow} 5.4.0`,
                `Xcode                        xcode   15.2 ${GLYPHS.arrow} 15.4`,
                'macOS Sequoia 15.4-24E5228e  system',
                'Safari17.5-20H30SafariSeed1  system',
                'Update    Cancel',
              ];
        // Table rows lay where the window is, and inside it each row is the
        // window's own words or blank: no row text shows through.
        const edges = boxEdges(frame, title);
        expect(within(dashboard, edges).some((row) => row.trim() !== '')).toBe(true);
        for (const row of within(frame, edges))
          expect(said).toContain(row.trim().replace(/^─+$/, GLYPHS.rule));
        await gesture(view, (m) => m.click(0, height - 1));
        expect(view.captureCharFrame()).toBe(dashboard);
      } finally {
        await view.dispose();
      }
    },
  );

  // Catches an Uninstall that runs without asking, a dialog that opens on its
  // yes button, one that hides the versions, a yes button
  // not in the bad colour, and an Uninstall not set apart below a rule (#534).
  it('asks before Uninstall, with Cancel focused, and removes nothing on n', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      const dashboard = view.captureCharFrame();
      await view.press(() => view.mockInput.pressEnter());
      const menu = view.captureCharFrame().split('\n');
      const at = menu.findIndex((line) => line.includes(`Uninstall${GLYPHS.ellipsis}`));
      expect(menu[at - 1]).toMatch(/│ *─+ *│/);
      // The theme's bad colour: Monokai Modern's red.
      const bad = '#ff6188';
      expect(view.styleOf(`Uninstall${GLYPHS.ellipsis}`)[0]?.fg).toBe(bad);

      await pressKey(view, 'd');
      const asked = view.captureCharFrame();
      expect(asked).toContain(titled('Uninstall'));
      expect(asked).toContain('Uninstall 1 package?');
      expect(asked).toContain('git  brew  2.40.0');
      expect(view.styleOf(' Uninstall    ')[0]?.fg).toBe(bad);
      // Cancel has the focus, so enter closes the dialog with nothing run.
      await view.press(() => view.mockInput.pressEnter());
      expect(view.captureCharFrame()).toBe(dashboard);

      await view.press(() => view.mockInput.pressEnter());
      await pressKey(view, 'd');
      await pressKey(view, 'n');
      expect(view.captureCharFrame()).toBe(dashboard);

      // y removes it: the dialog closes and the run window says it uninstalls.
      await view.press(() => view.mockInput.pressEnter());
      await pressKey(view, 'd');
      view.hold();
      await pressKey(view, 'y');
      expect(view.captureCharFrame()).not.toContain(titled('Uninstall'));
      expect(view.captureCharFrame()).toContain(titled('Uninstalling'));
      await view.answer();
    } finally {
      await view.dispose();
    }
  });

  // Catches an arrow that leaves a dialog's focus where it was, and enter
  // pressing the button that had the focus before the arrow (#573): Update
  // all opens on its yes button, Uninstall on Cancel.
  it.each([
    {
      dialog: 'Update all',
      open: (view: View) => pressAlt(view, 'U'),
      pressed: 'Cancel',
      // Cancel closes it with nothing run.
      after: (frame: string, dashboard: string) => expect(frame).toBe(dashboard),
    },
    {
      dialog: 'Uninstall',
      open: async (view: View) => {
        await view.press(() => view.mockInput.pressEnter());
        await pressKey(view, 'd');
      },
      pressed: 'Uninstall',
      after: (frame: string) => expect(frame).toContain(titled('Uninstalling')),
    },
  ])(
    'moves the $dialog dialog focus on an arrow, so enter presses $pressed',
    async ({ dialog, open, after }) => {
      const view = await renderDashboard(120, 40);
      try {
        await view.answer();
        const dashboard = view.captureCharFrame();
        await open(view);
        expect(view.captureCharFrame()).toContain(titled(dialog));
        await view.press(() => view.mockInput.pressArrow('right'));
        view.hold();
        await view.press(() => view.mockInput.pressEnter());
        after(view.captureCharFrame(), dashboard);
        await view.answer();
      } finally {
        await view.dispose();
      }
    },
  );

  // Catches a faint entry that still answers to its key or a click, and a
  // cursor that lands on one (#534): Xcode has no uninstall.
  it('draws Uninstall faint for a plugin with no uninstall, and it takes no key or click', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await openTab(view, TAB.xcode);
      await view.press(() => view.mockInput.pressEnter());
      const faint = `Uninstall${GLYPHS.ellipsis}`;
      const menu = view.captureCharFrame();
      expect(menu).toContain(faint);
      expect(view.styleOf(faint)[0]?.fg).not.toBe('#ff6188');

      await pressKey(view, 'd');
      const entry = locate(view, faint);
      await gesture(view, (m) => m.click(entry.x, entry.y));
      // The cursor passes it too: down from the first entry wraps past it.
      await view.press(() => view.mockInput.pressArrow('down'));
      await view.press(() => view.mockInput.pressArrow('down'));
      expect(view.captureCharFrame()).toBe(menu);
    } finally {
      await view.dispose();
    }
  });
});
