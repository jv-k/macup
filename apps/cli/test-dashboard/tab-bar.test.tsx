// The dashboard's tab bar (ADR 0064, #260): an ALL tab, one tab for each
// backend and a doctor tab, unselected tabs in capitals, the selected one a
// pill, and Tab moving between them. Frames at three terminal sizes show the
// size rule reach the bar: every badged tab, then a window around the selected
// tab, then no badges.

import { describe, expect, it } from 'bun:test';
import { act } from 'react';
import { renderDashboard } from './harness';

describe('tab bar', () => {
  it.each([
    ['wide', 140, 30],
    ['standard', 80, 24],
    ['narrow', 22, 12],
  ])('draws the bar in a %s terminal (%ix%i)', async (_name, width, height) => {
    const view = await renderDashboard(width, height);
    try {
      expect(view.captureCharFrame()).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  it('moves the pill with Tab and back with Shift-Tab, wrapping at the ends', async () => {
    const view = await renderDashboard(140, 30);
    try {
      const selected = () => view.captureCharFrame().match(/([A-Z]+)/)?.[1];
      expect(selected()).toBe('ALL');

      await act(async () => view.mockInput.pressTab());
      await view.renderOnce();
      expect(selected()).toBe('BREW');

      await act(async () => {
        view.mockInput.pressTab({ shift: true });
        view.mockInput.pressTab({ shift: true });
      });
      await view.renderOnce();
      expect(selected()).toBe('DOCTOR');
    } finally {
      await view.dispose();
    }
  });
});
