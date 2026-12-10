// The package card of layout H (ADR 0100): no title, the cursor's place in
// its bottom edge, and the Display card at its top. The Display row holds the
// Tracked and All installed segments, the subtype control where the plugin
// has subtypes, the filter pill, the marked chip and the activity line, and
// alt+e steps the subtype control. The column heads are bold and underlined,
// and an outdated row points from its installed version with an arrow. The
// subtype rule on the row's field is proved under vitest
// (`test/unit/dashboard/rows.test.ts`).

import { describe, expect, it } from 'bun:test';
import { TextAttributes } from '@opentui/core';
import { GLYPHS } from '../src/ui/theme';
import {
  TAB,
  type View,
  cursorLine,
  gesture,
  locate,
  openTab,
  pressAlt,
  renderDashboard,
  typeText,
} from './harness';

/** The Display row: the row under the Display card's top edge. */
const displayRow = (view: View): string => {
  const lines = view.captureCharFrame().split('\n');
  return lines[lines.findIndex((line) => line.includes('─ Display ─')) + 1] ?? '';
};

/** The package card's bottom edge, which holds the cursor's place. */
const bottomEdge = (view: View): string =>
  view
    .captureCharFrame()
    .split('\n')
    .find((line) => /^ ╰─.*╯ $/.test(line) && !line.includes('Selected')) ?? '';

describe('the package card (layout H)', () => {
  it.each([
    { tab: 'brew', index: TAB.brew, subtypes: 'All 3  Formulas 2  Casks 1' },
    { tab: 'npm', index: TAB.npm, subtypes: undefined },
  ])(
    'draws the Display row on the $tab tab, its subtype control only where the plugin has subtypes',
    async ({ index, subtypes }) => {
      // Wide enough for every part of the row at once.
      const view = await renderDashboard(200, 30);
      try {
        await openTab(view, index);
        await view.press(() => view.mockInput.pressKey(' '));
        await typeText(view, 'r');

        const row = displayRow(view);
        expect(row).toMatch(/Tracked \d+ +All installed \d+/);
        expect(row).toContain(`${GLYPHS.close} Filter: r`);
        expect(row).toContain(`${GLYPHS.close} 1 selected`);
        expect(row).toContain('Checked 5 plugins');
        if (subtypes === undefined) expect(row).not.toMatch(/ All \d/);
        else expect(row).toContain(subtypes);
      } finally {
        await view.dispose();
      }
    },
  );

  // Catches alt+e that steps nothing, a subtype told by the row's key rather
  // than its field, a step that drops the filter or leaves the cursor where
  // it was, and a key the hint line does not name.
  it('steps the subtype control on alt+e, keeps the filter and puts the cursor on the first row', async () => {
    const view = await renderDashboard(200, 30);
    try {
      await openTab(view, TAB.brew);
      await typeText(view, 'i');
      await view.press(() => view.mockInput.pressArrow('down'));
      expect(view.captureCharFrame()).toContain('alt+e Subtype');

      await pressAlt(view, 'e');
      expect(bottomEdge(view)).toContain(' 1 / 2 ');
      expect(cursorLine(view)).toContain('git');
      expect(view.captureCharFrame()).not.toContain('iterm2');
      expect(displayRow(view)).toContain(`${GLYPHS.close} Filter: i`);

      await pressAlt(view, 'e');
      expect(bottomEdge(view)).toContain(' 1 / 1 ');
      expect(cursorLine(view)).toContain('iterm2');

      await pressAlt(view, 'e');
      expect(bottomEdge(view)).toContain(' 1 / 3 ');
    } finally {
      await view.dispose();
    }
  });

  // Catches a control dropped from a narrow row while the table still shows
  // only its half, and a short control whose click does not step it.
  it('shows only the half a control shows the rows of where the row has no room for all of it', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await openTab(view, TAB.brew);
      await pressAlt(view, 'e');
      expect(displayRow(view)).toContain(' Formulas 2 ');
      expect(displayRow(view)).not.toContain('Casks');

      const formulas = locate(view, 'Formulas 2');
      await gesture(view, (m) => m.click(formulas.x, formulas.y));
      expect(displayRow(view)).toContain(' Casks 1 ');
      expect(cursorLine(view)).toContain('iterm2');
    } finally {
      await view.dispose();
    }
  });

  // Catches a question cut short by the parts beside it, so the person must
  // answer y or n to words they cannot read.
  it('gives a question on the activity line the room of the parts beside it', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await openTab(view, TAB.npm);
      await typeText(view, 't');
      await pressAlt(view, 't');

      const row = displayRow(view);
      expect(row).toContain('! Untrack typescript? Nothing is uninstalled.');
      expect(row).not.toContain('Tracked');
      expect(row).toContain('Update all');
    } finally {
      await view.dispose();
    }
  });

  // Catches an update that throws the person off the tab when the package
  // it changes is under a subtype the tab does not show.
  it('shows every subtype, rather than leave the tab, to follow a package under another subtype', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await openTab(view, TAB.brew);
      await view.press(() => view.mockInput.pressKey(' '));
      await pressAlt(view, 'e');
      await pressAlt(view, 'e');
      expect(cursorLine(view)).toContain('iterm2');
      // The verb waits behind the gate, so the frame is taken while it runs.
      view.hold();
      await pressAlt(view, 'u');
      // Escape closes the Update window over the table while the update runs.
      await view.pressEscape();

      expect(cursorLine(view)).toMatch(/git .*Updating/);
      expect(bottomEdge(view)).toContain(' / 3 ');
      expect(view.captureCharFrame().split('\n')[0]).toContain('BREW');
      await view.answer();
    } finally {
      await view.dispose();
    }
  });

  // Catches a cross that clears nothing, or the wrong one: the filter's
  // clearing the marks, or the chip's the filter.
  it("clears the filter on a click on the pill's cross, and the marks on the chip's", async () => {
    const view = await renderDashboard(200, 30);
    try {
      await openTab(view, TAB.brew);
      await view.press(() => view.mockInput.pressKey(' '));
      await typeText(view, 'r');

      const pill = locate(view, `${GLYPHS.close} Filter: r`);
      await gesture(view, (m) => m.click(pill.x, pill.y));
      expect(displayRow(view)).not.toContain('Filter:');
      expect(displayRow(view)).toContain(`${GLYPHS.close} 1 selected`);

      const chip = locate(view, `${GLYPHS.close} 1 selected`);
      await gesture(view, (m) => m.click(chip.x, chip.y));
      expect(displayRow(view)).not.toContain('selected');
      expect(view.captureCharFrame()).not.toContain('Update 1 marked');
    } finally {
      await view.dispose();
    }
  });

  // Catches a title back in the card's top edge, and a place left in the
  // Display row or missing from the bottom edge.
  it("has no title, and puts the cursor's place in its bottom edge", async () => {
    const view = await renderDashboard(120, 24);
    try {
      await openTab(view, TAB.brew);
      await view.press(() => view.mockInput.pressArrow('down'));
      const edge = view.captureCharFrame().split('\n')[3] ?? '';

      expect(edge).not.toMatch(/─ \S/);
      expect(bottomEdge(view)).toMatch(/─ 2 \/ 3 ─+╯ $/);
      expect(displayRow(view)).not.toContain('2 / 3');
    } finally {
      await view.dispose();
    }
  });

  // Catches a head drawn plain, and an underline that runs on into the gap
  // before the next column.
  it('draws each column head bold and underlined, up to the gap before the next column', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await openTab(view, TAB.brew);
      const head = view
        .captureCharFrame()
        .split('\n')
        .find((line) => line.includes('Installed')) as string;
      const span = head.slice(head.indexOf('Installed'), head.indexOf('Latest') + 'Latest'.length);
      const under = TextAttributes.BOLD | TextAttributes.UNDERLINE;

      expect(
        view.styleOf(span).map((run) => [run.text.trim(), run.text.length, run.attributes]),
      ).toEqual([
        ['Installed', span.length - 'Latest'.length - 2, under],
        ['', 2, 0],
        ['Latest', 'Latest'.length, under],
      ]);
    } finally {
      await view.dispose();
    }
  });

  // Catches an outdated row with no arrow, or one out of the warning colour.
  it("ends an outdated row's Installed cell with an arrow in the warning colour", async () => {
    const view = await renderDashboard(120, 24);
    try {
      await openTab(view, TAB.brew);

      expect(cursorLine(view)).toMatch(/git +2\.40\.0 → +2\.43\.0/);
      // Monokai Modern's warning colour.
      expect(view.styleOf(`2.40.0 ${GLYPHS.arrow}`).at(-1)).toMatchObject({
        text: ` ${GLYPHS.arrow}`,
        fg: '#fc9867',
      });
    } finally {
      await view.dispose();
    }
  });
});
