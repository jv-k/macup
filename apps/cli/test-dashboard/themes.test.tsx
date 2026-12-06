// Theme cycling (#535): c picks the next theme and C the previous one, round
// the set, and the Dashboard redraws in it. The theme's name flashes in the
// middle of the screen for 1.5 s, with a note that says whether it was saved
// as the applist's `ui.theme`, which it is unless --theme chose the run's theme.

import { describe, expect, it } from 'bun:test';
import { parse } from 'yaml';
import { APPLIST, type View, pressKey, renderDashboard } from './harness';

/** What the applist says once every save has landed: its `ui.theme`, or the text untouched. */
async function saved(view: View): Promise<string> {
  await view.answer();
  const text = await view.applist();
  return text === APPLIST ? 'unchanged' : (parse(text) as { ui: { theme: string } }).ui.theme;
}

describe('theme cycling', () => {
  // Catches C that does not wrap from the first theme to the last, a frame
  // left in the old theme, a flash that stays or says the wrong thing, a pick
  // that is not saved, and one saved though --theme chose the run's theme.
  it.each([
    { run: 'from the applist', themeForRun: false, note: 'Saved as your theme' },
    { run: 'from --theme', themeForRun: true, note: 'For this run only, since --theme set it' },
  ])('steps through the themes on C and c, a theme $run', async ({ themeForRun, note }) => {
    const view = await renderDashboard(120, 40, { themeForRun });
    try {
      await view.answer();
      await view.press(() => view.mockInput.pressKey('C'));
      const mono = view.captureCharFrame();
      expect(mono).toContain('Mono');
      expect(mono).toContain(note);
      // Mono gives key caps no background, so they take brackets.
      expect(mono).toContain('⟨q⟩ Quit');
      expect(await saved(view)).toBe(themeForRun ? 'unchanged' : 'mono');

      await view.wait(1500);
      expect(view.captureCharFrame()).not.toContain(note);

      await pressKey(view, 'c');
      expect(view.captureCharFrame()).toContain('Monokai Modern');
      // Monokai Modern's line colour under the key cap again.
      expect(view.styleOf('q Quit')[0]?.bg).toBe('#403e41');
      expect(await saved(view)).toBe(themeForRun ? 'unchanged' : 'monokai-modern');
    } finally {
      await view.dispose();
    }
  });
});
