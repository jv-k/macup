// The dashboard's tab bar (ADR 0064, #260): an ALL tab, one tab for each
// backend and a doctor tab, unselected tabs in capitals, the selected one a
// pill, and Tab moving between them. Frames at five terminal sizes show the
// size rule reach the bar: every badged tab, then a window around the selected
// tab, then no badges. They show the named spacing too: one cell of padding
// inside each panel, and a blank row above the detail strip where the height
// allows it.

import { describe, expect, it } from 'bun:test';
import { TextAttributes } from '@opentui/core';
import { act } from 'react';
import { renderDashboard } from './harness';

describe('tab bar', () => {
  it.each([
    ['wide', 140, 30],
    ['large', 120, 40],
    ['standard', 80, 24],
    ['narrow', 22, 12],
    // A full table, so the blank row above the detail strip shows.
    ['short', 120, 14],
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

  it('draws the selected tab as a bold inverted pill in the selection colour', async () => {
    const view = await renderDashboard(80, 24);
    try {
      // Monokai's selection colour, xterm colour 204.
      expect(view.styleOf('ALL 5 ◐')).toEqual([
        {
          text: 'ALL 5 ◐',
          fg: '#ff5f87',
          bg: '#ff5f87',
          attributes: TextAttributes.INVERSE | TextAttributes.BOLD,
        },
      ]);
    } finally {
      await view.dispose();
    }
  });
});
