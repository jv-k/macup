// The Alt key caps (#535): over the kitty keyboard protocol, holding Alt
// shows each tab's, button's and menu entry's key as a cap to the left of its
// label, Alt with a key runs that key's shortcut (#558), and a key without Alt drops the
// caps. Which key event shows or drops them is the key map's rule, tested in
// test/unit/dashboard/keymap.test.ts.

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import { TAB, openTab, renderDashboard } from './harness';

describe('the Alt key caps', () => {
  // Catches a tab, BUNDLES and INFO included, a top bar button or a menu entry without its cap, an Alt
  // chord that does not act as its key, and caps a key without Alt leaves on.
  it('shows each key while Alt is held, acts on Alt with a key, and drops the caps on a key without Alt', async () => {
    const view = await renderDashboard(200, 60, { kitty: true });
    try {
      await openTab(view, TAB.npm);
      await view.press(() => view.mockInput.pressEnter());
      await view.alt(true);
      const held = view.captureCharFrame();
      expect(held).toContain(' 3  NPM');
      expect(held).toContain(' b  + BUNDLES');
      expect(held).toContain(' I  INFO');
      expect(held).toContain(` ? ${GLYPHS.pillLeft} Help`);
      expect(held).toContain(' u  Update 1 package');

      view.hold();
      await view.press(() => view.mockInput.pressKey('u', { meta: true }));
      const updating = view.captureCharFrame();
      expect(updating).toContain('─ Updating ─');
      expect(updating).toContain(' 3  NPM');

      await view.press(() => view.mockInput.pressKey('j'));
      expect(view.captureCharFrame()).not.toContain(' 3  NPM');
      await view.answer();
    } finally {
      await view.dispose();
    }
  });
});
