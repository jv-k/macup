// macup's own update (ADR 0098): the top bar's orange Update macup button,
// which shows only while a newer macup is out, the dialog that asks first,
// and the run in the Update window. The copy under test is a Homebrew install
// whose check and upgrade answer from the harness's fixtures. The check's
// outcomes and the dialog's words are proved under vitest
// (`test/unit/dashboard/self-update.test.ts`), and the keys in the key map's
// suite.

import { describe, expect, it } from 'bun:test';
import { TextAttributes } from '@opentui/core';
import { GLYPHS } from '../src/ui/theme';
import {
  MACUP_VERSION,
  type RenderOptions,
  gesture,
  locate,
  pressAlt,
  pressKey,
  renderDashboard,
} from './harness';

const NEWER: RenderOptions = { macupLatest: '1.1.0' };
const BUTTON = ' Update macup ';
const QUESTION = `Update macup ${MACUP_VERSION} ${GLYPHS.arrow} 1.1.0?`;
const UPDATED = `Updated: macup ${MACUP_VERSION} ${GLYPHS.arrow} 1.1.0 with Homebrew.`;

const topBar = (view: Awaited<ReturnType<typeof renderDashboard>>): string =>
  view.captureCharFrame().split('\n')[0] as string;

describe("macup's own update", () => {
  // Catches a button that shows before the check answers, sits out of its
  // place, or is not the theme's orange.
  it('shows Update macup in the warning colour, before Shortcuts, once a newer macup is out', async () => {
    const view = await renderDashboard(200, 30, NEWER);
    try {
      expect(topBar(view)).not.toContain('Update macup');
      await view.answer();
      expect(topBar(view)).toContain(
        ` Update macup ${GLYPHS.pillRight} ${GLYPHS.pillLeft} Shortcuts `,
      );
      // Monokai Modern's background on its orange.
      expect(view.styleOf(BUTTON)).toEqual([
        { text: BUTTON, fg: '#2d2a2e', bg: '#fc9867', attributes: TextAttributes.BOLD },
      ]);
    } finally {
      await view.dispose();
    }
  });

  // Catches a button that shows though nothing newer is out.
  it.each([
    { case: 'macup is the latest version', options: { macupLatest: MACUP_VERSION } },
    { case: 'the Dashboard was given no check', options: {} },
  ])('shows no button when $case', async ({ options }) => {
    const view = await renderDashboard(200, 30, options);
    try {
      await view.answer();
      expect(topBar(view)).toContain(' Shortcuts ');
      expect(view.captureCharFrame()).not.toContain('Update macup');
    } finally {
      await view.dispose();
    }
  });

  // Catches a click that updates without asking, a run outside the Update
  // window, or a button that stays once macup is updated.
  it('asks on a click, updates in the Update window on y, then drops the button', async () => {
    const view = await renderDashboard(200, 40, NEWER);
    try {
      await view.answer();
      const button = locate(view, 'Update macup');
      await gesture(view, (m) => m.click(button.x, button.y));
      const asked = view.captureCharFrame();
      expect(asked).toContain(QUESTION);
      expect(asked).toContain('macup installs it with Homebrew.');
      expect(asked).toContain('Update to 1.1.0');

      await pressKey(view, 'y');
      await view.answer();
      const frame = view.captureCharFrame();
      expect(frame).toContain('Update finished');
      expect(frame).toContain('==> Upgrading macup');
      expect(frame).toContain(UPDATED);
      // One result, so no Summary says it again.
      expect(frame).not.toContain('Summary');

      await view.pressEscape();
      expect(view.captureCharFrame()).not.toContain('Update macup');
    } finally {
      await view.dispose();
    }
  });

  // Catches a key that does not reach the dialog, or a cancel that updates.
  it('asks on alt+M, and Escape closes the dialog with nothing run', async () => {
    const view = await renderDashboard(200, 40, NEWER);
    try {
      await view.answer();
      await pressAlt(view, 'M');
      expect(view.captureCharFrame()).toContain(QUESTION);

      await view.pressEscape();
      const frame = view.captureCharFrame();
      expect(frame).not.toContain(QUESTION);
      expect(frame).not.toContain('Update finished');
      expect(topBar(view)).toContain('Update macup');
    } finally {
      await view.dispose();
    }
  });

  // Catches a narrow bar that drops the button, shows it plain, or turns
  // every button into a bare key while four words still fit.
  it('keeps its word in the warning colour where the bar drops other buttons', async () => {
    const view = await renderDashboard(80, 30, NEWER);
    try {
      await view.answer();
      const bar = topBar(view);
      expect(bar).toContain(' Update macup ');
      expect(bar).toContain(' Doctor ');
      expect(bar).not.toContain(' Refresh ');
      expect(view.styleOf(' Update macup ')[0]).toMatchObject({ fg: '#2d2a2e', bg: '#fc9867' });
    } finally {
      await view.dispose();
    }
  });
});
