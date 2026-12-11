// The search and track overlay (ADR 0064, #264): on a backend tab, s opens a
// filter input, and its results take the table's place until a pick is
// tracked. On the ALL tab, the overlay first asks which backend to search.

import { describe, expect, it } from 'bun:test';
import { pressAlt, renderDashboard } from './harness';

/** The tabs in bar order: ALL, then the backends, so NPM is two to the right. */
const NPM_TAB = 2;

describe('the search and track overlay', () => {
  it('searches the backend of the open tab and tracks the pick', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      await view.press(() => {
        for (let i = 0; i < NPM_TAB; i++) view.mockInput.pressTab();
      });
      await pressAlt(view, 's');
      for (const char of 'prettier') await view.press(() => view.mockInput.pressKey(char));
      const query = view.captureCharFrame();
      view.hold();
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();
      const results = view.captureCharFrame();
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();
      // The track runs in the run window, which says what it did (layout H).
      expect(view.captureCharFrame()).toContain('Tracked in npm: prettier');
      await view.pressEscape();

      expect(query).toMatchSnapshot();
      expect(results).toMatchSnapshot();
      expect(view.captureCharFrame()).toMatch(/Tracked 2 +All installed/);
    } finally {
      await view.dispose();
    }
  });

  it('asks for a backend first on the ALL tab, then searches only that one', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      await pressAlt(view, 's');
      const pick = view.captureCharFrame();
      // brew casks is the second target.
      await view.press(() => view.mockInput.pressArrow('down'));
      await view.press(() => view.mockInput.pressEnter());
      for (const char of 'iterm') await view.press(() => view.mockInput.pressKey(char));
      view.hold();
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();
      const results = view.captureCharFrame();

      expect(pick).toMatchSnapshot();
      // Only brew's cask search answers to this query, and iterm2 is tracked there.
      expect(results).toContain('SEARCH BREW CASKS');
      expect(results).toMatch(/iterm2 +Tracked/);
      expect(results).toContain('iterm2@beta');
    } finally {
      await view.dispose();
    }
  });
});
