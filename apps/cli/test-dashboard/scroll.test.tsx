// Scrolling in long lists (#330, #445): the package card says where the
// cursor is in a list that outgrows it, and its scroll track shows which rows
// are in view.
// The window arithmetic is proved under vitest (`test/unit/dashboard/scroll.test.ts`).

import { describe, expect, it } from 'bun:test';
import { renderDashboard } from './harness';

const names = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => `pkg-${String(i + 1).padStart(3, '0')}`);

describe('scrolling', () => {
  it('shows where the cursor is in 300 rows on the card, and End jumps to the last', async () => {
    // At 120 by 24 the table holds 14 rows, under the Display card.
    const view = await renderDashboard(120, 24, { applist: `npm: [${names(300).join(', ')}]\n` });
    try {
      // Escape closes the loading card, which holds the keys while it shows (#446).
      await view.pressEscape();
      expect(view.captureCharFrame()).toContain('1 / 300');

      await view.press(() => view.mockInput.pressKey('END'));
      const frame = view.captureCharFrame();
      expect(frame).toContain('300 / 300');
      expect(frame).toContain('pkg-287');
      expect(frame).not.toContain('pkg-286');
    } finally {
      await view.dispose();
    }
  });
});
