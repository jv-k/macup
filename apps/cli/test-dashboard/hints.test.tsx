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
  // The pill gives way at 25 columns, where it would crowd out alt+? Help and alt+q Quit.
  it.each([
    [25, 12, false],
    [80, 24, true],
    [120, 24, true],
    [200, 24, true],
  ])(
    'fits the hint line to %i columns, ending with alt+? Help and alt+q Quit',
    async (width, height, pill) => {
      const view = await holdingAlt(width, height);
      try {
        const line = hintLine(view.captureCharFrame());
        expect(line).toEndWith('alt+? Help  alt+q Quit');
        expect(line.startsWith(` SHORTCUTS ${GLYPHS.pillPoint} `)).toBe(pill);
        expect(line).toMatchSnapshot();
      } finally {
        await view.dispose();
      }
    },
  );

  // Catches an Info hint that drops before the Doctor and System hints to its
  // right, so a bar wide enough for them never shows it (#555).
  it('keeps alt+I Info left of alt+D Doctor and alt+S System where the line has room for them', async () => {
    const view = await holdingAlt(250, 24);
    try {
      expect(hintLine(view.captureCharFrame())).toContain('alt+I Info  alt+D Doctor  alt+S System');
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
      expect(view.styleOf('alt+q Quit')).toEqual([
        { text: 'alt+q', fg: '#939293', bg: '#2d2a2e', attributes: TextAttributes.BOLD },
        { text: ' Quit', fg: '#939293', bg: '#2d2a2e', attributes: TextAttributes.DIM },
      ]);
    } finally {
      await view.dispose();
    }
  });
});
