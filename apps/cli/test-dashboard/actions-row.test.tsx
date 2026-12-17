// Layout H: the Actions row drawn. Its buttons on a package tab and on
// BUNDLES, their fills, their split beside a docked Info card or bundle card, the progress on
// the button of a verb whose window is closed, the middle's hint, and the
// Display row that holds Update and Update all on a screen too short for the
// row. Which buttons show and when they are dead is proved under vitest
// (`test/unit/dashboard/actions-row.test.ts`).

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import {
  BUNDLED,
  TAB,
  type View,
  gesture,
  locate,
  openTab,
  pressAlt,
  renderDashboard,
  toBundle,
  toggleShortcuts,
} from './harness';

/** The Actions row: the row that holds Rescan. */
const actionsRow = (view: View): string =>
  view
    .captureCharFrame()
    .split('\n')
    .find((line) => line.includes('Rescan')) ?? '';

/** The fill behind `text` on the Actions row. */
function fillOf(view: View, text: string): string | undefined {
  const y = locate(view, 'Rescan').y;
  const spans = view.captureSpans().lines[y]?.spans ?? [];
  const start = spans
    .map((s) => s.text)
    .join('')
    .indexOf(text);
  let at = 0;
  for (const span of spans) {
    if (start >= at && start < at + span.text.length)
      return `#${span.bg
        .toInts()
        .slice(0, 3)
        .map((n) => n.toString(16).padStart(2, '0'))
        .join('')}`;
    at += span.text.length;
  }
  return undefined;
}

/** The Display row: the row under the Display card's top edge. */
const displayRow = (view: View): string => {
  const lines = view.captureCharFrame().split('\n');
  return lines[lines.findIndex((line) => line.includes('─ Display ─')) + 1] ?? '';
};

/** Monokai Modern's fills: green, orange, red, and the faint cap fill. */
const FILL = { good: '#a9dc76', warning: '#fc9867', bad: '#ff6188', cap: '#403e41' };

describe('the Actions row (layout H)', () => {
  it("shows a package tab's buttons, and BUNDLES' in their place", async () => {
    const view = await renderDashboard(120, 40, BUNDLED);
    try {
      await view.answer();
      // Each label sits in its fill between the pill's ends.
      expect(actionsRow(view)).toMatch(/Rescan.*Update all \d+.*Untrack.*Update/);
      await openTab(view, TAB.bundles);
      await view.answer();
      expect(actionsRow(view)).toMatch(
        new RegExp(`Rescan.*${GLYPHS.down} Install bundle.*${GLYPHS.undo} Back out`),
      );
      expect(actionsRow(view)).not.toContain('Update');
    } finally {
      await view.dispose();
    }
  });

  // Catches a label cut to `Update all…` at 80 columns, which hides the
  // whole word for a count the tab's marker already gives.
  it('drops the count from Update all before it cuts the label', async () => {
    const view = await renderDashboard(80, 24, BUNDLED);
    try {
      await view.answer();
      const row = actionsRow(view);
      expect(row).toContain('Update all');
      expect(row).not.toMatch(/Update all \d/);
      expect(row).not.toContain(`Update all${GLYPHS.ellipsis}`);
    } finally {
      await view.dispose();
    }
  });

  // Catches a fill that drifts from the risk scheme as the row draws it:
  // Update and Install bundle good, Update all warning, Untrack and Back out
  // bad, and Rescan and Track on the faint fill.
  it('fills each button by what it does', async () => {
    const view = await renderDashboard(120, 40, BUNDLED);
    try {
      await view.answer();
      const fills = () => ({
        rescan: fillOf(view, 'Rescan'),
        all: fillOf(view, 'Update all'),
        untrack: fillOf(view, 'Untrack'),
      });
      expect(fills()).toEqual({ rescan: FILL.cap, all: FILL.warning, untrack: FILL.bad });
      await pressAlt(view, 'a');
      expect(fillOf(view, 'Track')).toBe(FILL.cap);
      await pressAlt(view, 'a');
      await openTab(view, TAB.bundles);
      await view.answer();
      // team is adopted, so Back out is live on it.
      await toBundle(view, 'team');
      expect(fillOf(view, 'Install bundle')).toBe(FILL.good);
      expect(fillOf(view, 'Back out')).toBe(FILL.bad);
    } finally {
      await view.dispose();
    }
  });

  // Catches a row that keeps every button on the left, or under the list,
  // while the Info card or the bundle card docks beside it.
  it('puts Rescan and Update all under the list, and the rest under a docked Info card or bundle card', async () => {
    const view = await renderDashboard(200, 60);
    try {
      await view.answer();
      await pressAlt(view, 'I');
      await view.answer();
      const card = locate(view, '$ brew info git').x;
      expect(locate(view, 'Update all').x).toBeLessThan(card);
      expect(locate(view, 'Untrack').x).toBeGreaterThanOrEqual(card);

      await openTab(view, TAB.bundles);
      await view.answer();
      // The bundle card's left edge, where the two cards' bottom edges meet.
      const side = locate(view, '╯ ╰').x + 2;
      expect(locate(view, 'Rescan').x).toBeLessThan(side);
      expect(locate(view, 'Install bundle').x).toBeGreaterThan(side);
      expect(locate(view, 'Back out').x).toBeGreaterThan(side);
    } finally {
      await view.dispose();
    }
  });

  // Catches a button that does not show its verb running with the window
  // closed, a bar filled before any step ends, a click on it that does
  // nothing, and an alt+o that does not open the window again.
  it('shows the run on the button of a verb whose window is closed, and opens the window on a click or alt+o', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await openTab(view, TAB.npm);
      await view.answer();
      view.hold();
      await pressAlt(view, 'u');
      expect(view.captureCharFrame()).toContain('─ Updating ─');
      await view.pressEscape();
      expect(actionsRow(view)).toContain(`Update${GLYPHS.ellipsis}`);
      expect(actionsRow(view)).not.toContain(`Update all 1${GLYPHS.ellipsis}`);
      // Its one step is running, so none has ended: the whole bar is still to do.
      expect(fillOf(view, `Update${GLYPHS.ellipsis}`)).toBe(FILL.cap);

      const button = locate(view, 'Untrack');
      const update = actionsRow(view).lastIndexOf('Update');
      await gesture(view, (m) => m.click(update, button.y));
      expect(view.captureCharFrame()).toContain('─ Updating ─');

      await view.pressEscape();
      await pressAlt(view, 'o');
      expect(view.captureCharFrame()).toContain('─ Updating ─');
      await view.answer();
      expect(view.captureCharFrame()).toContain('─ Update finished ─');
    } finally {
      await view.dispose();
    }
  });

  // Catches a hint that shows while the shortcuts bar does, or is missing
  // while it is hidden, and a BUNDLES row that puts the hint where its
  // activity line goes.
  it('shows the hint to hold Alt while Shortcuts is off, and the activity line there on BUNDLES', async () => {
    // Over the kitty protocol, where a held Alt shows the bar, so Shortcuts
    // starts off. The row holds five buttons since Search joined it (ADR
    // 0107), so the full hint fits from 140 columns, as the owner chose.
    const view = await renderDashboard(140, 40, { ...BUNDLED, kitty: true });
    try {
      await view.answer();
      expect(actionsRow(view)).toContain('Hint: hold down alt');
      await toggleShortcuts(view);
      expect(actionsRow(view)).not.toContain('Hint');
      await toggleShortcuts(view);
      await openTab(view, TAB.bundles);
      await view.answer();
      expect(actionsRow(view)).not.toContain('Hint');
      expect(actionsRow(view)).toContain('Checked');
    } finally {
      await view.dispose();
    }
  });

  // Catches a short screen that loses Update and Update all with the row, and
  // the standard terminal that gives the Actions row the table's rows.
  it.each([
    { size: '120x13', width: 120, height: 13, row: false },
    { size: '80x24', width: 80, height: 24, row: true },
  ])('fits $size', async ({ width, height, row }) => {
    const view = await renderDashboard(width, height);
    try {
      await view.answer();
      await pressAlt(view, 'a');
      const frame = view.captureCharFrame();
      expect(frame.includes('Rescan')).toBe(row);
      if (row) {
        // At least ten package rows on the ALL tab, under the column heads.
        const rows = frame
          .split('\n')
          .filter((line) => /^ │ .*(brew|npm|pnpm|appstore|xcode|system) /.test(line));
        expect(rows.length).toBeGreaterThanOrEqual(10);
      } else expect(displayRow(view)).toMatch(/Update +Update all \d+/);
    } finally {
      await view.dispose();
    }
  });
});
