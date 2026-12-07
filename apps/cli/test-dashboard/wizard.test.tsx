// The first-run wizard over the Dashboard (#673, ADR 0096): each step as it
// draws, going back with esc, and leaving with q. The steps' rules are tested
// as data in test/unit/dashboard/wizard.test.ts; here is what a person sees
// and what lands in the applist.

import { describe, expect, it } from 'bun:test';
import { FIRST_RUN, type View, pressKey, renderDashboard, wizardSteps } from './harness';

/** The row of the frame that holds `text`. */
const rowOf = (view: View, text: string): string =>
  view
    .captureCharFrame()
    .split('\n')
    .find((row) => row.includes(text)) ?? '';

describe('the first-run wizard (#673)', () => {
  it('walks each step, then writes the applist and installs the ticked bundle in the Update window', async () => {
    const view = await renderDashboard(100, 30, FIRST_RUN);
    try {
      await wizardSteps(view, 0);
      expect(view.captureCharFrame()).toContain('It writes your applist at ~/applist.yaml.');

      // Plugins: the available ones ticked, an unavailable one greyed with its reason.
      await wizardSteps(view, 1);
      expect(rowOf(view, 'Homebrew')).toContain('● brew');
      expect(rowOf(view, 'appstore')).toContain('`mas` was not found on PATH');
      expect(rowOf(view, 'appstore')).not.toContain('●');
      expect(view.styleOf('`mas` was not found')[0]?.fg).toBe(view.styleOf('Homebrew')[0]?.fg);

      // Scan: brew and npm found, and pnpm's failure says why without stopping them.
      view.hold();
      await view.press(() => view.mockInput.pressEnter());
      expect(rowOf(view, 'brew')).toContain('Scanning');
      await view.answer();
      expect(rowOf(view, 'packages in brew.formulas')).toContain('● brew');
      expect(rowOf(view, 'pnpm')).toContain('✖ Fixture miss');

      // Bundles: the detail line previews the bundle at the cursor.
      await wizardSteps(view, 1);
      expect(view.captureCharFrame()).toContain('Installs gh');
      await pressKey(view, ' ');

      // Review: what will be written, by key, and the bundle.
      await view.press(() => view.mockInput.pressEnter());
      expect(rowOf(view, 'brew.formulas')).toContain('git, ripgrep');
      expect(view.captureCharFrame()).toContain('Installs cli-essentials in the Update window,');

      await wizardSteps(view, 1);
      // The summary counts each tracked and each installed package.
      expect(view.captureCharFrame()).toContain('Tracked: 8 packages');
      expect(view.captureCharFrame()).toContain('Installed: 7 packages');
      expect(view.captureCharFrame()).not.toContain('Set up macup');
      const applist = await view.applist();
      expect(applist).toContain('- ripgrep');
      expect(applist).toContain('- cli-essentials');
      // The Update window closes onto the ALL tab, with the new tracked rows.
      await view.pressEscape();
      expect(view.captureCharFrame()).toContain('Showing from all plugins');
      expect(view.captureCharFrame()).toContain('ripgrep');
    } finally {
      await view.dispose();
    }
  });

  // Catches esc that scans again or drops what the scan found.
  it('goes back a step on esc and keeps what the scan found', async () => {
    const view = await renderDashboard(100, 30, FIRST_RUN);
    try {
      await wizardSteps(view, 3);
      await view.pressEscape();
      expect(view.captureCharFrame()).toContain('Set up macup 3 / 5  Scan');
      expect(rowOf(view, 'packages in brew.formulas')).toContain('● brew');
    } finally {
      await view.dispose();
    }
  });

  // Catches a q that skips without asking, a no that leaves the wizard, and a
  // yes that writes no applist, so the wizard opens again next time.
  it.each([
    ['n', 'Set up macup 1 / 5  Welcome', undefined],
    ['y', 'Showing from all plugins', 'version: 1\n'],
  ])('asks before it skips, and on %s shows %s', async (answer, shows, written) => {
    const view = await renderDashboard(100, 30, FIRST_RUN);
    try {
      await wizardSteps(view, 0);
      await pressKey(view, 'q');
      expect(view.captureCharFrame()).toContain('macup writes an empty applist at ~/applist.yaml.');
      await pressKey(view, answer);
      await view.answer();
      expect(view.captureCharFrame()).toContain(shows);
      expect(view.captureCharFrame()).not.toContain('Skip setup?');
      expect(await view.applist().catch(() => undefined)).toBe(written);
    } finally {
      await view.dispose();
    }
  });
});
