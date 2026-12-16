// The search overlay (ADR 0064, ADR 0107): alt+s opens a query input for the
// tab's plugins, and the results take the table's place. Return opens a small
// window that installs and tracks the pick, or only tracks it. On the ALL tab
// every plugin that can search answers at once, grouped by plugin.

import { describe, expect, it } from 'bun:test';
import { pressAlt, renderDashboard } from './harness';

/** The tabs in bar order: ALL, then the backends, so NPM is two to the right. */
const NPM_TAB = 2;

/** What npm says as it installs prettier. */
const INSTALL_PRETTIER = [
  {
    cmd: 'npm',
    args: ['install', '-g', 'prettier'],
    result: { stdout: 'added 1 package\n', stderr: '', exitCode: 0 },
  },
];

describe('the search overlay', () => {
  it('searches the open tab’s plugin, and tracks the pick with Track only', async () => {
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
      const choice = view.captureCharFrame();
      await view.press(() => view.mockInput.pressArrow('down'));
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();
      // The track runs in the run window, which says what it did (layout H).
      const ran = view.captureCharFrame();
      await view.pressEscape();

      expect(query).toMatchSnapshot();
      expect(results).toMatchSnapshot();
      expect(choice).toContain('Add: prettier');
      expect(choice).toContain('Install and track');
      expect(choice).toContain('Track only');
      expect(ran).toContain('Tracked in npm: prettier');
      expect(ran).not.toContain('Installed: prettier');
      expect(view.captureCharFrame()).toMatch(/Tracked 2 +All installed/);
    } finally {
      await view.dispose();
    }
  });

  it('installs the pick, then tracks it, with Install and track', async () => {
    const view = await renderDashboard(120, 24, { fixtures: INSTALL_PRETTIER });
    try {
      await view.answer();
      await view.press(() => {
        for (let i = 0; i < NPM_TAB; i++) view.mockInput.pressTab();
      });
      await pressAlt(view, 's');
      for (const char of 'prettier') await view.press(() => view.mockInput.pressKey(char));
      view.hold();
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();
      await view.press(() => view.mockInput.pressEnter());
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();
      const ran = view.captureCharFrame();

      expect(ran).toContain('Installed: prettier');
      expect(ran).toContain('Tracked in npm: prettier');
    } finally {
      await view.dispose();
    }
  });

  it('searches every plugin on the ALL tab, and groups what each found', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      await pressAlt(view, 's');
      for (const char of 'iterm') await view.press(() => view.mockInput.pressKey(char));
      view.hold();
      await view.press(() => view.mockInput.pressEnter());
      const searching = view.captureCharFrame();
      await view.answer();
      const results = view.captureCharFrame();

      // No "which plugin?" step: the query goes to every plugin at once.
      expect(searching).toContain('SEARCH ALL');
      expect(searching).toMatch(/appstore +. Searching/);
      expect(results).toMatch(/iterm2 +brew casks +Tracked/);
      expect(results).toMatch(/iterm2@beta +brew casks/);
      expect(results).toMatch(/brew formulas +No results/);
      expect(results).toMatch(/appstore +No results/);
      expect(results).toMatch(/cargo +No results/);
      expect(results).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  it('leaves the results as they were when Escape closes the choice', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      await view.press(() => {
        for (let i = 0; i < NPM_TAB; i++) view.mockInput.pressTab();
      });
      await pressAlt(view, 's');
      for (const char of 'prettier') await view.press(() => view.mockInput.pressKey(char));
      view.hold();
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();
      const results = view.captureCharFrame();
      await view.press(() => view.mockInput.pressEnter());
      await view.pressEscape();

      expect(view.captureCharFrame()).toBe(results);
    } finally {
      await view.dispose();
    }
  });
});
