// The top bar's Refresh button (#677): its menu, by a click and by alt+R,
// Check for updates, and Rescan for new packages with new packages, with
// none and with a failed plugin, then the button waiting for a verb. The
// rescan's keys are tested as data in test/unit/dashboard/rescan.test.ts;
// here is what a person sees and what lands in the applist.

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import {
  TAB,
  type View,
  gesture,
  locate,
  openTab,
  pressAlt,
  pressKey,
  renderDashboard,
  typeText,
} from './harness';

/** The row of the frame that holds `text`. */
const rowOf = (view: View, text: string): string =>
  view
    .captureCharFrame()
    .split('\n')
    .find((row) => row.includes(text)) ?? '';

/** Click the first `text` in the frame. */
const click = (view: View, text: string) => {
  const { x, y } = locate(view, text);
  return gesture(view, (mouse) => mouse.click(x + 1, y));
};

/** The plugins no recording answers, so their rescan leaves the list. */
const MISSING = ['pip3', 'go', 'cargo'];

describe('the Refresh button (#677)', () => {
  // Catches a button that opens nothing, an alt+R that opens nothing, and a
  // Check for updates that does not check every plugin again.
  it('opens its menu on a click and on alt+R, and Check for updates checks again', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      await click(view, 'Refresh');
      expect(rowOf(view, 'Check for updates')).not.toBe('');
      expect(rowOf(view, 'Rescan for new packages')).not.toBe('');
      await view.pressEscape();
      expect(view.captureCharFrame()).not.toContain('Check for updates');

      await pressAlt(view, 'R');
      view.hold();
      await pressKey(view, 'r');
      expect(view.captureCharFrame()).not.toContain('Check for updates');
      expect(rowOf(view, 'BREW')).toContain(`BREW ${GLYPHS.activity}`);
      await view.answer();
      expect(rowOf(view, 'BREW')).not.toContain(GLYPHS.activity);
    } finally {
      await view.dispose();
    }
  });

  // Catches a rescan that offers what is tracked already, hides a failed
  // plugin, writes a rejected list, or leaves the new rows out of the table.
  it('rescans for what is not tracked, says why a plugin failed, and enter tracks the lists accepted', async () => {
    const view = await renderDashboard(120, 40, { missing: MISSING });
    try {
      await view.answer();
      await click(view, 'Refresh');
      view.hold();
      await click(view, 'Rescan for new packages');
      expect(rowOf(view, 'Scanning')).toContain('brew');
      await view.answer();
      expect(rowOf(view, 'brew.casks')).toContain('● brew');
      expect(rowOf(view, 'brew.casks')).toContain('2 packages in brew.casks');
      expect(view.captureCharFrame()).not.toContain('in brew.formulas');
      expect(rowOf(view, '3 packages in npm')).toContain('● npm');
      expect(rowOf(view, 'Fixture miss')).toContain(`pnpm             ${GLYPHS.error}`);
      expect(view.captureCharFrame()).not.toContain(' pip ');

      // Reject npm's list, then track the rest.
      await view.press(() => view.mockInput.pressArrow('down'));
      await pressKey(view, ' ');
      expect(rowOf(view, '3 packages in npm')).not.toContain('●');
      view.hold();
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();

      expect(view.captureCharFrame()).not.toContain('Rescan for new packages');
      const applist = await view.applist();
      expect(applist).toContain('casks: [ iterm2, firefox, visual-studio-code ]');
      expect(applist).toContain('npm: [ typescript ]');
      expect(view.captureCharFrame()).toContain('Showing from all plugins');
      expect(rowOf(view, 'firefox')).not.toBe('');
    } finally {
      await view.dispose();
    }
  });

  // Catches a rescan with nothing new that shows an empty window with no
  // word, or whose enter writes the applist.
  it('says when the rescan finds nothing new, and enter closes it with nothing written', async () => {
    const view = await renderDashboard(120, 40, {
      applist:
        'brew:\n  formulas: [git, ripgrep]\n  casks: [firefox, visual-studio-code]\nnpm: [typescript, nodemon, eslint, bun]\n',
      missing: [...MISSING, 'pnpm', 'mas'],
    });
    try {
      const before = await view.applist();
      await view.answer();
      await pressAlt(view, 'R');
      view.hold();
      await pressKey(view, 'n');
      await view.answer();
      expect(rowOf(view, 'Found nothing to track')).toContain('brew');
      expect(view.captureCharFrame()).toContain('Nothing new to track.');
      await view.press(() => view.mockInput.pressEnter());
      expect(view.captureCharFrame()).not.toContain('Rescan for new packages');
      expect(await view.applist()).toBe(before);
    } finally {
      await view.dispose();
    }
  });

  // Catches a button that opens its menu while a verb runs, by a click or
  // by alt+R, and one that stays faint once the verb is done.
  it('is faint and opens nothing while a verb runs', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await openTab(view, TAB.npm);
      const live = view.styleOf('Refresh');
      await pressAlt(view, 'a');
      await typeText(view, 'nodemon');
      // Reinstall from the Actions menu runs in the drawer, so the bar shows.
      await view.press(() => view.mockInput.pressEnter());
      view.hold();
      await pressKey(view, 'r');
      expect(view.styleOf('Refresh')).not.toEqual(live);
      await click(view, 'Refresh');
      await pressAlt(view, 'R');
      expect(view.captureCharFrame()).not.toContain('Check for updates');
      await view.answer();
      expect(view.styleOf('Refresh')).toEqual(live);
    } finally {
      await view.dispose();
    }
  });
});
