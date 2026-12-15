// The dashboard's blank, loading and error states (#332, layout H): a plain
// state is its title alone in capitals, and an error or problem state is a
// card titled with the state with the reason inside, in words that name no
// key (#479). How each form draws is in empty-states.test.tsx. A backend's
// check has a time limit, past which its tab is timed out, apart from failed,
// until r checks it again. The Doctor window's own states are in
// windows.test.tsx.

import { describe, expect, it } from 'bun:test';
import { SPINNER_FRAMES } from '../src/ui/theme';
import {
  APPLIST,
  BREW_ONLY,
  NO_SYSTEM_UPDATES,
  type RenderOptions,
  TAB,
  type View,
  pressAlt,
  renderDashboard,
  searchNpm,
  tabTo,
} from './harness';

/** How long one spinner frame shows, and a little more. */
const SPINNER_FRAME_MS = 150;

/**
 * The activity line: the last run of words on the Display row before the
 * Update button (layout H).
 */
const activityLine = (frame: string): string => {
  const rows = frame.split('\n');
  const row = rows[rows.findIndex((line) => line.includes('─ Display ─')) + 1] ?? '';
  return row.slice(0, row.indexOf(' Update ')).trim().split(/ {2,}/).at(-1) ?? '';
};

describe('the blank, loading and error states', () => {
  it.each<{
    state: string;
    options: RenderOptions;
    steps: (view: View) => Promise<void>;
    says: readonly string[];
  }>([
    {
      state: 'nothing tracked on a tab',
      options: { applist: BREW_ONLY },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.npm);
      },
      says: ['NOTHING TRACKED'],
    },
    {
      state: 'a subtype with no rows while the plugin has others',
      options: { applist: BREW_ONLY },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.brew);
        await pressAlt(view, 'e');
        await pressAlt(view, 'e');
      },
      says: ['NO CASKS'],
    },
    {
      state: 'a backend that is not installed',
      options: { applist: BREW_ONLY, missing: ['npm'] },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.npm);
      },
      says: [
        'NOT AVAILABLE',
        'The npm command is not installed. Install it with brew install node, or disable npm in Settings (alt+,).',
      ],
    },
    {
      state: 'a backend whose check failed',
      // pnpm has no recording, so its check fails.
      options: { applist: BREW_ONLY },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.pnpm);
      },
      says: ['CHECK FAILED', 'The pnpm check failed. Fixture miss: pnpm'],
    },
    {
      state: 'a backend that timed out',
      options: { applist: BREW_ONLY, hang: ['npm'], checkTimeoutMs: 20 },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.npm);
      },
      says: ['TIMED OUT', 'The npm check took longer than 1 second.'],
    },
    {
      state: 'System with nothing pending',
      options: { fixtures: NO_SYSTEM_UPDATES },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.system);
      },
      says: ['NO UPDATES AVAILABLE'],
    },
    {
      state: 'the ALL tab while backends are checking',
      options: { applist: '' },
      // Escape closes the loading card over it (#446).
      steps: (view) => view.pressEscape(),
      says: ['CHECKING…'],
    },
    {
      state: 'search on a tab with no searchable target',
      options: {},
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.xcode);
        await pressAlt(view, 's');
      },
      says: ['XCODE has no search. Search from a tab that tracks packages.'],
    },
    {
      state: 'search with no results',
      options: {},
      steps: (view) => searchNpm(view, 'nothing'),
      says: ['NO RESULTS'],
    },
    {
      state: 'a search that failed',
      // No recording answers this query, so the search fails.
      options: {},
      steps: (view) => searchNpm(view, 'zzz'),
      says: ['SEARCH FAILED', 'The npm search failed. Fixture miss'],
    },
  ])('draws $state', async ({ options, steps, says }) => {
    const view = await renderDashboard(120, 24, options);
    try {
      await steps(view);
      const frame = view.captureCharFrame();
      // The gallery keeps each of these frames whole.
      for (const line of says) expect(frame).toContain(line);
    } finally {
      await view.dispose();
    }
  });

  it('turns the spinner while the backends are checked', async () => {
    const view = await renderDashboard(120, 24);
    try {
      // After the first load, a check that runs again shows on the activity line (#446).
      await view.answer();
      view.hold();
      await pressAlt(view, 'r');
      const before = activityLine(view.captureCharFrame());
      // Past one spinner frame: a still glyph would not have moved.
      await view.wait(SPINNER_FRAME_MS);
      const after = activityLine(view.captureCharFrame());

      const frame = SPINNER_FRAMES.indexOf(before.charAt(0));
      expect(before).toStartWith(`${SPINNER_FRAMES[frame]} Checking 9 of 9 plugins`);
      expect(after).toStartWith(
        `${SPINNER_FRAMES[(frame + 1) % SPINNER_FRAMES.length]} Checking 9 of 9 plugins`,
      );
    } finally {
      await view.dispose();
    }
  });
});

describe('the check time limit', () => {
  it('times out a hanging backend apart from a failure, and alt+r checks it again', async () => {
    // Wide enough for the whole activity line on the Display row.
    const view = await renderDashboard(200, 24, { hang: ['npm'], checkTimeoutMs: 20 });
    try {
      await view.answer();
      const all = view.captureCharFrame();
      await tabTo(view, TAB.npm);
      const timedOut = view.captureCharFrame();
      view.unhang();
      view.hold();
      await pressAlt(view, 'r');
      await view.answer();
      const again = view.captureCharFrame();

      expect(timedOut).toMatch(/typescript +◷ Timed out/);
      expect(timedOut).not.toContain('✖ Failed');
      expect(activityLine(all)).toContain('1 timed out: npm');
      // The row at the cursor says why its check did not load.
      expect(activityLine(timedOut)).toContain('The npm check took longer than');
      expect(again).toMatch(/typescript +5\.3\.3 → +5\.4\.0 +↓ Outdated/);
      expect(again).not.toContain('Timed out');
    } finally {
      await view.dispose();
    }
  });
});
