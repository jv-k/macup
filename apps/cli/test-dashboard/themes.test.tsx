// Theme cycling (#535): c picks the next theme and C the previous one, round
// the set, and the Dashboard redraws in it. The theme's name flashes in the
// middle of the screen for 1.5 s, with a note that says whether it was saved
// as the applist's `ui.theme`, which it is unless --theme chose the run's theme.
// Without colour every theme draws as mono, and the note says so.

import { describe, expect, it } from 'bun:test';
import { parse } from 'yaml';
import { THEME_FLASH_MS } from '../src/dashboard/layout';
import { APPLIST, type View, pressAlt, renderDashboard, toggleShortcuts } from './harness';

/** The colour the shortcuts bar draws q's key in, which follows the theme. */
const keyInk = (view: View): string | undefined => view.styleOf('q Quit')[0]?.fg;

/** What the applist says once every save has landed: its `ui.theme`, or the text untouched. */
async function saved(view: View): Promise<string> {
  await view.answer();
  const text = await view.applist();
  return text === APPLIST ? 'unchanged' : (parse(text) as { ui: { theme: string } }).ui.theme;
}

describe('theme cycling', () => {
  // Catches C that does not wrap from the first theme to the last, a frame
  // left in the old theme, a flash that stays or says the wrong thing, a pick
  // that is not saved, one saved though --theme chose the run's theme, and a
  // terminal without colour told its theme shows now.
  it.each([
    {
      run: 'from the applist',
      options: {},
      note: 'Saved as your theme',
      saves: true,
      ink: '#939293' as string | undefined,
    },
    {
      run: 'from --theme',
      options: { themeFromFlag: true },
      note: 'For this run only, since --theme set it',
      saves: false,
      ink: '#939293',
    },
    // Without colour the theme after mono draws as mono too.
    {
      run: 'without colour',
      options: { plain: true },
      note: 'Saved as your theme, for when colour is on',
      saves: true,
      ink: undefined,
    },
  ])('steps through the themes on C and c, a theme $run', async ({ options, note, saves, ink }) => {
    const view = await renderDashboard(120, 40, options);
    try {
      await view.answer();
      await toggleShortcuts(view);
      await pressAlt(view, 'C');
      const mono = view.captureCharFrame();
      expect(mono).toContain('Mono');
      expect(mono).toContain(note);
      const monoInk = keyInk(view);
      // Mono leaves the key to the terminal's own colour, which the test renderer reads as white.
      expect(monoInk).toBe('#ffffff');
      expect(await saved(view)).toBe(saves ? 'mono' : 'unchanged');

      await view.wait(THEME_FLASH_MS);
      expect(view.captureCharFrame()).not.toContain(note);

      await pressAlt(view, 'c');
      const modern = view.captureCharFrame();
      expect(modern).toContain('Monokai Modern');
      expect(keyInk(view)).toBe(ink ?? monoInk);
      expect(await saved(view)).toBe(saves ? 'monokai-modern' : 'unchanged');
    } finally {
      await view.dispose();
    }
  });
});
