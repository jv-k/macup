// The dashboard's package table (ADR 0064, #261): tracked packages show at
// once from the applist while every backend is checked, each backend's rows
// fill in or fail as its check answers, and r checks every backend again.
// Frames of the table in the checking, loaded and failed states.

import { describe, expect, it } from 'bun:test';
import { APPLIST, TAB, cursorLine, pressAlt, renderDashboard, tabTo } from './harness';

describe('package table', () => {
  it.each([
    // Before any backend answers: every tracked package, checking.
    ['checking', 0, false],
    // brew answers from its recording.
    ['loaded', 1, true],
    // pnpm has no recording, so its check fails and its row says why.
    ['failed', 3, true],
  ])('draws the table %s', async (_state, tabs, answered) => {
    const view = await renderDashboard(120, 24);
    try {
      if (answered) await view.answer();
      await view.press(() => {
        for (let i = 0; i < tabs; i++) view.mockInput.pressTab();
      });
      expect(view.captureCharFrame()).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  it('keeps every column in line under wide package names, CJK and emoji', async () => {
    // One name wider than the name column, cut where a wide character would
    // straddle the edge, and one short name with an emoji in it.
    const applist = APPLIST.replace(
      'npm: [typescript]',
      'npm: [typescript, 漢字パッケージマネージャー, party-🎉]',
    );
    const view = await renderDashboard(80, 24, { applist });
    try {
      // Escape closes the loading card over the rows while they are checked (#446).
      await view.pressEscape();
      const lines = view.captureCharFrame().split('\n');
      // Columns measured in terminal cells, by Bun's own width table.
      const cellsTo = (line: string, text: string) =>
        Bun.stringWidth(line.slice(0, line.indexOf(text)));
      const at = lines.findIndex((l) => l.includes('Plugin'));
      const head = lines[at] as string;
      const rows = lines.slice(at + 1).filter((l) => / (brew|npm|pnpm) .*◐ Checking/.test(l));
      expect(rows.map((l) => l.match(/(漢字|🎉)/)?.[1]).filter(Boolean)).toEqual(['漢字', '🎉']);
      for (const row of rows) {
        const backend = row.match(/ (brew|npm|pnpm) /)?.[1] as string;
        expect(cellsTo(row, ` ${backend} `) + 1, row).toBe(cellsTo(head, 'Plugin'));
        expect(cellsTo(row, '◐ Checking'), row).toBe(cellsTo(head, 'State'));
      }
    } finally {
      await view.dispose();
    }
  });

  // The rule `update`, `outdated` and `check` hold a package back by (#734).
  // git is outdated in brew's recording, at 2.40.0 with 2.43.0 out.
  it.each([
    ['skipped', 'skip:\n  brew: [git]\n', '- Skipped'],
    ['pinned', 'pins:\n  brew:\n    git: 2.40.0\n', '≤ Pinned'],
  ])(
    'shows a %s outdated package as held back, and leaves it out of Update all',
    async (_held, policy, state) => {
      const view = await renderDashboard(120, 40, { applist: `${APPLIST}${policy}` });
      try {
        await view.answer();
        const frame = view.captureCharFrame();
        const git = frame.split('\n').find((line) => / git /.test(line)) ?? '';
        expect(git).toContain(state);
        expect(git).not.toContain('Outdated');
        expect(frame).toContain('Update all 4');
        expect(frame).toContain('Checked 5 plugins, 4 outdated');
        // brew's own tab counts it neither.
        await tabTo(view, TAB.brew);
        expect(view.captureCharFrame()).toContain('Update all 0');
      } finally {
        await view.dispose();
      }
    },
  );

  it('checks every backend again on alt+r, back to checking until they answer', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      view.hold();
      await pressAlt(view, 'r');
      expect(view.captureCharFrame()).toContain('Checking 9 of 9 plugins');
      expect(view.captureCharFrame()).not.toContain('Outdated');

      await view.answer();
      expect(view.captureCharFrame()).toContain('Checked 5 plugins, 5 outdated');
    } finally {
      await view.dispose();
    }
  });

  it('moves the cursor with the arrow keys', async () => {
    const view = await renderDashboard(120, 24);
    try {
      await view.answer();
      await view.press(() => view.mockInput.pressArrow('down'));
      expect(cursorLine(view)).toMatch(/ripgrep +brew +14\.0\.0 .*✔ Current/);
    } finally {
      await view.dispose();
    }
  });

  it('keeps the cursor on the first row when an arrow key met an empty table', async () => {
    const view = await renderDashboard(120, 24);
    try {
      // XCODE has no applist keys, so its table is empty until its check answers.
      await view.pressEscape();
      await view.press(() => {
        for (let i = 0; i < 8; i++) view.mockInput.pressTab();
      });
      await view.press(() => view.mockInput.pressArrow('down'));
      await view.answer();
      expect(view.captureCharFrame()).toContain('❯   Xcode');
    } finally {
      await view.dispose();
    }
  });
});
