// Tracking from the full installed list, and the table filter (#331): a
// switches a tab between its tracked packages and everything installed, /
// filters the table by name, and t tracks the marked untracked rows or, once
// y confirms, untracks the marked tracked ones. Every applist write goes
// through the store fixture, and the test reads the file it saved.

import { describe, expect, it } from 'bun:test';
import { pressAlt, renderDashboard } from './harness';

type View = Awaited<ReturnType<typeof renderDashboard>>;

/** The tabs in bar order: ALL, BREW, NPM, then the rest. */
const BREW_TAB = 1;
const NPM_TAB = 2;

/** Open the tab `index` places right of ALL, once every check has answered. */
async function openTab(view: View, index: number): Promise<void> {
  await view.answer();
  await view.press(() => {
    for (let i = 0; i < index; i++) view.mockInput.pressTab();
  });
}

/** Type `text`, one key a frame, as a person types it. */
async function type(view: View, text: string): Promise<void> {
  for (const char of text) await view.press(() => view.mockInput.pressKey(char));
}

/** Mark the rows whose names are `names`, moving the cursor down the table to each. */
async function mark(view: View, ...names: string[]): Promise<void> {
  for (const name of names) {
    for (;;) {
      const row = view
        .captureCharFrame()
        .split('\n')
        .find((line) => line.includes('❯'));
      if (row?.includes(` ${name} `)) break;
      await view.press(() => view.mockInput.pressArrow('down'));
    }
    await view.press(() => view.mockInput.pressKey(' '));
  }
}

describe('tracking from the full list', () => {
  it('switches a tab to everything installed on alt+a, with a bullet on the tracked rows, and back', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await openTab(view, BREW_TAB);
      const tracked = view.captureCharFrame();
      await pressAlt(view, 'a');
      const installed = view.captureCharFrame();
      await pressAlt(view, 'a');

      expect(installed).toMatchSnapshot();
      expect(view.captureCharFrame()).toBe(tracked);
    } finally {
      await view.dispose();
    }
  });

  // Catches a table that waits for a key to open the filter, or runs a
  // shortcut from a typed letter, rather than filtering at once (#558).
  it('filters the table at once as you type, shows the filter in the header, and Escape clears it', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      const table = view.captureCharFrame();
      await type(view, 'RIP');
      const filtered = view.captureCharFrame();
      await view.pressEscape();
      const cleared = view.captureCharFrame();
      await type(view, 'zzz');

      expect(filtered).toMatchSnapshot();
      expect(cleared).toBe(table);
      expect(view.captureCharFrame()).toContain('No package matches "zzz"');
    } finally {
      await view.dispose();
    }
  });

  it('tracks the marked untracked packages under the applist key of their kind', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await openTab(view, BREW_TAB);
      await pressAlt(view, 'a');
      await mark(view, 'jq', 'firefox');
      await pressAlt(view, 't');
      await view.answer();
      // The track runs in the run window, which names it once it ends (layout H).
      expect(view.captureCharFrame()).toContain('─ Track finished ─');
      await view.pressEscape();

      const applist = await view.applist();
      expect(applist).toContain('formulas: [ git, ripgrep, jq ]');
      expect(applist).toContain('casks: [ iterm2, firefox ]');
      expect(view.captureCharFrame()).toMatch(/Tracked 5 +All installed/);
    } finally {
      await view.dispose();
    }
  });

  it('untracks a tracked package only once y confirms, and any other key cancels', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await openTab(view, NPM_TAB);
      const before = await view.applist();
      await pressAlt(view, 't');
      const asked = view.captureCharFrame();
      await view.pressEscape();
      const cancelled = await view.applist();
      await pressAlt(view, 't');
      await view.press(() => view.mockInput.pressKey('y'));
      await view.answer();
      expect(view.captureCharFrame()).toContain('─ Untrack finished ─');
      await view.pressEscape();

      expect(asked).toContain('! Untrack typescript? Nothing is uninstalled.');
      expect(cancelled).toBe(before);
      expect(await view.applist()).not.toContain('typescript');
      expect(view.captureCharFrame()).toMatch(/Tracked 0 +All installed/);
    } finally {
      await view.dispose();
    }
  });

  it('changes nothing for a mark of tracked and untracked packages, and says to mark one kind', async () => {
    // Wide enough for the whole notice on the Display row, beside the chip and the Update buttons.
    const view = await renderDashboard(200, 24);
    try {
      await openTab(view, NPM_TAB);
      const before = await view.applist();
      await pressAlt(view, 'a');
      await mark(view, 'typescript', 'nodemon');
      await pressAlt(view, 't');
      await view.answer();

      expect(view.captureCharFrame()).toContain(
        '! Mark only tracked or only untracked packages, then press alt+t again',
      );
      expect(await view.applist()).toBe(before);
    } finally {
      await view.dispose();
    }
  });

  it('switches the ALL tab too, and tracks nothing from a backend that cannot track', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      const before = await view.applist();
      await pressAlt(view, 'a');
      const installed = view.captureCharFrame();
      // The last row is the System backend's.
      await view.press(() => view.mockInput.pressKey('END'));
      await pressAlt(view, 't');

      expect(installed).toMatch(/ {2}nodemon +npm /);
      expect(view.captureCharFrame()).toContain('! Packages from system cannot be tracked');
      expect(await view.applist()).toBe(before);
    } finally {
      await view.dispose();
    }
  });
});
