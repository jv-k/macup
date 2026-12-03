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
import { GLYPHS } from '../src/ui/theme';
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
      const pill = new RegExp(`${GLYPHS.pillLeft} ([A-Z]+)`);
      const selected = () => view.captureCharFrame().match(pill)?.[1];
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

  it('draws the selected tab as a pill whose caps meet its fill, and the others muted', async () => {
    const view = await renderDashboard(80, 24);
    try {
      const [left, body, right] = view.styleOf(`${GLYPHS.pillLeft} ALL 5 ◐ ${GLYPHS.pillRight}`);
      // Monokai's selected pill: xterm colour 204 under near-black text, with
      // no inverse for a terminal to draw its own way (#341's review).
      expect(body).toEqual({
        text: ' ALL 5 ◐ ',
        fg: '#262626',
        bg: '#ff5f87',
        attributes: TextAttributes.BOLD,
      });
      expect([left?.fg, right?.fg]).toEqual([body?.bg, body?.bg]);
      // An unselected tab's label and badge are both Monokai's comment colour.
      expect(view.styleOf('BREW 3').map((run) => run.fg)).toEqual(['#75715e']);
    } finally {
      await view.dispose();
    }
  });

  it("inverts the terminal's own colours for the pill in the mono theme", async () => {
    const view = await renderDashboard(80, 24, { theme: 'mono' });
    try {
      expect(view.styleOf(' ALL 5 ◐ ').map((run) => run.attributes)).toEqual([
        TextAttributes.INVERSE | TextAttributes.BOLD,
      ]);
    } finally {
      await view.dispose();
    }
  });

  it('draws a square pill as wide as a round one, so no tab moves', async () => {
    const bar = async (roundPills: boolean) => {
      const view = await renderDashboard(140, 30, { roundPills });
      try {
        return view.captureCharFrame().split('\n')[1] as string;
      } finally {
        await view.dispose();
      }
    };
    const round = (await bar(true)).replace(GLYPHS.pillLeft, ' ').replace(GLYPHS.pillRight, ' ');
    expect(await bar(false)).toBe(round);
  });
});
