// The top bar (layout H, ADR 0100): the breadcrumb, `MACUP › 9 PLUGINS ›
// ALL` or `MACUP › N BUNDLES`, then Shortcuts, Refresh, Doctor, System,
// Help, About and the close button, each with round ends where the theme's
// pills are round and square ends elsewhere.

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import { type View, gesture, locate, pressAlt, renderDashboard } from './harness';

/** The top bar's row. */
const bar = (view: View): string => view.captureCharFrame().split('\n')[0] as string;

/** The screen's last row, where the shortcuts bar sits. */
const bottom = (view: View): string => view.captureCharFrame().split('\n').at(-2) as string;

/** Where each of `words` starts in `line`, in order, or -1 for one out of order. */
const order = (line: string, words: readonly string[]): number[] => {
  let from = 0;
  return words.map((word) => {
    const at = line.indexOf(word, from);
    from = at < 0 ? from : at + word.length;
    return at;
  });
};

describe('top bar', () => {
  // Catches a breadcrumb that misses a crumb, buttons out of the owner's
  // order, an Info button left in the bar, and a breadcrumb that does not
  // follow the open tab to BUNDLES, or one that counts 0 bundles while the read runs.
  it('draws the breadcrumb, then the buttons in their order, in a wide terminal', async () => {
    const view = await renderDashboard(200, 30);
    try {
      await view.answer();
      const buttons = ['Shortcuts', 'Refresh', 'Doctor', 'System', 'Help', 'About', GLYPHS.close];
      expect(order(bar(view), [' MACUP ', ' 9 PLUGINS ', ' ALL ', ...buttons])).not.toContain(-1);
      expect(bar(view)).not.toContain('Info');
      // Monokai Modern's background on its yellow, then the arrow into the muted crumb.
      expect(view.styleOf(' MACUP ')[0]?.bg).toBe('#ffd866');

      await pressAlt(view, 'b');
      // The crumb counts every bundle read, once the read lands.
      expect(bar(view)).toMatch(/ MACUP . BUNDLES /);
      await view.answer();
      expect(bar(view)).toMatch(/ MACUP . [1-9]\d* BUNDLES /);
    } finally {
      await view.dispose();
    }
  });

  // Catches a button cut by the screen's right edge, and a bar that drops
  // the close button before the others.
  it.each([80, 60])(
    'keeps every button whole at %i columns, the close button last',
    async (width) => {
      const view = await renderDashboard(width, 24);
      try {
        await view.answer();
        const line = bar(view).trimEnd();
        const opens = [...line].filter((c) => c === GLYPHS.pillLeft).length;
        expect(opens).toBeGreaterThan(0);
        expect([...line].filter((c) => c === GLYPHS.pillRight).length).toBe(opens);
        expect(line.endsWith(`${GLYPHS.close} ${GLYPHS.pillRight}`)).toBe(true);
      } finally {
        await view.dispose();
      }
    },
  );

  // Catches a round end where the terminal or the theme cannot draw one, and
  // a square end narrower than the round one, so the bar shifts.
  it.each([
    { case: 'square pill ends', options: { roundPills: false } },
    { case: 'the mono theme', options: { theme: 'mono' as const } },
  ])('draws every button with square ends, the same width, under $case', async ({ options }) => {
    const bars = await Promise.all(
      [{}, options].map(async (o) => {
        const view = await renderDashboard(200, 30, o);
        try {
          await view.answer();
          return bar(view);
        } finally {
          await view.dispose();
        }
      }),
    );
    const [round, square] = bars as [string, string];
    for (const glyph of [GLYPHS.pillLeft, GLYPHS.pillRight, GLYPHS.pillPoint])
      expect(square).not.toContain(glyph);
    expect(square.indexOf('Doctor')).toBe(round.indexOf('Doctor'));
  });

  // Catches a Shortcuts button that keeps the bar shown when off, or hides
  // it while Alt is held.
  it('hides the shortcuts bar while Shortcuts is off, except while Alt is held', async () => {
    const view = await renderDashboard(140, 30, { kitty: true });
    try {
      await view.answer();
      expect(bottom(view)).toContain('SHORTCUTS');
      const shortcuts = locate(view, 'Shortcuts');
      await gesture(view, (m) => m.click(shortcuts.x, shortcuts.y));
      expect(bottom(view)).not.toContain('SHORTCUTS');
      await view.alt(true);
      expect(bottom(view)).toContain('SHORTCUTS');
      await view.alt(false);
      await gesture(view, (m) => m.click(shortcuts.x, shortcuts.y));
      expect(bottom(view)).toContain('SHORTCUTS');
    } finally {
      await view.dispose();
    }
  });

  // Catches a close button that takes no click.
  it('quits on a click on the close button', async () => {
    const view = await renderDashboard(140, 30);
    try {
      await view.answer();
      const close = locate(view, GLYPHS.close);
      await gesture(view, (m) => m.click(close.x, close.y));
      expect(view.quits).toEqual([1]);
    } finally {
      await view.dispose();
    }
  });
});
