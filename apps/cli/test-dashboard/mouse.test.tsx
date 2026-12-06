// The mouse (#445): a click on a tab, a row, a half of the section control or
// a hint, the wheel over the package card, the output drawer and the bundles
// card (#543), and a drag on a scroll thumb.
// Each drives OpenTUI's mock mouse at the cells the frame draws, so it proves
// the hit testing as well as what each does. The thumb's arithmetic is proved
// under vitest (`test/unit/dashboard/scrollbar.test.ts`).

import { describe, expect, it } from 'bun:test';
import { act } from 'react';
import { GLYPHS } from '../src/ui/theme';
import { BREW_ONLY, BUNDLED, TAB, openTab, renderDashboard } from './harness';

type View = Awaited<ReturnType<typeof renderDashboard>>;

/** Run a mouse gesture, then draw the frame. */
async function gesture(view: View, run: (mouse: View['mockMouse']) => Promise<void>) {
  await act(async () => run(view.mockMouse));
  await view.renderOnce();
}

/** The cell where `text` first starts in the frame. */
function locate(view: View, text: string): { x: number; y: number } {
  const lines = view.captureCharFrame().split('\n');
  const y = lines.findIndex((line) => line.includes(text));
  if (y < 0) throw new Error(`${text} is not in the frame`);
  return { x: (lines[y] as string).indexOf(text), y };
}

/** The rows of the frame that hold `text`, top to bottom, and the row each is. */
const rowsWith = (view: View, text: string): { y: number; line: string }[] =>
  view
    .captureCharFrame()
    .split('\n')
    .flatMap((line, y) => (line.includes(text) ? [{ y, line }] : []));

/** The line the cursor is on. */
const cursorLine = (view: View): string | undefined =>
  view
    .captureCharFrame()
    .split('\n')
    .find((line) => line.includes(GLYPHS.cursor));

const names = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => `pkg-${String(i + 1).padStart(3, '0')}`);

describe('the mouse', () => {
  /** The dashboard at 120 by 40 with every check answered, on the BREW tab. */
  async function onBrew(): Promise<View> {
    const view = await renderDashboard(120, 40);
    await view.answer();
    await view.press(() => view.mockInput.pressTab());
    return view;
  }

  it('opens a tab on a click', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      const brew = locate(view, 'BREW');
      await gesture(view, (m) => m.click(brew.x, brew.y));
      expect(view.captureCharFrame()).toContain('BREW packages');
    } finally {
      await view.dispose();
    }
  });

  it('moves the cursor to a row on a click', async () => {
    const view = await onBrew();
    try {
      const ripgrep = locate(view, 'ripgrep');
      await gesture(view, (m) => m.click(ripgrep.x, ripgrep.y));
      expect(cursorLine(view)).toContain('ripgrep');
    } finally {
      await view.dispose();
    }
  });

  it('switches the section on a click on either half, each with its count', async () => {
    const view = await onBrew();
    try {
      const installed = locate(view, 'All installed');
      await gesture(view, (m) => m.click(installed.x, installed.y));
      // The counter counts every installed package, as the half says.
      expect(view.captureCharFrame()).toMatch(/All installed (\d+) [^\n]* 1 \/ \1 /);
      const tracked = locate(view, 'Tracked');
      await gesture(view, (m) => m.click(tracked.x, tracked.y));
      expect(view.captureCharFrame()).toMatch(/Tracked 3 [^\n]* 1 \/ 3 /);
    } finally {
      await view.dispose();
    }
  });

  it("runs a hint's key on a click, and closes the help on a click outside it", async () => {
    const view = await onBrew();
    try {
      const help = locate(view, '? Help');
      await gesture(view, (m) => m.click(help.x, help.y));
      // The help takes the package card, and its title says so.
      expect(view.captureCharFrame()).toContain(`${GLYPHS.rule} Help ${GLYPHS.rule}`);

      // A click in the help keeps it, and a click outside it closes it.
      const inside = locate(view, 'Navigate');
      await gesture(view, (m) => m.click(inside.x, inside.y));
      expect(view.captureCharFrame()).toContain(`${GLYPHS.rule} Help ${GLYPHS.rule}`);
      await gesture(view, (m) => m.click(118, 0));
      expect(view.captureCharFrame()).toContain('BREW packages');
    } finally {
      await view.dispose();
    }
  });

  it('scrolls the package card with the wheel and with a drag on its thumb', async () => {
    // At 120 by 24 the table holds 11 of the 300 rows.
    const view = await renderDashboard(120, 24, { applist: `npm: [${names(300).join(', ')}]\n` });
    try {
      // Escape closes the loading card, which holds the mouse as well as the keys (#446).
      await view.pressEscape();
      const row = locate(view, 'pkg-001');
      await gesture(view, (m) => m.scroll(row.x, row.y, 'down'));
      // Three rows a notch, and the cursor stays in view, past its context rows.
      let frame = view.captureCharFrame();
      expect(frame).toContain('pkg-004');
      expect(frame).not.toContain('pkg-003');
      expect(cursorLine(view)).toContain('pkg-006');

      // The thumb is one cell of the track's eleven, so each cell it moves is about 29 rows.
      const thumb = locate(view, GLYPHS.thumb);
      await gesture(view, (m) => m.drag(thumb.x, thumb.y, thumb.x, thumb.y + 3));
      frame = view.captureCharFrame();
      expect(frame).not.toContain('pkg-004');
      expect(locate(view, GLYPHS.thumb).y).toBe(thumb.y + 3);
    } finally {
      await view.dispose();
    }
  });

  // Catches an output drawer that scrolls only by key: no track on its
  // border, the wheel over it lost, or a drag on its thumb that moves nothing.
  it('draws a scroll track on the output drawer, and scrolls it with the wheel and a drag on its thumb', async () => {
    // One package, so the package card has no track of its own.
    const view = await renderDashboard(120, 24, { applist: BREW_ONLY });
    try {
      await view.pressEscape();
      const lines = Array.from({ length: 600 }, (_, i) => `Line ${i + 1}`);
      await view.press(() => view.session.sink.onUserAction(`${lines.join('\n')}\n`, 'stdout'));
      await view.press(() => view.mockInput.pressKey('o'));
      // The drawer follows the tail, so its thumb sits at the foot of its track.
      const tail = locate(view, 'Line 600');
      expect(rowsWith(view, GLYPHS.thumb).map((r) => r.y)).toEqual([tail.y]);

      // A notch up holds three rows back from the tail, over the marker.
      await gesture(view, (m) => m.scroll(tail.x, tail.y, 'up'));
      let frame = view.captureCharFrame();
      expect(frame).not.toContain('Line 600');
      expect(frame).toContain(`${GLYPHS.down} No new lines`);

      // A drag of the thumb up to the drawer's title shows the oldest line kept.
      const thumb = locate(view, GLYPHS.thumb);
      const title = locate(view, 'Output');
      await gesture(view, (m) => m.drag(thumb.x, thumb.y, thumb.x, title.y));
      frame = view.captureCharFrame();
      expect(frame).toMatch(/Line 101 /);
      expect(locate(view, GLYPHS.thumb).y).toBeLessThan(thumb.y);
    } finally {
      await view.dispose();
    }
  });

  // Catches a bundles card that scrolls only by key: no track while its
  // bundles outgrow it, or a wheel that moves the view and leaves the cursor
  // out of it.
  it('draws a scroll track on the bundles card, and scrolls it with the wheel', async () => {
    // At 120 by 16 the card shows 3 of the 7 bundles.
    const view = await renderDashboard(120, 16, BUNDLED);
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      const base = locate(view, ' base ');
      expect(rowsWith(view, GLYPHS.thumb).map((r) => r.y)).toEqual([base.y]);

      // Three rows a notch, the cursor past its context row, and the thumb at the foot.
      await gesture(view, (m) => m.scroll(base.x, base.y, 'down'));
      expect(view.captureCharFrame()).toContain('Bundles 4–6 / 7');
      expect(cursorLine(view)).toContain('stack');
      expect(rowsWith(view, GLYPHS.thumb).map((r) => r.y)).toEqual([locate(view, 'team').y]);
    } finally {
      await view.dispose();
    }
  });

  it('asks before Update all, lists what it will update, and answers to a click on a button or a hint', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      const button = locate(view, 'Update all 5');
      await gesture(view, (m) => m.click(button.x, button.y));
      const asked = view.captureCharFrame();
      expect(asked).toContain('Update 5 outdated packages in every plugin?');
      expect(asked).toContain(`git  brew  2.40.0 ${GLYPHS.arrow} 2.43.0`);

      // Cancel closes it with nothing run, and y runs it.
      const cancel = locate(view, ' Cancel ');
      await gesture(view, (m) => m.click(cancel.x + 1, cancel.y));
      expect(view.captureCharFrame()).not.toContain('outdated packages in every plugin?');
      expect(view.captureCharFrame()).not.toMatch(/─ Updat(ing|e finished) ─/);
      await view.press(() => view.mockInput.pressKey('U'));
      // The bottom bar stays clear of the dialog's backdrop (#536), so a
      // click on its y hint answers, as the key does.
      const yes = locate(view, 'y Update');
      await gesture(view, (m) => m.click(yes.x, yes.y));
      // The run opens in the Update window (#446).
      expect(view.captureCharFrame()).toMatch(/─ Updat(ing|e finished) ─/);
      await view.answer();
    } finally {
      await view.dispose();
    }
  });

  it('opens the Actions menu on enter, and runs an entry on a click or its key', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      await view.press(() => view.mockInput.pressEnter());
      const menu = view.captureCharFrame();
      expect(menu).toContain('Actions for: git');
      expect(menu).toContain('Update 1 package');

      // A click on the menu's own border keeps it open.
      const title = locate(view, 'Actions for: git');
      await gesture(view, (m) => m.click(title.x, title.y));
      expect(view.captureCharFrame()).toContain('Actions for: git');

      // A click on Untrack asks first, as t does.
      const untrack = locate(view, 'Untrack 1 package');
      await gesture(view, (m) => m.click(untrack.x, untrack.y));
      expect(view.captureCharFrame()).toContain('Untrack git? Nothing is uninstalled.');
      await view.pressEscape();

      // u inside the menu updates the row.
      await view.press(() => view.mockInput.pressEnter());
      await view.press(() => view.mockInput.pressKey('u'));
      expect(view.captureCharFrame()).toMatch(/─ Updat(ing|e finished) ─/);
      await view.answer();
    } finally {
      await view.dispose();
    }
  });
});
