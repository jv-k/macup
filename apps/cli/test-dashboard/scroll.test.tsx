// Scrolling in long lists and long output (#330): the table's top rule says
// which rows are in view once the list outgrows it, and the drawer follows the
// tail until the person scrolls it back, when a marker counts the lines below.
// The window arithmetic is proved under vitest (`test/unit/dashboard/scroll.test.ts`).

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import { renderDashboard } from './harness';

const names = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => `pkg-${String(i + 1).padStart(3, '0')}`);

describe('scrolling', () => {
  it('shows which rows of 300 are in view on the table rule, and End jumps to the last', async () => {
    // At 120 by 24 the table holds 13 rows.
    const view = await renderDashboard(120, 24, { applist: `npm: [${names(300).join(', ')}]\n` });
    try {
      expect(view.captureCharFrame()).toContain('1–13 of 300');

      await view.press(() => view.mockInput.pressKey('END'));
      expect(view.captureCharFrame()).toContain('288–300 of 300');
    } finally {
      await view.dispose();
    }
  });

  it('follows the tail of 500 lines of output, and holds its place and counts new lines while scrolled back', async () => {
    const view = await renderDashboard(120, 24);
    const say = (lines: readonly string[]) =>
      view.press(() => view.session.sink.onUserAction(`${lines.join('\n')}\n`, 'stdout'));
    try {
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
