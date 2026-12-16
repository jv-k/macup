// The BUNDLES tab (#350, variant C of the verdict on #29): the bundle table
// beside the bundle card for the bundle at the cursor (layout H), Enter into
// the card's packages and the Actions menu there, the card floating where it
// cannot dock, and Escape back. The fixture holds stand-alone bundles that
// share packages (ADR 0097), a moved bundle with a surplus package (team),
// and a shadowed name (the editors file, under the inline editors).
// The three starter bundles sort in among them, adopted or not (ADR 0095,
// #675): cli-essentials and design before editors, web-dev last.

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import { BUNDLED, TAB, type View, openTab, pressAlt, renderDashboard, toBundle } from './harness';

const render = (width = 120) => renderDashboard(width, 30, BUNDLED);

/** Where the bundle list's card meets the docked bundle card on a line. */
const SEAM = /│ │|╯ ╰|╮ ╭/;

/** The frame's lines from the bundle table's head down, each split into the list's part and the docked card's. */
const halves = (view: View): (readonly [list: string, card: string])[] => {
  const lines = view.captureCharFrame().split('\n');
  const head = lines.findIndex((l) => /Bundle +Source/.test(l));
  // Each line without the screen's padding and the cards' outer sides.
  return lines.slice(head).map((l) => {
    const [list = '', card = ''] = l.slice(2, -2).split(SEAM);
    return [list.trimEnd(), card.trimEnd()] as const;
  });
};
const listLines = (view: View): string[] => halves(view).map(([list]) => list);
const cardLines = (view: View): string[] => halves(view).map(([, card]) => card);

describe('bundles tab', () => {
  it('lists each bundle with its source, counts and status, beside the card for the bundle at the cursor', async () => {
    // Wide enough for every column of the list beside the card.
    const view = await render(200);
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      await toBundle(view, 'stack');
      expect(view.captureCharFrame()).toMatchSnapshot();

      const rows = listLines(view);
      expect(rows[0]).toMatch(/Bundle +Source +Packages +Installed +Outdated +Status$/);
      expect(rows.find((l) => l.includes('stack'))).toMatch(
        /stack +file +6 +5\/6 +↑3 +! 5\/6 installed/,
      );
      expect(rows.find((l) => l.includes('team'))).toMatch(/team +file +2 +1\/2 +! Moved \+1 −1/);
      expect(rows.filter((l) => l.includes('editors'))).toEqual([
        expect.stringMatching(/editors +inline +1 +1\/1 +✔ Fully realized/),
        expect.stringMatching(/editors +file +1 +1\/1 +↑1 +• Shadowed/),
      ]);
      expect(rows.find((l) => /^\W*base/.test(l))).toMatch(
        /base +file +2 +2\/2 +↑1 +○ Not adopted/,
      );

      // The card: the bundle's facts, then its packages with a Tracked column.
      // Docked beside the list, it leaves out the Status, the Source and the
      // installed count the list's row already says.
      const card = () => cardLines(view).join('\n');
      expect(card()).not.toMatch(/Status +!/);
      expect(card()).not.toMatch(/Source +file/);
      expect(card()).toMatch(/Packages +6, 3 outdated/);
      expect(card()).toMatch(/Where +~\/config\/macup\/bundles\/stack\.yaml/);
      expect(card()).toMatch(/Name +.*Tracked +Status/);
      expect(card()).toMatch(new RegExp(`git +.*${GLYPHS.success} +↓ Outdated`));
      // The card follows the cursor, and says why a bundle is in its state.
      await toBundle(view, 'editors', 'file');
      expect(card()).toContain('Shadowed by the nearer definition: inline in ~/applist.yaml');
      await toBundle(view, 'team');
      expect(card()).toContain('Moved since it was last installed: adds wget, drops fd, surplus');
    } finally {
      await view.dispose();
    }
  });

  // Catches an Enter that leaves the cursor in the list, a card that keeps
  // the first package's menu as the cursor moves, an Info entry in the
  // menu of a package the card already shows, and an Escape that leaves
  // the cursor in the card.
  it('moves the cursor into the card on Enter, opens the Actions menu with no Info entry on Enter there, and goes back on Escape', async () => {
    const view = await render();
    try {
      await openTab(view, TAB.bundles);
      await view.answer();
      await toBundle(view, 'stack');
      await view.press(() => view.mockInput.pressEnter());
      expect(view.captureCharFrame()).toMatchSnapshot();
      const names = () =>
        cardLines(view)
          .map((l) => l.match(/^ *❯? +(\S+) +(?:✔ +)?[↓✔•] /)?.[1])
          .filter(Boolean);
      expect(names()).toEqual(['git', 'ripgrep', 'jq', 'typescript', 'prettier', 'eslint']);
      // The list keeps its cursor on stack while the card has its own.
      expect(listLines(view).find((l) => l.trimStart().startsWith('❯'))).toContain('stack');
      expect(cardLines(view).find((l) => l.trimStart().startsWith('❯'))).toContain('git');

      await view.press(() => view.mockInput.pressArrow('down'));
      await view.press(() => view.mockInput.pressEnter());
      const menu = view.captureCharFrame();
      expect(menu).toContain('Actions for: ripgrep');
      expect(menu).toContain('Reinstall');
      expect(menu).not.toMatch(/│ +Info +│/);
      await view.pressEscape();

      await view.pressEscape();
      expect(cardLines(view).find((l) => l.trimStart().startsWith('❯'))).toBeUndefined();
      expect(listLines(view).find((l) => l.trimStart().startsWith('❯'))).toContain('stack');
    } finally {
      await view.dispose();
    }
  });

  // Catches an Enter that does nothing where the card cannot dock: a
  // terminal too narrow for it, or a card the person closed with alt+I, and
  // a floating card drawn through the Actions menu over it.
  it.each([
    { where: 'a terminal too narrow for the card', width: 100, close: false },
    { where: 'a card the person closed', width: 120, close: true },
  ])(
    'opens the card as a floating window on Enter at $where, and Escape closes it',
    async ({ width, close }) => {
      const view = await render(width);
      try {
        await openTab(view, TAB.bundles);
        await view.answer();
        await toBundle(view, 'stack');
        if (close) await pressAlt(view, 'I');
        const list = view.captureCharFrame();
        expect(list).not.toContain(`${GLYPHS.close} INFO`);

        await view.press(() => view.mockInput.pressEnter());
        const frame = view.captureCharFrame();
        expect(frame).toContain('─ Info stack ─');
        expect(frame).toMatch(/Status +! 5\/6 installed/);
        expect(frame).toMatch(/❯ +git /);
        // The Actions menu floats on the card's layer, so the card steps aside under it.
        await view.press(() => view.mockInput.pressEnter());
        expect(view.captureCharFrame()).toContain('Actions for: git');
        expect(view.captureCharFrame()).not.toContain('─ Info stack ─');
        await view.pressEscape();
        expect(view.captureCharFrame()).toBe(frame);
        await view.pressEscape();
        expect(view.captureCharFrame()).toBe(list);
      } finally {
        await view.dispose();
      }
    },
  );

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
      await toBundle(view, 'team');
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
      // The back-out runs in the run window, which names it once it ends (layout H).
      expect(view.captureCharFrame()).toContain('─ Back out finished ─');
      await view.pressEscape();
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
      await toBundle(view, 'stack');
      await pressAlt(view, 'i');
      await view.answer();
      expect(view.captureCharFrame()).toContain('Install stack');

      await view.pressEscape();
      await view.answer();
      expect(listLines(view)[0]).toMatch(/Bundle +Source/);
      // No verb started: the run window and the activity line never said one.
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
    // Wide enough for every column of the list beside the card.
    const view = await renderDashboard(200, 30);
    try {
      // Escape closes the loading card, then BUNDLES is the last tab (#446).
      await view.pressEscape();
      await view.press(() => view.mockInput.pressTab({ shift: true }));
      expect(view.captureCharFrame()).toContain('READING BUNDLES…');

      await view.answer();
      const rows = listLines(view).filter((l) => /built-in/.test(l));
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
