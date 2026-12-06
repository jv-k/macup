// The dashboard's verbs (ADR 0064, #263): an update opens the Update window
// with its output (#446), and the cursor follows the package it is changing,
// onto the ALL tab when the open tab does not hold it.

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import { renderDashboard } from './harness';

type View = Awaited<ReturnType<typeof renderDashboard>>;

function press(view: View, key: 'up' | 'down' | 'space' | 'tab' | 'shift+tab'): void {
  if (key === 'up' || key === 'down') view.mockInput.pressArrow(key);
  else if (key === 'space') view.mockInput.pressKey(' ');
  else view.mockInput.pressTab({ shift: key === 'shift+tab' });
}

/** The tabs in bar order: ALL, then the backends, so NPM is two to the right. */
const NPM_TAB = 2;

describe('verbs', () => {
  it('opens the Update window with the output of the update it runs', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      await view.press(() => {
        for (let i = 0; i < NPM_TAB; i++) view.mockInput.pressTab();
      });
      await view.press(() => view.mockInput.pressKey('u'));
      await view.answer();
      expect(view.captureCharFrame()).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  it.each([
    [
      'to its row on the open tab',
      // Mark typescript, the fourth row of the ALL tab, and go back to the first.
      ['down', 'down', 'down', 'space', 'up', 'up', 'up'],
    ],
    [
      'onto the ALL tab when the open tab does not hold it',
      // Mark typescript on the NPM tab, then open the BREW tab.
      ['tab', 'tab', 'space', 'shift+tab'],
    ],
  ] as const)('moves the cursor %s', async (_case, keys) => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      // One key a frame, as a person types them.
      for (const key of keys) await view.press(() => press(view, key));
      // The verb waits behind the gate, so the frame is taken while it runs.
      view.hold();
      await view.press(() => view.mockInput.pressKey('u'));
      // Escape closes the Update window over the table while the update runs.
      await view.pressEscape();
      const frame = view.captureCharFrame();
      const cursorRow = frame.split('\n').find((line) => line.includes(GLYPHS.cursor));

      expect(frame).toContain('Showing from all plugins');
      expect(cursorRow).toContain('typescript');
      expect(cursorRow).toContain('Updating');
      await view.answer();
    } finally {
      await view.dispose();
    }
  });
});
