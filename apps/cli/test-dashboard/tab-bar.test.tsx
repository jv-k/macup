// The dashboard's tab bar (ADR 0064, #260, #445): an ALL tab, one tab for each
// backend and a bundles tab, in capitals, the window buttons at its right end
// where it has room for them (#446), the open one in the accent colour and
// underlined, and Tab, Shift-Tab and 1 to 9 moving between them. Frames at five
// terminal sizes show the size rule reach the bar: every marked tab, then a
// window around the open tab with the hidden tabs counted at each end, then no
// markers. They show the cards' spacing too: one cell of padding inside each
// card, and a blank row between cards where the height allows it.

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

  it('moves the open tab with Tab and back with Shift-Tab, wrapping at the ends', async () => {
    const view = await renderDashboard(140, 30);
    try {
      // Escape closes the loading card, which holds the keys while it shows (#446).
      await view.pressEscape();
      expect(openTab(view)).toBe('ALL');

      await act(async () => view.mockInput.pressTab());
      await view.renderOnce();
      expect(openTab(view)).toBe('BREW');

      await act(async () => {
        view.mockInput.pressTab({ shift: true });
        view.mockInput.pressTab({ shift: true });
      });
      await view.renderOnce();
      expect(openTab(view)).toBe('BUNDLES');
    } finally {
      await view.dispose();
    }
  });

  it('draws the open tab in the accent colour and underlined, the others muted, and each marker in its colour', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      // Monokai Modern's accent and comment colours, and its warning colour on
      // brew's update count, on its own background (#446).
      expect(view.styleOf('ALL')).toEqual([
        {
          text: 'ALL',
          fg: '#ffd866',
          bg: '#2d2a2e',
          attributes: TextAttributes.BOLD | TextAttributes.UNDERLINE,
        },
      ]);
      expect(view.styleOf('BREW').map((run) => run.fg)).toEqual(['#939293']);
      expect(view.styleOf(`${GLYPHS.down}1`).map((run) => run.fg)).toEqual(['#fc9867']);
    } finally {
      await view.dispose();
    }
  });

  it('opens a tab by its place on 1 to 9, and counts the tabs hidden at each end', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      const bar = () => view.captureCharFrame().split('\n')[0] as string;
      expect(bar()).toMatch(/ 4› +Doctor +$/);

      await act(async () => view.mockInput.pressKey('9'));
      await view.renderOnce();
      expect(openTab(view)).toBe('XCODE');
      // The count of plugins opens the bar, only its number under 100 columns.
      expect(bar()).toMatch(/^ {2}9 {2}‹3 PNPM /);
    } finally {
      await view.dispose();
    }
  });
});

/** The tab the bar draws underlined: the open one. */
function openTab(view: Awaited<ReturnType<typeof renderDashboard>>): string | undefined {
  const bar = view.captureCharFrame().split('\n')[0] as string;
  return bar
    .trim()
    .split(/\s{2,}/)
    .map((tab) => tab.split(' ')[0] as string)
    .find(
      (label) =>
        /^[A-Z]+$/.test(label) &&
        (view.styleOf(label)[0]?.attributes ?? 0) & TextAttributes.UNDERLINE,
    );
}
