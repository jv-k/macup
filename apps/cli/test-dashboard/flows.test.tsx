// The Dashboard's flows end to end at 120x40 (#447): find an outdated package
// and update it, track a package from the full list, untrack one, open a
// bundle and back it out, and run the doctor. Each step is a click on text
// the frame shows, a row, a tab, a button or a key hint, so a flow passes
// only when the screen alone says what to do next, without the help. Each
// flow ends on the frame, and the applist where it changes, that shows it
// worked.

import { describe, expect, it } from 'bun:test';
import { GLYPHS } from '../src/ui/theme';
import {
  BUNDLED,
  type RenderOptions,
  type View,
  gesture,
  locate,
  renderDashboard,
} from './harness';

/** One flow: what it starts from, the text clicked at each step, and what shows it worked. */
interface Flow {
  readonly name: string;
  readonly options?: RenderOptions;
  readonly clicks: readonly string[];
  /** What the frame shows once the last step has answered. */
  readonly shows: RegExp;
  /** What the applist holds once the flow has run, when the flow changes it. */
  readonly applist?: string;
}

const FLOWS: readonly Flow[] = [
  {
    name: 'finds an outdated package and updates it',
    clicks: ['typescript', 'button:Update'],
    shows: /✔ Updated: typescript/,
  },
  {
    name: 'tracks a package from the full list',
    clicks: ['All installed', 'jq', 'button:Track'],
    // The run window says what the track did (layout H).
    shows: /✔ Tracked: jq \(brew formulas\)/,
    applist: 'formulas: [ git, ripgrep, jq ]',
  },
  {
    name: 'untracks one',
    clicks: ['ripgrep', 'button:Untrack', 'y Untrack'],
    shows: /─ Untrack finished ─/,
    applist: 'formulas: [ git ]',
  },
  // The BUNDLES tab sits on its own at the right end of the folder tabs
  // (layout H). Enter moves the cursor into the bundle card, and the Actions
  // row's Back out button acts on the bundle. Backing team out removes fd,
  // which macup installed for it, keeps curl and wget, and drops team from
  // the applist's bundles.
  {
    name: 'opens a bundle and backs it out',
    options: BUNDLED,
    clicks: ['+ BUNDLES', 'team', 'enter Open', `${GLYPHS.undo} Back out`, 'y Back out'],
    shows: /✔ Removed: fd/,
    applist: 'bundles: [ stack, editors ]',
  },
  {
    name: 'runs the doctor',
    clicks: ['Doctor'],
    shows: /3 passed, 1 warning, 1 error/,
  },
];

/**
 * The cell where the Actions row's button `label` starts: the row above the
 * shortcuts bar, where a label stands alone between runs of spaces, so
 * Update does not match Update all.
 */
function button(view: View, label: string): { x: number; y: number } {
  const lines = view
    .captureCharFrame()
    .split('\n')
    .filter((line) => line.trim() !== '');
  const y = lines.length - 2;
  const at = new RegExp(`(?<= {2})${label}(?= {2}|$)`).exec(lines[y] ?? '');
  if (at === null) throw new Error(`The Actions row has no ${label} button`);
  return { x: at.index, y };
}

describe('the flows, from the screen alone', () => {
  it.each(FLOWS)('$name', async ({ options, clicks, shows, applist }) => {
    const view = await renderDashboard(120, 40, options);
    try {
      await view.answer();
      for (const text of clicks) {
        const at = text.startsWith('button:') ? button(view, text.slice(7)) : locate(view, text);
        await gesture(view, (m) => m.click(at.x, at.y));
        await view.answer();
      }
      expect(view.captureCharFrame()).toMatch(shows);
      if (applist !== undefined) expect(await view.applist()).toContain(applist);
    } finally {
      await view.dispose();
    }
  });
});
