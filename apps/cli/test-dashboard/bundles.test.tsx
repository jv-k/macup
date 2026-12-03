// The BUNDLES tab (#350, variant C of the verdict on #29): the bundle table
// and its detail strip, Enter into one bundle's package table, `f` through
// its suppliers, and Escape back. The fixture holds a diamond (stack extends
// cli and web, and both extend base), a moved bundle with a surplus package
// (team), and a shadowed name (the editors file, under the inline editors).

import { describe, expect, it } from 'bun:test';
import { BUNDLED, TAB, type View, openTab, renderDashboard } from './harness';

const render = () => renderDashboard(120, 30, BUNDLED);

/** The frame's lines from the bundle table's head down to the hint line. */
const body = (view: View): string[] => {
  const lines = view.captureCharFrame().split('\n');
  const head = lines.findIndex((l) => /Bundle +Source|Name +Target/.test(l));
  // Each line without the frame's sides.
  return lines.slice(head).map((l) => l.slice(1, -1).trimEnd());
};

const down = (view: View, times: number) =>
  view.press(() => {
    for (let i = 0; i < times; i++) view.mockInput.pressArrow('down');
  });

describe('bundles tab', () => {
  it('lists each bundle with its source, extends, counts and state, and the strip follows the cursor', async () => {
    const view = await render();
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      expect(view.captureCharFrame()).toMatchSnapshot();

      const rows = body(view);
      expect(rows.find((l) => l.includes('stack'))).toMatch(
        /stack +file +cli, web +6 +5\/6 +↑3 +! 5\/6 installed/,
      );
      expect(rows.find((l) => l.includes('team'))).toMatch(/team +file +2 +1\/2 +! Moved \+1 −1/);
      expect(rows.filter((l) => l.includes('editors'))).toEqual([
        expect.stringMatching(/editors +inline +1 +1\/1 +✔ Fully realized/),
        expect.stringMatching(/editors +file +1 +1\/1 +↑1 +• Shadowed/),
      ]);
      expect(rows.find((l) => /^\W*base/.test(l))).toMatch(
        /base +file +2 +2\/2 +↑1 +○ Not adopted/,
      );

      // The shadowed editors file names the definition that wins its name.
      await down(view, 3);
      expect(body(view).join('\n')).toContain(
        'Shadowed by the nearer definition: inline in ~/applist.yaml',
      );
      // stack resolves through the diamond, base once.
      await down(view, 1);
      expect(body(view).join('\n')).toContain(
        '~/config/macup/bundles/stack.yaml, resolves through base → cli → web → stack',
      );
      // team has moved: it adds wget and drops fd, which is surplus.
      await down(view, 1);
      expect(body(view).join('\n')).toContain(
        'Moved since it was last installed: adds wget, drops fd, surplus fd',
      );
    } finally {
      await view.dispose();
    }
  });

  it('opens a bundle on Enter, steps f through its suppliers in resolve order, and goes back on Escape', async () => {
    const view = await render();
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      await down(view, 4);
      await view.press(() => view.mockInput.pressEnter());
      expect(view.captureCharFrame()).toMatchSnapshot();
      const names = () =>
        body(view)
          .slice(1)
          .map((l) => l.match(/^ *❯? +(\S+) +(brew|npm) /)?.[1])
          .filter(Boolean);
      expect(names()).toEqual(['git', 'ripgrep', 'jq', 'typescript', 'prettier', 'eslint']);
      expect(body(view).find((l) => l.includes('typescript'))).toMatch(
        /typescript +npm +5\.3\.3 +5\.4\.0 +5\.3 +web +↑ Outdated/,
      );

      const steps: string[][] = [];
      for (let i = 0; i < 5; i++) {
        await view.press(() => view.mockInput.pressKey('f'));
        steps.push(names() as string[]);
      }
      // base, cli, web, stack itself, then every package again.
      expect(steps).toEqual([
        ['git', 'ripgrep'],
        ['jq'],
        ['typescript', 'prettier'],
        ['eslint'],
        ['git', 'ripgrep', 'jq', 'typescript', 'prettier', 'eslint'],
      ]);

      await view.pressEscape();
      expect(body(view)[0]).toMatch(/Bundle +Source/);
      expect(body(view).find((l) => l.trimStart().startsWith('❯'))).toContain('stack');
    } finally {
      await view.dispose();
    }
  });

  it('does nothing on i, u, x or U, in the bundle table or an open bundle', async () => {
    const view = await render();
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      for (const open of [false, true]) {
        if (open) await view.press(() => view.mockInput.pressEnter());
        const before = view.captureCharFrame();
        for (const key of ['i', 'u', 'x', 'U']) {
          await view.press(() => view.mockInput.pressKey(key));
        }
        await view.answer();
        expect(view.captureCharFrame()).toBe(before);
      }
      expect(await view.applist()).toBe(BUNDLED.applist as string);
      const printed: string[] = [];
      view.session.printReport(false, (text) => printed.push(text));
      expect(printed).toEqual([]);
    } finally {
      await view.dispose();
    }
  });

  it('says it is reading until the read answers, then that there are no bundles', async () => {
    const view = await renderDashboard(120, 30);
    try {
      await view.press(() => view.mockInput.pressTab({ shift: true }));
      await view.press(() => view.mockInput.pressTab({ shift: true }));
      expect(view.captureCharFrame()).toContain('Reading bundles');

      await view.answer();
      expect(view.captureCharFrame()).toContain('No bundles');
    } finally {
      await view.dispose();
    }
  });
});
