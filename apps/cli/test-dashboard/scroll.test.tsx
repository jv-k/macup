// Scrolling in long lists and long output (#330): the table's top rule says
// which rows are in view once the list outgrows it, and the drawer follows the
// tail until the person scrolls it back, when a marker counts the lines below.
// The window arithmetic is proved under vitest (`test/unit/dashboard/scroll.test.ts`).

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import { renderDashboard } from './harness';

const names = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => `pkg-${String(i + 1).padStart(3, '0')}`);

/** The row the cursor is on. */
const cursorRow = (frame: string): string | undefined =>
  frame.split('\n').find((line) => line.includes(GLYPHS.cursor));

describe('scrolling', () => {
  it('shows which rows of 300 are in view on the table rule, and End jumps to the last', async () => {
    // At 120 by 24 the table holds 13 rows.
    const view = await renderDashboard(120, 24, { applist: `npm: [${names(300).join(', ')}]\n` });
    try {
      expect(view.captureCharFrame()).toContain('1–13 of 300');

      await view.press(() => view.mockInput.pressKey('END'));
      const frame = view.captureCharFrame();
      expect(frame).toContain('288–300 of 300');
      expect(cursorRow(frame)).toContain('pkg-300');
    } finally {
      await view.dispose();
    }
  });

  it('follows the tail of 500 lines of output, and marks the new lines while it is scrolled back', async () => {
    const view = await renderDashboard(120, 24);
    try {
      const long = `Long ${'output '.repeat(30)}finish`;
      const lines = Array.from({ length: 599 }, (_, i) => `Line ${i + 1}`);
      await view.press(() => {
        view.session.sink.onUserAction(`${[...lines, long].join('\n')}\n`, 'stdout');
        view.mockInput.pressKey('a');
      });
      // The newest line wraps rather than being cut.
      expect(view.captureCharFrame()).toContain('finish');

      // o scrolls the output, and Home goes back to the oldest line it keeps.
      await view.press(() => view.mockInput.pressKey('o'));
      await view.press(() => view.mockInput.pressKey('HOME'));
      const back = view.captureCharFrame();
      expect(back).toContain('Line 101');
      expect(back).not.toMatch(/Line 100 /);
      expect(back).toMatch(new RegExp(`${GLYPHS.down} \\d+ new lines`));

      await view.press(() => view.mockInput.pressKey('END'));
      const tail = view.captureCharFrame();
      expect(tail).toContain('finish');
      expect(tail).not.toContain('new lines');
    } finally {
      await view.dispose();
    }
  });
});
