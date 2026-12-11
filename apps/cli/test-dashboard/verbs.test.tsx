// The dashboard's verbs (ADR 0064, #263): an update opens the Update window
// with its output (#446), an update of two or more marked rows asks first and
// lists them in the window, and the cursor follows the package it is
// changing, onto the ALL tab when the open tab does not hold it.

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import { pressAlt, renderDashboard } from './harness';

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
      await pressAlt(view, 'u');
      await view.answer();
      expect(view.captureCharFrame()).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  // Catches an Update of marked rows that starts without asking, a dialog
  // that leaves a package out, a Cancel that still runs, and a window that
  // does not list what it is updating (#718 follow-up).
  it('asks before it updates two marked rows, and lists them at the top of the Update window', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      // Mark git, the first row of the ALL tab, and typescript, the fourth.
      for (const key of ['space', 'down', 'down', 'space'] as const)
        await view.press(() => press(view, key));

      await pressAlt(view, 'u');
      let frame = view.captureCharFrame();
      expect(frame).toContain('─ Update ─');
      expect(frame).toContain('Update 2 selected packages?');
      expect(frame).toMatch(/git +brew +2\.40\.0 → 2\.43\.0/);
      expect(frame).toMatch(/typescript +npm +5\.3\.3 → 5\.4\.0/);
      await view.pressEscape();
      expect(view.captureCharFrame()).not.toContain('─ Updating');

      // The marks stay after Cancel, so alt+u asks again, and y runs it.
      await pressAlt(view, 'u');
      view.hold();
      await view.press(() => view.mockInput.pressKey('y'));
      frame = view.captureCharFrame();
      expect(frame).toContain('─ Updating 2 packages ─');
      const queue = frame.split('\n').filter((line) => /[○●◐◓◑◒✔] (git|typescript) /.test(line));
      expect(queue).toHaveLength(2);
      await view.answer();
      expect(view.captureCharFrame()).toContain('─ Update finished ─');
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
      await pressAlt(view, 'u');
      // Escape closes the Update window over the table while the update runs.
      await view.pressEscape();
      const frame = view.captureCharFrame();
      const cursorRow = frame.split('\n').find((line) => line.includes(GLYPHS.cursor));

      expect(frame).toContain('All installed');
      expect(cursorRow).toContain('typescript');
      expect(cursorRow).toContain('Updating');
      await view.answer();
    } finally {
      await view.dispose();
    }
  });
});
