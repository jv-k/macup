// The first-run wizard over the Dashboard (#673, ADR 0096): each step as it
// draws, going back with esc, and leaving with q or the `✕` in its top edge. The steps' rules are tested
// as data in test/unit/dashboard/wizard.test.ts; here is what a person sees
// and what lands in the applist.

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import {
  FIRST_RUN,
  NO_SYSTEM_UPDATES,
  type RenderOptions,
  SETUP,
  type View,
  gesture,
  pressKey,
  renderDashboard,
  wizardSteps,
} from './harness';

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
      expect(rowOf(view, 'Applist')).toContain('Applist  ~/applist.yaml');

      // Plugins: the available ones ticked, an unavailable one greyed with its reason.
      await wizardSteps(view, 1);
      expect(rowOf(view, 'Homebrew')).toContain('● brew');
      expect(rowOf(view, 'appstore')).toContain('needs mas: brew install mas');
      expect(rowOf(view, 'appstore')).not.toContain('●');
      expect(view.styleOf('needs mas: brew install mas')[0]?.fg).toBe(
        view.styleOf('Homebrew')[0]?.fg,
      );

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
      expect(view.captureCharFrame()).toContain('Bundles  cli-essentials');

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
      expect(view.captureCharFrame().split('\n')[0]).toContain(' ALL ');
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

  // Catches a q or a click on the `✕` that skips without asking, a no that
  // leaves the wizard, and a yes that writes no applist, so the wizard opens
  // again next time.
  it.each([
    ['q', 'n', 'Set up macup 1 / 5  Welcome', undefined],
    [GLYPHS.close, 'y', 'All installed', 'version: 1\n'],
  ])('asks before it skips on %s, and on %s shows %s', async (ask, answer, shows, written) => {
    const view = await renderDashboard(100, 30, FIRST_RUN);
    try {
      await wizardSteps(view, 0);
      if (ask === 'q') await pressKey(view, 'q');
      else {
        const close = rowOf(view, 'Set up macup');
        const y = view.captureCharFrame().split('\n').indexOf(close);
        await gesture(view, (m) => m.click(close.indexOf(GLYPHS.close), y));
      }
      expect(view.captureCharFrame()).toContain('Skip setup?');
      await pressKey(view, answer);
      await view.answer();
      expect(view.captureCharFrame()).toContain(shows);
      expect(view.captureCharFrame()).not.toContain('Skip setup?');
      expect(await view.applist().catch(() => undefined)).toBe(written);
    } finally {
      await view.dispose();
    }
  });

  // #740. Catches a line that is missing from its place, or one cut before
  // its command at 80x24, the smallest size the gallery draws.
  it.each<[string, RenderOptions, (view: View) => Promise<void>, readonly string[]]>([
    [
      'the Scan step',
      FIRST_RUN,
      (view) => wizardSteps(view, 2),
      ['Dependencies are left out. Track one with macup brew track <name>.'],
    ],
    [
      'the skip question',
      FIRST_RUN,
      async (view) => {
        await wizardSteps(view, 0);
        await pressKey(view, 'q');
      },
      ['Run macup setup to open it again.'],
    ],
    [
      'the empty ALL tab after a skip',
      { ...FIRST_RUN, fixtures: [...(FIRST_RUN.fixtures ?? []), ...NO_SYSTEM_UPDATES] },
      async (view) => {
        await wizardSteps(view, 0);
        await pressKey(view, 'q');
        await pressKey(view, 'y');
        await view.answer();
      },
      ['NOTHING TRACKED', 'Run macup setup', 'alt+a'],
    ],
    [
      'the Review step',
      FIRST_RUN,
      (view) => wizardSteps(view, 4),
      ['Next', 'eval "$(macup init zsh)"', 'macup schedule install', 'macup install-completions'],
    ],
  ])('names the way on in %s, each command whole at 80x24', async (_, options, steps, lines) => {
    const view = await renderDashboard(80, 24, options);
    try {
      await steps(view);
      for (const line of lines) expect(rowOf(view, line)).toContain(line);
    } finally {
      await view.dispose();
    }
  });

  // Catches a dependency note that stays after the person rejects Homebrew's list.
  it('drops the dependency note when Homebrew’s list is rejected', async () => {
    const view = await renderDashboard(80, 24, FIRST_RUN);
    try {
      await wizardSteps(view, 2);
      await pressKey(view, ' ');
      expect(view.captureCharFrame()).not.toContain('Dependencies are left out');
    } finally {
      await view.dispose();
    }
  });

  // #674. Catches a `macup setup` whose skip writes over the applist on disk.
  it('opens over the applist on disk for macup setup, and a skip leaves it as it is', async () => {
    const view = await renderDashboard(100, 30, SETUP);
    try {
      const before = await view.applist();
      await wizardSteps(view, 0);
      expect(view.captureCharFrame()).toContain('Set up macup 1 / 5  Welcome');
      await pressKey(view, 'q');
      expect(view.captureCharFrame()).toContain('Skip setup?');
      await pressKey(view, 'y');
      await view.answer();
      expect(view.captureCharFrame()).not.toContain('Skip setup?');
      expect(await view.applist()).toBe(before);
    } finally {
      await view.dispose();
    }
  });
});
