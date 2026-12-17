// The key hints (#327, #543): the bottom bar opens with a pointed SHORTCUTS pill (#533),
// each key is drawn in the muted colour with its action dimmer still, the
// hint line fits its width by dropping hints in a fixed order, and
// `alt+? Help  alt+q Quit` stays whole at its right end at every width.
// Shortcuts is off at the start, so each test holds Alt, which draws the bar
// over the bottom row (layout H). The Help window that alt+? opens is in
// windows.test.tsx (#446).

import { describe, expect, it } from 'bun:test';
import { TextAttributes } from '@opentui/core';
import { GLYPHS } from '../src/ui/theme';
import { renderDashboard } from './harness';

/** The dashboard with every check answered and Alt held, so the shortcuts bar shows. */
async function holdingAlt(width: number, height: number) {
  const view = await renderDashboard(width, height, { kitty: true });
  await view.answer();
  await view.alt(true);
  return view;
}

/** The hint line: the screen's last row, without the screen's padding. */
const hintLine = (frame: string): string => {
  const rows = frame.trimEnd().split('\n');
  return (rows[rows.length - 1] ?? '').slice(1).trimEnd();
};

describe('the key hints', () => {
  // alt+q Quit ends the line, since the ✕ button shows no cap. Help stays
  // off it: the top bar's Help button shows ? as a cap while Alt is held.
  // The pill gives way at 25 columns, where it would crowd out Quit.
  it.each([
    [25, 12, false],
    [80, 24, true],
    [120, 24, true],
    [200, 24, true],
  ])(
    'fits the hint line to %i columns, ending with alt+q Quit and leaving Help to the top bar',
    async (width, height, pill) => {
      const view = await holdingAlt(width, height);
      try {
        const line = hintLine(view.captureCharFrame());
        expect(line).toEndWith('alt+q Quit');
        expect(line).not.toContain('alt+? Help');
        expect(line.startsWith(` SHORTCUTS ${GLYPHS.pillPoint} `)).toBe(pill);
        expect(line).toMatchSnapshot();
      } finally {
        await view.dispose();
      }
    },
  );

  // Catches a hint that repeats a key the top bar or the INFO tab shows,
  // even on a bar wide enough for it.
  it('leaves out the keys the top bar and the tabs show, however wide the line', async () => {
    const view = await holdingAlt(280, 24);
    try {
      expect(hintLine(view.captureCharFrame())).not.toMatch(/alt\+[IDS] |alt\+u |alt\+t /);
    } finally {
      await view.dispose();
    }
  });

  it('draws the SHORTCUTS pill pointed and in dark letters on the muted grey, each key in muted bold with no cap fill, and its action dimmed', async () => {
    const view = await holdingAlt(80, 24);
    try {
      // Monokai Modern's background on its comment colour, as the PLUGINS
      // pill, ending in the arrow (#533), then the comment colour on its own
      // background (#446).
      expect(view.styleOf(` SHORTCUTS ${GLYPHS.pillPoint}`)).toEqual([
        { text: ' SHORTCUTS ', fg: '#2d2a2e', bg: '#939293', attributes: TextAttributes.BOLD },
        { text: GLYPHS.pillPoint, fg: '#939293', bg: '#2d2a2e', attributes: 0 },
      ]);
      expect(view.styleOf('alt+c Theme')).toEqual([
        { text: 'alt+c', fg: '#939293', bg: '#2d2a2e', attributes: TextAttributes.BOLD },
        { text: ' Theme', fg: '#939293', bg: '#2d2a2e', attributes: TextAttributes.DIM },
      ]);
    } finally {
      await view.dispose();
    }
  });
});
