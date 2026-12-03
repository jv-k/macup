// The key hints and the help overlay (#327): each key is a key cap on the
// theme's cap background, the hint line fits its width by dropping hints in a
// fixed order, `? help  q quit` stays whole at its right end at every width,
// and ? opens a help that lists every key, which Escape or ? closes.

import { describe, expect, it } from 'bun:test';
import { TextAttributes } from '@opentui/core';
import { renderDashboard } from './harness';

/** Milliseconds a lone Escape takes to land, past the input's escape-sequence timeout. */
const ESCAPE_WAIT = 100;

/** The hint line: the last row inside the frame, without the frame's side. */
const hintLine = (frame: string): string => {
  const rows = frame.trimEnd().split('\n');
  return (rows[rows.length - 2] ?? '').slice(1, -1).trimEnd();
};

describe('the key hints', () => {
  it.each([
    [22, 12],
    [80, 24],
    [120, 24],
    [200, 24],
  ])('fits the hint line to %i columns, ending with ? help and q quit', async (width, height) => {
    const view = await renderDashboard(width, height);
    try {
      await view.answer();
      // The tab bar's frames hold the rest of the view at these sizes.
      const line = hintLine(view.captureCharFrame());
      expect(line).toEndWith('? help  q quit');
      expect(line).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  it('draws each key in bold on the cap background, its action in the muted role', async () => {
    const view = await renderDashboard(80, 24);
    try {
      // Monokai's line background under the key, its comment colour after it.
      expect(view.styleOf('q quit')).toEqual([
        { text: 'q', fg: '#ffffff', bg: '#3e3d32', attributes: TextAttributes.BOLD },
        { text: ' quit', fg: '#75715e', bg: '#00000000', attributes: 0 },
      ]);
    } finally {
      await view.dispose();
    }
  });

  it('opens the help on ?, and closes it on Escape or ?', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      const table = view.captureCharFrame();
      await view.press(() => view.mockInput.pressKey('?'));
      const help = view.captureCharFrame();
      // A lone Escape waits out the input's escape-sequence timeout before it lands.
      await view.press(async () => {
        view.mockInput.pressEscape();
        await Bun.sleep(ESCAPE_WAIT);
      });
      const closed = view.captureCharFrame();
      await view.press(() => view.mockInput.pressKey('?'));
      await view.press(() => view.mockInput.pressKey('?'));

      expect(help).toMatchSnapshot();
      for (const group of ['Navigate', 'Select', 'Act', 'View']) expect(help).toContain(group);
      expect(hintLine(help)).toEndWith('esc close  q quit');
      expect(closed).toBe(table);
      expect(view.captureCharFrame()).toBe(table);
    } finally {
      await view.dispose();
    }
  });
});
