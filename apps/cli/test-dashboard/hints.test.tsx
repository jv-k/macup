// The key hints (#327, #543): the bottom bar opens with a SHORTCUTS pill,
// each key is drawn in the muted colour with its action dimmer still, the
// hint line fits its width by dropping hints in a fixed order, and
// `? help  q quit` stays whole at its right end at every width. The Help
// window that ? opens is in windows.test.tsx (#446).

import { describe, expect, it } from 'bun:test';
import { TextAttributes } from '@opentui/core';
import { renderDashboard } from './harness';

/** The hint line: the screen's last row, without the screen's padding. */
const hintLine = (frame: string): string => {
  const rows = frame.trimEnd().split('\n');
  return (rows[rows.length - 1] ?? '').slice(1).trimEnd();
};

describe('the key hints', () => {
  // The pill gives way at 22 columns, where it would crowd out ? Help and q Quit.
  it.each([
    [22, 12, false],
    [80, 24, true],
    [120, 24, true],
    [200, 24, true],
  ])(
    'fits the hint line to %i columns, ending with ? help and q quit',
    async (width, height, pill) => {
      const view = await renderDashboard(width, height);
      try {
        await view.answer();
        const line = hintLine(view.captureCharFrame());
        expect(line).toEndWith('? Help  q Quit');
        expect(line.startsWith(' SHORTCUTS  ')).toBe(pill);
        expect(line).toMatchSnapshot();
      } finally {
        await view.dispose();
      }
    },
  );

  it('draws the SHORTCUTS pill on the muted fill, each key in muted bold with no cap fill, and its action dimmed', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      // Monokai Modern's white on its dim grey, as the PLUGINS pill, then its
      // comment colour on its own background (#446).
      expect(view.styleOf(' SHORTCUTS ')).toEqual([
        { text: ' SHORTCUTS ', fg: '#ffffff', bg: '#5b595c', attributes: TextAttributes.BOLD },
      ]);
      expect(view.styleOf('q Quit')).toEqual([
        { text: 'q', fg: '#939293', bg: '#2d2a2e', attributes: TextAttributes.BOLD },
        { text: ' Quit', fg: '#939293', bg: '#2d2a2e', attributes: TextAttributes.DIM },
      ]);
    } finally {
      await view.dispose();
    }
  });
});
