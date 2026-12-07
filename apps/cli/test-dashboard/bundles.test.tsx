// The BUNDLES tab (#350, variant C of the verdict on #29): the bundle table
// and its detail strip, Enter into one bundle's package table, `f` through
// its suppliers, and Escape back. The fixture holds a diamond (stack extends
// cli and web, and both extend base), a moved bundle with a surplus package
// (team), and a shadowed name (the editors file, under the inline editors).
// The three starter bundles sort in among them, adopted or not (ADR 0095,
// #675): cli-essentials and design before editors, web-dev last.

import { describe, expect, it } from 'bun:test';
import { BUNDLED, TAB, type View, openTab, pressAlt, renderDashboard } from './harness';

const render = () => renderDashboard(120, 30, BUNDLED);

/** The frame's lines from the bundle table's head down to the hint line. */
const body = (view: View): string[] => {
  const lines = view.captureCharFrame().split('\n');
  const head = lines.findIndex((l) => /Bundle +Source|Name +Target/.test(l));
  // Each line without the screen's padding and the card's sides.
  return lines.slice(head).map((l) => l.slice(2, -2).trimEnd());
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
      await down(view, 5);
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

  it('opens a bundle on Enter, steps alt+f through its suppliers in resolve order, and goes back on Escape', async () => {
    const view = await render();
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      await down(view, 6);
      await view.press(() => view.mockInput.pressEnter());
      expect(view.captureCharFrame()).toMatchSnapshot();
      const names = () =>
        body(view)
          .slice(1)
          .map((l) => l.match(/^ *❯? +(\S+) +(brew|npm) /)?.[1])
          .filter(Boolean);
      expect(names()).toEqual(['git', 'ripgrep', 'jq', 'typescript', 'prettier', 'eslint']);
      expect(body(view).find((l) => l.includes('typescript'))).toMatch(
        /typescript +npm +5\.3\.3 +5\.4\.0 +5\.3 +web +↓ Outdated/,
      );

      const steps: string[][] = [];
      for (let i = 0; i < 5; i++) {
        await pressAlt(view, 'f');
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

  // Catches the help letting a key through to the bundles behind it: the
  // help is a modal layer, so Enter there opens no bundle.
  it('holds the bundle keys while the help is open', async () => {
    const view = await render();
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      const table = view.captureCharFrame();
      await pressAlt(view, '?');
      await view.press(() => view.mockInput.pressEnter());
      await view.pressEscape();
      expect(view.captureCharFrame()).toBe(table);
    } finally {
      await view.dispose();
    }
  });

  it('shows the back-out preview in place of the table with the reason for each kept package, ignores Enter, and y backs it out', async () => {
    const view = await render();
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      // team: curl and wget are not macup's, so they stay; fd, which macup
      // installed and the moved definition drops, comes off.
      await down(view, 7);
      await pressAlt(view, 'x');
      await view.answer();

      const preview = view.captureCharFrame().split('\n');
      expect(view.captureCharFrame()).not.toMatch(/Bundle +Source/);
      expect(view.captureCharFrame()).toContain('Back out team');
      for (const kept of ['curl', 'wget']) {
        const at = preview.findIndex((l) =>
          new RegExp(`brew +${kept} \\(formula\\) +kept`).test(l),
        );
        expect(at).toBeGreaterThan(-1);
        expect(preview[at + 1]).toContain('→ not installed by macup');
      }
      expect(preview.join('\n')).toMatch(/brew +fd \(formula\) +planned/);
      expect(preview.join('\n')).toContain('Drops team from bundles: in the applist.');

      // A bare Enter must not delete software (ADR 0039): the back-out takes y.
      await view.press(() => view.mockInput.pressEnter());
      await view.answer();
      expect(view.captureCharFrame()).toContain('Back out team');
      expect(await view.applist()).toBe(BUNDLED.applist as string);

      await view.press(() => view.mockInput.pressKey('y'));
      await view.answer();
      expect(view.captureCharFrame()).toMatch(/Bundle +Source/);
      expect(await view.applist()).toContain('bundles: [ stack, editors ]');
    } finally {
      await view.dispose();
    }
  });

  it('runs nothing when Escape drops an install preview', async () => {
    const view = await render();
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      await down(view, 6);
      await pressAlt(view, 'i');
      await view.answer();
      expect(view.captureCharFrame()).toContain('Install stack');

      await view.pressEscape();
      await view.answer();
      expect(body(view)[0]).toMatch(/Bundle +Source/);
      // No verb started: the drawer and the activity line never said one.
      expect(view.captureCharFrame()).not.toContain('Installing');
      expect(await view.applist()).toBe(BUNDLED.applist as string);
      const printed: string[] = [];
      view.session.printReport(false, (text) => printed.push(text));
      expect(printed).toEqual([]);
    } finally {
      await view.dispose();
    }
  });

  it('says it is reading until the read answers, then lists the starter bundles an empty applist has not adopted', async () => {
    const view = await renderDashboard(120, 30);
    try {
      // Escape closes the loading card, then BUNDLES is the last tab (#446).
      await view.pressEscape();
      await view.press(() => view.mockInput.pressTab({ shift: true }));
      expect(view.captureCharFrame()).toContain('Reading bundles');

      await view.answer();
      const rows = body(view).filter((l) => /built-in/.test(l));
      expect(rows).toEqual([
        expect.stringMatching(/cli-essentials +built-in +10 .*○ Not adopted/),
        expect.stringMatching(/design +built-in +3 .*○ Not adopted/),
        expect.stringMatching(/web-dev +built-in +7 .*○ Not adopted/),
      ]);
    } finally {
      await view.dispose();
    }
  });
});
