// Scrolling in long lists and long output (#330, #445): the package card says
// where the cursor is in a list that outgrows it, and its scroll track shows
// which rows are in view, and the drawer follows the
// tail until the person scrolls it back, when a marker counts the lines below.
// The window arithmetic is proved under vitest (`test/unit/dashboard/scroll.test.ts`).

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import { renderDashboard } from './harness';

const names = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => `pkg-${String(i + 1).padStart(3, '0')}`);

describe('scrolling', () => {
  it('shows where the cursor is in 300 rows on the card, and End jumps to the last', async () => {
    // At 120 by 24 the table holds 11 rows.
    const view = await renderDashboard(120, 24, { applist: `npm: [${names(300).join(', ')}]\n` });
    try {
      // Escape closes the loading card, which holds the keys while it shows (#446).
      await view.pressEscape();
      expect(view.captureCharFrame()).toContain('1 / 300');

      await view.press(() => view.mockInput.pressKey('END'));
      const frame = view.captureCharFrame();
      expect(frame).toContain('300 / 300');
      expect(frame).toContain('pkg-290');
      expect(frame).not.toContain('pkg-289');
    } finally {
      await view.dispose();
    }
  });

  it('follows the tail of 500 lines of output, and holds its place and counts new lines while scrolled back', async () => {
    const view = await renderDashboard(120, 24);
    const say = (lines: readonly string[]) =>
      view.press(() => view.session.sink.onUserAction(`${lines.join('\n')}\n`, 'stdout'));
    try {
      await view.pressEscape();
      const long = `Long ${'output '.repeat(30)}finish`;
      await say([...Array.from({ length: 599 }, (_, i) => `Line ${i + 1}`), long]);
      await view.press(() => view.mockInput.pressKey('o'));
      // The newest line wraps rather than being cut.
      expect(view.captureCharFrame()).toContain('finish');

      // o again scrolls the output, and Home goes back to the oldest line it keeps.
      await view.press(() => view.mockInput.pressKey('o'));
      await view.press(() => view.mockInput.pressKey('HOME'));
      const oldest = view.captureCharFrame();
      expect(oldest).toMatch(/Line 101 /);
      expect(oldest).not.toMatch(/Line 100 /);
      expect(oldest).toContain(`${GLYPHS.down} No new lines`);

      // Scrolled back a page from the tail, the drawer holds its place as lines arrive.
      await view.press(() => view.mockInput.pressKey('END'));
      await view.press(() => view.mockInput.pressArrow('up'));
      const held = view.captureCharFrame();
      await say(['Newer 1', 'Newer 2', 'Newer 3']);
      const after = view.captureCharFrame();
      expect(after).toContain(`${GLYPHS.down} 3 new lines`);
      // Every row but the marker's is as it was.
      const body = (frame: string) => frame.split('\n').filter((l) => !l.includes(' new line'));
      expect(body(after)).toEqual(body(held));

      await view.press(() => view.mockInput.pressKey('END'));
      const tail = view.captureCharFrame();
      expect(tail).toContain('Newer 3');
      expect(tail).not.toContain('new lines');

      // o a third time hides the drawer.
      await view.press(() => view.mockInput.pressKey('o'));
      expect(view.captureCharFrame()).not.toContain('Newer 3');
    } finally {
      await view.dispose();
    }
  });
});
