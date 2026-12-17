// The top bar (layout H, ADR 0100): the breadcrumb, `MACUP › 9 PLUGINS`
// or `MACUP › N BUNDLES`, then Shortcuts, Refresh, Doctor, System,
// Help, About and the close button, each with round ends where the theme's
// pills are round and square ends elsewhere.

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import {
  TAB,
  type View,
  gesture,
  locate,
  openTab,
  pressAlt,
  pressKey,
  renderDashboard,
  shownTab,
  toggleShortcuts,
} from './harness';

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

/** Each way to quit: the close button, and the keys the Key map gives the quit action. */
const QUITS: readonly {
  readonly how: string;
  readonly quit: (view: View) => Promise<void>;
  readonly overWindow: boolean;
}[] = [
  {
    how: 'a click on the close button',
    quit: async (view) => {
      const close = locate(view, GLYPHS.close);
      await gesture(view, (m) => m.click(close.x, close.y));
    },
    overWindow: false,
  },
  { how: 'alt+q', quit: (view) => pressAlt(view, 'q'), overWindow: false },
  {
    how: 'ctrl+c over the run window',
    quit: (view) => view.press(() => view.mockInput.pressKey('c', { ctrl: true })),
    overWindow: true,
  },
];

describe('top bar', () => {
  // Catches a breadcrumb that misses a crumb, buttons out of the owner's
  // order, an Info button left in the bar, and a breadcrumb that does not
  // follow the open tab to BUNDLES, or one that counts 0 bundles while the read runs.
  it('draws the breadcrumb, then the buttons in their order, in a wide terminal', async () => {
    const view = await renderDashboard(200, 30);
    try {
      await view.answer();
      const buttons = ['Shortcuts', 'Refresh', 'Doctor', 'System', 'Help', 'About', GLYPHS.close];
      expect(order(bar(view), [' MACUP ', ' 9 PLUGINS ', ...buttons])).not.toContain(-1);
      expect(bar(view)).not.toContain('Info');
      // The folder tab names the plugin, so the breadcrumb stops at the count.
      expect(bar(view)).not.toContain(' ALL ');
      expect(shownTab(view)).toMatch(/^ALL/);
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

  // Catches a bar that keeps a row of its own while Shortcuts is off, that
  // shows without Alt, or that moves a row of the screen when it shows.
  it('draws the shortcuts bar over the Actions row while Alt is held, and moves no other row', async () => {
    const view = await renderDashboard(140, 30, { kitty: true });
    try {
      await view.answer();
      const up = view.captureCharFrame().split('\n');
      expect(bottom(view)).toContain('Rescan');
      expect(bottom(view)).not.toContain('SHORTCUTS');
      await view.alt(true);
      const held = view.captureCharFrame().split('\n');
      expect(bottom(view)).toContain('SHORTCUTS');
      // Alt puts keys in the tabs and the Display row, but every border from
      // the package card's top edge to the bottom row stays where it was.
      const borders = (lines: readonly string[]) =>
        lines.slice(4, -2).map((line) => line.replace(/[^│─╭╮╰╯]/gu, ' '));
      expect(borders(held)).toEqual(borders(up));
      await view.alt(false);
      expect(view.captureCharFrame().split('\n')).toEqual(up);
    } finally {
      await view.dispose();
    }
  });

  // Catches a bar that a window reaching the bottom row hides while Alt is
  // held, as Doctor does on the standard terminal.
  it('draws the shortcuts bar over a window that reaches the bottom row while Alt is held', async () => {
    const view = await renderDashboard(80, 24, { kitty: true });
    try {
      await view.answer();
      await pressAlt(view, 'D');
      await view.answer();
      await view.alt(true);
      expect(bottom(view)).toContain('esc Close');
    } finally {
      await view.dispose();
    }
  });

  // Catches a default that ignores the terminal: a held Alt shows the bar
  // only over the kitty protocol, so elsewhere Shortcuts starts on and gives
  // the bar its own row under the Actions row, and the hint never asks for
  // Alt there, even once a press turns Shortcuts off.
  it.each([
    { kitty: false, presses: 0, last: 'SHORTCUTS', hint: false },
    { kitty: false, presses: 1, last: 'Rescan', hint: false },
    { kitty: true, presses: 0, last: 'Rescan', hint: true },
  ])(
    'starts Shortcuts by the terminal (kitty protocol: $kitty, presses: $presses)',
    async ({ kitty, presses, last, hint }) => {
      const view = await renderDashboard(140, 30, { kitty });
      try {
        await view.answer();
        for (let press = 0; press < presses; press += 1) await toggleShortcuts(view);
        expect(bottom(view)).toContain(last);
        expect(view.captureCharFrame().includes('Hint: hold down alt')).toBe(hint);
        // With Shortcuts on, the bar has its own row under the Actions row.
        if (last === 'SHORTCUTS')
          expect(view.captureCharFrame().split('\n').at(-3)).toContain('Rescan');
      } finally {
        await view.dispose();
      }
    },
  );

  // Catches a capabilities report that undoes the person's own choice, made
  // before the terminal's first report came.
  it('keeps a press of Shortcuts when the terminal reports the kitty protocol later', async () => {
    const view = await renderDashboard(140, 30);
    try {
      await view.answer();
      // Off, then on again: the person chose on.
      await toggleShortcuts(view);
      await toggleShortcuts(view);
      await view.report({ kitty_keyboard: true });
      expect(bottom(view)).toContain('SHORTCUTS');
    } finally {
      await view.dispose();
    }
  });

  // Catches a close button that takes no click, and a quitting key that asks
  // with nothing to ask about. Bare q quits from a menu or a dialog, and the
  // Actions menu opens only while no verb runs.
  it.each([
    ...QUITS,
    {
      how: 'q in the Actions menu',
      quit: async (view: View) => {
        await view.press(() => view.mockInput.pressEnter());
        await pressKey(view, 'q');
      },
    },
  ])('quits at once on $how while no verb runs', async ({ quit }) => {
    const view = await renderDashboard(140, 30);
    try {
      await view.answer();
      await quit(view);
      expect(view.quits).toEqual([1]);
    } finally {
      await view.dispose();
    }
  });

  // Catches a close button or a quitting key that quits in the middle of a
  // verb without asking, a question with the focus on Quit, one that a
  // window on top hides from the keys, and a question, or its keys, that
  // stays once the verb ends.
  it.each(QUITS)('asks before it quits on $how while a verb runs', async ({ quit, overWindow }) => {
    const view = await renderDashboard(140, 30);
    try {
      await openTab(view, TAB.npm);
      await view.answer();
      view.hold();
      await pressAlt(view, 'u');
      if (!overWindow) await view.pressEscape();
      await quit(view);
      expect(view.quits).toEqual([]);
      expect(view.captureCharFrame()).toContain('Quit while updating?');
      if (overWindow) {
        // The question's backdrop covers the window under it, so a click on
        // that window's close button answers Cancel and leaves the window open.
        const lines = view.captureCharFrame().split('\n');
        const y = lines.findIndex((line, row) => row > 0 && line.includes(GLYPHS.close));
        const x = (lines[y] as string).indexOf(GLYPHS.close);
        await gesture(view, (m) => m.click(x, y));
        expect(view.captureCharFrame()).not.toContain('Quit while updating?');
        expect(view.captureCharFrame().split('\n')[y]).toContain(GLYPHS.close);
        await quit(view);
      }
      // The focus is on Cancel, so enter keeps the Dashboard open.
      await view.press(() => view.mockInput.pressEnter());
      expect(view.captureCharFrame()).not.toContain('Quit while updating?');
      expect(view.quits).toEqual([]);
      await quit(view);
      expect(view.captureCharFrame()).toContain('Quit while updating?');
      // Once the verb ends, the question and its keys go: y no longer quits.
      await view.answer();
      expect(view.captureCharFrame()).not.toContain('Quit while updating?');
      await pressKey(view, 'y');
      expect(view.quits).toEqual([]);
      await quit(view);
      expect(view.quits).toEqual([1]);
    } finally {
      await view.dispose();
    }
  });
});
