// The Info sidebar (#497): I or the Info button shows what the backend's own
// info command says about the row at the cursor, in a card on the right, or
// in a floating window below 110 columns. The commands answer from the
// harness's INFO fixtures, behind the same gate as every other command.

import { describe, expect, it } from 'bun:test';
import type { FixtureEntry } from '../src/exec/fixtures';
import { GLYPHS } from '../src/ui/theme';
import {
  BUNDLED,
  TAB,
  type View,
  gesture,
  locate,
  openTab,
  pressAlt,
  renderDashboard,
  searchNpm,
  toBundle,
} from './harness';

/** The package table's column heads. */
const heads = (view: View): string =>
  view
    .captureCharFrame()
    .split('\n')
    .find((line) => line.includes('Name') && line.includes('Installed')) ?? '';

/** An applist tracking gopls, whose info command go works out by listing its install directory. */
const GO_APPLIST = 'go: [golang.org/x/tools/gopls]\n';

/** go's install directory, which holds gopls, and what `go version -m` prints for it. */
const GO_INFO: readonly FixtureEntry[] = [
  {
    cmd: 'go',
    args: ['env', 'GOBIN', 'GOPATH'],
    result: { stdout: '\n/Users/me/go\n', stderr: '', exitCode: 0 },
  },
  {
    cmd: 'go',
    args: ['version', '-m', '/Users/me/go/bin'],
    result: {
      stdout: '/Users/me/go/bin/gopls: go1.22.0\n\tpath\tgolang.org/x/tools/gopls\n',
      stderr: '',
      exitCode: 0,
    },
  },
  {
    cmd: 'go',
    args: ['version', '-m', '/Users/me/go/bin/gopls'],
    result: {
      stdout:
        '/Users/me/go/bin/gopls: go1.22.0\n\tpath\tgolang.org/x/tools/gopls\n\tmod\tgolang.org/x/tools/gopls\tv0.15.0\n',
      stderr: '',
      exitCode: 0,
    },
  },
];

/** A card's or a window's title as its top edge draws it. */
const titled = (title: string) => `─ ${title} ─`;

/** The INFO tab as the folder tabs draw it, between its sides (layout H). */
const INFO_TAB = '│ INFO │';

/** The docked card's own folder tab for `name`, from its cross (layout H). */
const docked = (name: string) => `${GLYPHS.close} INFO  ${name} │`;

/** The rows that draw a thumb in the screen's last column of cells but one, the sidebar's right edge. */
const sideThumbRows = (view: View): number[] =>
  view
    .captureCharFrame()
    .split('\n')
    .flatMap((line, y) => (line.trimEnd().endsWith(GLYPHS.thumb) ? [y] : []));

describe('the Info sidebar (#497)', () => {
  // Catches a sidebar that I, the INFO tab or its own tab's cross cannot open or close, one that leaves the Dashboard changed once
  // closed, a command not drawn after its `$`, a Plugin column kept beside the sidebar, and an INFO tab left beside the docked card's own.
  it("opens on I and on the INFO tab, and closes on I and on its own tab's cross, with the command and its output", async () => {
    // Wide enough for the sidebar to dock.
    const view = await renderDashboard(200, 60);
    try {
      await view.answer();
      const dashboard = view.captureCharFrame();
      const tab = locate(view, INFO_TAB);
      expect(heads(view)).toContain('Plugin');

      await pressAlt(view, 'I');
      await view.answer();
      const frame = view.captureCharFrame();
      expect(frame).toContain(docked('git'));
      expect(frame).toContain('$ brew info git');
      expect(frame).toContain('==> Dependencies');
      expect(heads(view)).not.toContain('Plugin');
      await pressAlt(view, 'I');
      expect(view.captureCharFrame()).toBe(dashboard);

      await gesture(view, (m) => m.click(tab.x + 2, tab.y));
      expect(view.captureCharFrame()).toContain('$ brew info git');
      // The docked card's own tab takes the INFO tab's place, and its cross closes the card.
      expect(view.captureCharFrame()).not.toContain(INFO_TAB);
      const close = locate(view, docked('git'));
      await gesture(view, (m) => m.click(close.x, close.y));
      expect(view.captureCharFrame()).toBe(dashboard);
    } finally {
      await view.dispose();
    }
  });

  // Catches a sidebar that keeps the first row's output after the cursor
  // moves, no spinner while the command runs, a command hidden until its
  // output lands (ADR 0094), and a row that runs its command again rather
  // than keep its result.
  it("runs the command for the row the cursor moves to, shown above a spinner while it runs, and keeps each row's result", async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      await pressAlt(view, 'I');
      await view.answer();

      view.hold();
      await view.press(() => view.mockInput.pressArrow('down'));
      expect(view.captureCharFrame()).toContain(docked('ripgrep'));
      const command = locate(view, '$ brew info ripgrep');
      const spinner = locate(view, 'Running');
      expect(spinner.y).toBe(command.y + 2);
      expect(view.captureCharFrame()).not.toContain('Search tool like grep');
      await view.answer();
      expect(view.captureCharFrame()).not.toContain('Running');
      expect(view.captureCharFrame()).toContain('$ brew info ripgrep');

      // The gate is held, so git's output can only be the one it kept.
      view.hold();
      await view.press(() => view.mockInput.pressArrow('up'));
      expect(view.captureCharFrame()).toContain('$ brew info git');
      await view.answer();
    } finally {
      await view.dispose();
    }
  });

  // Catches an entry in the Actions menu that does not open the sidebar.
  it('opens from the Actions menu on "Show the info"', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      await view.press(() => view.mockInput.pressEnter());
      const entry = locate(view, 'Show the info');
      await gesture(view, (m) => m.click(entry.x, entry.y));
      await view.answer();
      expect(view.captureCharFrame()).toContain(docked('git'));
      expect(view.captureCharFrame()).toContain('$ brew info git');
    } finally {
      await view.dispose();
    }
  });

  // Catches output longer than the card that is cut with no track, and a
  // wheel over the sidebar that moves nothing.
  it('draws a scroll track when the output outgrows the card, and scrolls it with the wheel', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      await pressAlt(view, 'I');
      await view.answer();
      const command = locate(view, '$ brew info git');
      const before = sideThumbRows(view);
      expect(before[0]).toBe(command.y);
      expect(view.captureCharFrame()).not.toContain('install: 152,331');

      await gesture(view, (m) => m.scroll(command.x, command.y, 'down'));
      expect(view.captureCharFrame()).not.toContain('$ brew info git');
      expect(view.captureCharFrame()).toContain('install: 152,331');
      expect(sideThumbRows(view)[0]).toBeGreaterThan(command.y);
    } finally {
      await view.dispose();
    }
  });

  // Catches a command shown before go has found the binary it runs on, and
  // one left off once it has (ADR 0094).
  it('shows the spinner alone while go looks up its binary, then the command and its output', async () => {
    const view = await renderDashboard(120, 40, { applist: GO_APPLIST, fixtures: GO_INFO });
    try {
      await openTab(view, TAB.go);
      await view.answer();
      view.hold();
      await pressAlt(view, 'I');
      expect(view.captureCharFrame()).toContain(docked('golang.org/x/tools/gopls'));
      expect(view.captureCharFrame()).toContain('Running');
      expect(view.captureCharFrame()).not.toContain('$ go');

      await view.answer();
      // The command wraps in the card, its path on the next row.
      expect(view.captureCharFrame()).toContain('$ go version -m');
      expect(view.captureCharFrame()).toContain('/Users/me/go/bin/gopls: go1.22.0');
      expect(view.captureCharFrame()).not.toContain('Running');
    } finally {
      await view.dispose();
    }
  });

  // Catches a backend with no info command left on the spinner, or shown an error.
  it('says so for a row whose plugin has no info command', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await openTab(view, TAB.xcode);
      await pressAlt(view, 'I');
      await view.answer();
      expect(view.captureCharFrame()).toContain('This plugin has no info command.');
    } finally {
      await view.dispose();
    }
  });

  // Catches a sidebar squeezed beside the table at 80 columns, and a window
  // that esc, I or a click outside cannot close.
  it('opens a floating window at 80x24, which esc, I and a click outside close', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      const dashboard = view.captureCharFrame();

      await pressAlt(view, 'I');
      await view.answer();
      expect(view.captureCharFrame()).toContain(titled('Info git'));
      expect(view.captureCharFrame()).toContain('$ brew info git');
      await view.pressEscape();
      expect(view.captureCharFrame()).toBe(dashboard);

      await pressAlt(view, 'I');
      await pressAlt(view, 'I');
      expect(view.captureCharFrame()).toBe(dashboard);

      await pressAlt(view, 'I');
      // The screen's bottom left corner is outside the window.
      await gesture(view, (m) => m.click(0, 23));
      expect(view.captureCharFrame()).toBe(dashboard);
    } finally {
      await view.dispose();
    }
  });

  // Catches I or the INFO tab doing nothing in an open bundle (#561), and
  // a sidebar that keeps the first package's info after the cursor moves.
  it("shows the info of an open bundle's package at the cursor, on I and on the INFO tab", async () => {
    const view = await renderDashboard(200, 60, BUNDLED);
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      // git is stack's first package.
      await toBundle(view, 'stack');
      await view.press(() => view.mockInput.pressEnter());
      const bundle = view.captureCharFrame();
      const tab = locate(view, INFO_TAB);

      await pressAlt(view, 'I');
      await view.answer();
      expect(view.captureCharFrame()).toContain(docked('git'));
      expect(view.captureCharFrame()).toContain('$ brew info git');
      await view.press(() => view.mockInput.pressArrow('down'));
      await view.answer();
      expect(view.captureCharFrame()).toContain(docked('ripgrep'));
      expect(view.captureCharFrame()).toContain('$ brew info ripgrep');
      await pressAlt(view, 'I');
      await view.press(() => view.mockInput.pressArrow('up'));
      expect(view.captureCharFrame()).toBe(bundle);

      await gesture(view, (m) => m.click(tab.x + 2, tab.y));
      expect(view.captureCharFrame()).toContain('$ brew info git');
      await pressAlt(view, 'I');
      expect(view.captureCharFrame()).toBe(bundle);
    } finally {
      await view.dispose();
    }
  });

  // Catches an INFO tab drawn over the bundle table, which selects no
  // package (#561), and a sidebar there left showing a table's package.
  it('draws no INFO tab on the bundle table, where I shows no sidebar', async () => {
    const view = await renderDashboard(200, 60, BUNDLED);
    try {
      await view.answer();
      await pressAlt(view, 'I');
      await view.answer();
      expect(view.captureCharFrame()).toContain(docked('git'));

      await openTab(view, TAB.bundles);
      await view.answer();
      const bundles = view.captureCharFrame();
      expect(bundles).not.toContain(INFO_TAB);
      expect(bundles).not.toContain(docked('git'));
      await pressAlt(view, 'I');
      expect(view.captureCharFrame()).toBe(bundles);
    } finally {
      await view.dispose();
    }
  });

  // Catches I or the INFO tab doing nothing over the search results
  // (#561), and a sidebar that stays on one result as the highlight moves.
  it('shows the info of the highlighted search result, on I and on the INFO tab', async () => {
    const view = await renderDashboard(200, 60);
    try {
      await searchNpm(view, 'prettier');
      // typescript is the third result.
      for (let i = 0; i < 2; i++) await view.press(() => view.mockInput.pressArrow('down'));
      const results = view.captureCharFrame();
      const tab = locate(view, INFO_TAB);

      await pressAlt(view, 'I');
      await view.answer();
      expect(view.captureCharFrame()).toContain(docked('typescript'));
      expect(view.captureCharFrame()).toContain('$ npm view typescript');
      await view.press(() => view.mockInput.pressArrow('up'));
      expect(view.captureCharFrame()).toContain(docked('eslint-config-prettier'));
      await view.answer();
      await view.press(() => view.mockInput.pressArrow('down'));
      await pressAlt(view, 'I');
      expect(view.captureCharFrame()).toBe(results);

      await gesture(view, (m) => m.click(tab.x + 2, tab.y));
      expect(view.captureCharFrame()).toContain(titled('Search'));
      expect(view.captureCharFrame()).toContain('typescript@5.4.5');
      await pressAlt(view, 'I');
      expect(view.captureCharFrame()).toBe(results);
    } finally {
      await view.dispose();
    }
  });
});
