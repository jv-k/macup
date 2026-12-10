// The folder tabs (layout H, ADR 0100): an ALL tab and one tab for each
// backend on the left, `+ BUNDLES` on its own at the right end and INFO after
// it, drawn in box-drawing characters over the package card, whose top edge
// opens under the open tab. Frames at five terminal sizes show the size rule
// reach the tabs: every marked tab, then the tabs that fit around the open
// one with the hidden ones counted at each end, then no markers.

import { describe, expect, it } from 'bun:test';
import { TextAttributes } from '@opentui/core';
import { act } from 'react';
import { GLYPHS } from '../src/ui/theme';
import {
  BUNDLED,
  TAB,
  type View,
  gesture,
  locate,
  openTab as openTabAt,
  pressAlt,
  renderDashboard,
  typeText,
} from './harness';

/** The rows of the folder tabs: their labels, then the package card's top edge. */
const LABELS_ROW = 2;
const EDGE_ROW = 3;

/** The tab the package card's top edge opens under. */
function openTab(view: View): string {
  const lines = view.captureCharFrame().split('\n');
  const edge = lines[EDGE_ROW] as string;
  const from = edge.indexOf(GLYPHS.cornerBottomRight);
  const to = edge.indexOf(GLYPHS.cornerBottomLeft, from);
  return (lines[LABELS_ROW] as string)
    .slice(from + 1, to)
    .replace(/[│◐✔]|↓\d+/g, '')
    .trim();
}

/** The labels row of the folder tabs. */
const labels = (view: View): string => view.captureCharFrame().split('\n')[LABELS_ROW] as string;

describe('folder tabs', () => {
  it.each([
    ['wide', 140, 30],
    ['large', 120, 40],
    ['standard', 80, 24],
    ['narrow', 22, 12],
    // The shortest that keeps the Selected card, its divider's row counted (#560).
    ['short', 120, 17],
  ])('draws the tabs in a %s terminal (%ix%i)', async (_name, width, height) => {
    const view = await renderDashboard(width, height);
    try {
      expect(view.captureCharFrame()).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  // Catches an edge that opens under a tab other than the open one, and Tab
  // or Shift-Tab that stop at the ends.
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
      expect(openTab(view)).toBe('+ BUNDLES');
    } finally {
      await view.dispose();
    }
  });

  // Catches an open tab that reads like the others, and a marker out of its colour.
  it('draws the open tab in the accent colour and bold, the others muted, and each marker in its colour', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      // Monokai Modern's accent and comment colours, and its warning colour on
      // brew's update count, on its own background.
      // The breadcrumb names ALL too, so the tab is found with its marker.
      expect(view.styleOf(`ALL ${GLYPHS.down}5`)[0]).toEqual({
        text: 'ALL',
        fg: '#ffd866',
        bg: '#2d2a2e',
        attributes: TextAttributes.BOLD,
      });
      expect(view.styleOf('BREW').map((run) => run.fg)).toEqual(['#939293']);
      expect(view.styleOf(`${GLYPHS.down}1`).map((run) => run.fg)).toEqual(['#fc9867']);
    } finally {
      await view.dispose();
    }
  });

  // Catches a tab out of reach of its key, Alt with b that opens a tab other
  // than BUNDLES, and counts that miss the hidden tabs.
  it('opens a tab on Alt with its place or with b, and counts the tabs hidden at each end', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      expect(labels(view)).toMatch(/│ 5› +│ \+ BUNDLES │/);

      await pressAlt(view, '9');
      expect(openTab(view)).toBe('XCODE');
      expect(labels(view)).toMatch(/‹6 │ CARGO │/);

      await pressAlt(view, 'b');
      expect(openTab(view)).toBe('+ BUNDLES');
    } finally {
      await view.dispose();
    }
  });

  // Catches a count that opens nothing, and a tab that takes no click.
  it('scrolls the tabs on a click on a count, and opens a tab on a click', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      const after = locate(view, `5${GLYPHS.overflowRight}`);
      await gesture(view, (m) => m.click(after.x, after.y));
      expect(openTab(view)).toBe('GO');
      expect(labels(view)).toContain(`${GLYPHS.overflowLeft}5 │ GO │`);

      const xcode = locate(view, 'XCODE');
      await gesture(view, (m) => m.click(xcode.x, xcode.y));
      expect(openTab(view)).toBe('XCODE');
    } finally {
      await view.dispose();
    }
  });

  // Catches a long filter in the BUNDLES title that pushes the plugin tabs
  // into their counts, or that drops out of the edge with its end unseen.
  it('keeps the plugin tabs and the end of a 60-character filter in view on the BUNDLES tab', async () => {
    const view = await renderDashboard(120, 30, BUNDLED);
    try {
      await openTabAt(view, TAB.bundles);
      await view.answer();
      await typeText(view, `${'x'.repeat(50)}end-of-it!`);

      for (const tab of ['ALL', 'BREW', 'NPM', 'PNPM']) expect(labels(view)).toContain(`│ ${tab}`);
      expect(view.captureCharFrame().split('\n')[EDGE_ROW]).toContain('end-of-it!');
    } finally {
      await view.dispose();
    }
  });
});
