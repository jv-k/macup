// The Selected card's divider (#560): a rule between the card's top row and
// the rows under it, joined to the border with ├ and ┤ in the border's
// colour. A package tab's card, its "Nothing selected" state and the bundles
// tab's card all draw it, and at 80x24 the card shows whole, the divider's
// row counted, with the hint bar still the frame's last row.

import { describe, expect, it } from 'bun:test';
import {
  BREW_ONLY,
  BUNDLED,
  type RenderOptions,
  TAB,
  type View,
  openTab,
  renderDashboard,
  tabTo,
} from './harness';

describe('the Selected card', () => {
  it.each<{
    card: string;
    options: RenderOptions;
    steps: (view: View) => Promise<void>;
    above: string;
    below: string;
    lines: number;
  }>([
    {
      card: 'a package tab',
      options: {},
      steps: (view) => view.answer(),
      above: 'git  2.40.0 → 2.43.0',
      below: 'TRACKED',
      lines: 2,
    },
    {
      card: 'nothing selected',
      options: { applist: BREW_ONLY },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.npm);
      },
      above: 'Nothing selected',
      below: 'The package at the cursor shows here.',
      lines: 2,
    },
    {
      card: 'the bundles tab',
      options: BUNDLED,
      steps: async (view) => {
        await openTab(view, TAB.bundles);
        await view.answer();
      },
      above: 'base',
      below: '~/config/macup/bundles/base.yaml',
      lines: 3,
    },
  ])('on $card draws the divider under its top row, joined to the border', async (scene) => {
    const view = await renderDashboard(80, 24, scene.options);
    try {
      await scene.steps(view);
      const frame = view.captureCharFrame().trimEnd().split('\n');
      const top = frame.findIndex((l) => l.includes('╭─ Selected'));
      expect(top).toBeGreaterThan(0);
      const edge = frame[top] ?? '';
      const left = edge.indexOf('╭');
      const right = edge.indexOf('╮');
      // The top row, the divider across the card's whole width, then the rest.
      expect(frame[top + 1]).toContain(scene.above);
      expect(frame[top + 2]).toBe(
        `${edge.slice(0, left)}├${'─'.repeat(right - left - 1)}┤${edge.slice(right + 1)}`,
      );
      expect(frame[top + 3]).toContain(scene.below);
      // The card whole: its bottom edge under its lines, and the hint bar under that.
      const bottom = top + 1 + scene.lines + 1;
      expect(frame[bottom]?.[left]).toBe('╰');
      expect(frame[frame.length - 1]).toContain('SHORTCUTS');
      // Both joins in the border's colour, which its title takes too.
      const border = view.styleOf(' Selected ')[0]?.fg;
      expect(view.styleOf('├')[0]?.fg).toBe(border);
      expect(view.styleOf('┤')[0]?.fg).toBe(border);
    } finally {
      await view.dispose();
    }
  });
});
