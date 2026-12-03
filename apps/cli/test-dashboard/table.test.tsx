// The dashboard's package table (ADR 0064, #261): tracked packages show at
// once from the applist while every backend is checked, each backend's rows
// fill in or fail as its check answers, and r checks every backend again.
// Frames of the table in the checking, loaded and failed states.

import { describe, expect, it } from 'bun:test';
import { renderDashboard } from './harness';

describe('package table', () => {
  it.each([
    // Before any backend answers: every tracked package, checking.
    ['checking', 0, false],
    // brew answers from its recording.
    ['loaded', 1, true],
    // pnpm has no recording, so its check fails and its row says why.
    ['failed', 3, true],
  ])('draws the table %s', async (_state, tabs, answered) => {
    const view = await renderDashboard(120, 24);
    try {
      if (answered) await view.answer();
      await view.press(() => {
        for (let i = 0; i < tabs; i++) view.mockInput.pressTab();
      });
      expect(view.captureCharFrame()).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  it('checks every backend again on r, back to checking until they answer', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      view.hold();
      await view.press(() => view.mockInput.pressKey('r'));
      expect(view.captureCharFrame()).toContain('Checking 9 of 9 backends');
      expect(view.captureCharFrame()).not.toContain('Outdated');

      await view.answer();
      expect(view.captureCharFrame()).toContain('Checked 5 backends, 5 outdated');
    } finally {
      await view.dispose();
    }
  });

  it('moves the cursor with the arrow keys, and the detail strip follows it', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      await view.press(() => view.mockInput.pressArrow('down'));
      const strip = view.captureCharFrame().split('\n').at(-6);
      expect(strip).toContain('ripgrep  14.0.0   ✔ Current');
    } finally {
      await view.dispose();
    }
  });

  it('keeps the cursor on the first row when an arrow key met an empty table', async () => {
    const view = await renderDashboard(120, 24);
    try {
      // XCODE has no applist keys, so its table is empty until its check answers.
      await view.press(() => {
        for (let i = 0; i < 8; i++) view.mockInput.pressTab();
      });
      await view.press(() => view.mockInput.pressArrow('down'));
      await view.answer();
      expect(view.captureCharFrame()).toContain('❯   Xcode');
    } finally {
      await view.dispose();
    }
  });
});
