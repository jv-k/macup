// The dashboard's blank, loading and error states (#332): every panel with
// nothing to show draws a short title, one line that says why, and the key
// that helps. A backend's check has a time limit, past which its tab is timed
// out, apart from failed, until r checks it again. The doctor tab shows the
// system box and the doctor's sections, and r runs them again.

import { describe, expect, it } from 'bun:test';
import { SPINNER_FRAMES } from '../src/ui/theme';
import { APPLIST, type RenderOptions, renderDashboard } from './harness';

/** The tabs in bar order: ALL, the backends in registry order, then DOCTOR. */
const TAB = { npm: 2, pnpm: 3, xcode: 8, system: 9 } as const;

/** How long one spinner frame shows, and a little more. */
const SPINNER_FRAME_MS = 150;

/** The applist with nothing tracked under npm or pnpm. */
const BREW_ONLY = 'brew:\n  formulas: [git]\n';

type View = Awaited<ReturnType<typeof renderDashboard>>;

const tabTo = (view: View, tabs: number) =>
  view.press(() => {
    for (let i = 0; i < tabs; i++) view.mockInput.pressTab();
  });

const typeText = async (view: View, text: string) => {
  for (const char of text) await view.press(() => view.mockInput.pressKey(char));
};

/** Search npm for `query` from its tab, and let the search answer. */
const searchNpm = async (view: View, query: string) => {
  await view.answer();
  await tabTo(view, TAB.npm);
  await view.press(() => view.mockInput.pressKey('s'));
  await typeText(view, query);
  view.hold();
  await view.press(() => view.mockInput.pressEnter());
  await view.answer();
};

/** The activity line: two rows above the frame's foot, without the frame's side. */
const activityLine = (frame: string): string => {
  const rows = frame.trimEnd().split('\n');
  return (rows[rows.length - 3] ?? '').slice(1).trim();
};

describe('the blank, loading and error states', () => {
  it.each<{
    state: string;
    options: RenderOptions;
    steps: (view: View) => Promise<void>;
    says: readonly string[];
  }>([
    {
      state: 'nothing tracked on a tab, and the detail strip with nothing selected',
      options: { applist: BREW_ONLY },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.npm);
      },
      says: [
        'Nothing tracked',
        'The applist tracks no npm package yet.',
        'a All installed  s Search',
        'Nothing selected',
        'The package at the cursor shows here.',
      ],
    },
    {
      state: 'a backend that is not installed',
      options: { applist: BREW_ONLY, missing: ['npm'] },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.npm);
      },
      says: [
        'Not available',
        'The npm command is not installed. Install it, or remove npm from the applist.',
        'r Check again',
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
      says: ['Check failed', 'Fixture miss: pnpm', 'r Check again'],
    },
    {
      state: 'a backend that timed out',
      options: { applist: BREW_ONLY, hang: ['npm'], checkTimeoutMs: 20 },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.npm);
      },
      says: ['Timed out', 'The npm check took longer than 1 second.', 'r Check again'],
    },
    {
      state: 'System with nothing pending',
      options: {
        fixtures: [
          {
            cmd: 'softwareupdate',
            args: ['-l'],
            result: {
              stdout:
                'Software Update Tool\n\nFinding available software\nNo new software available.\n',
              stderr: '',
              exitCode: 0,
            },
          },
        ],
      },
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.system);
      },
      says: ['No updates available', 'The system backend has nothing pending.', 'r Check again'],
    },
    {
      state: 'the ALL tab while backends are checking',
      options: { applist: '' },
      steps: async () => {},
      says: ['Checking', 'Waiting for 9 of 9 backends to answer.', 'tab Next tab'],
    },
    {
      state: 'search on a tab with no searchable target',
      options: {},
      steps: async (view) => {
        await view.answer();
        await tabTo(view, TAB.xcode);
        await view.press(() => view.mockInput.pressKey('s'));
      },
      says: ['XCODE has no search. Press s on a tab that tracks packages.'],
    },
    {
      state: 'search with no results',
      options: {},
      steps: (view) => searchNpm(view, 'nothing'),
      says: ['No results', 'No npm package matches "nothing".', 'esc Close'],
    },
    {
      state: 'a search that failed',
      // No recording answers this query, so the search fails.
      options: {},
      steps: (view) => searchNpm(view, 'zzz'),
      says: ['Search failed', 'The npm search failed. Fixture miss', 'esc Close'],
    },
    {
      state: 'the drawer with no output',
      options: {},
      steps: async (view) => {
        await view.answer();
        await view.press(() => view.mockInput.pressKey('o'));
      },
      says: [
        'No output yet',
        'What a verb prints shows here while it runs.',
        'u Update  i Install',
      ],
    },
    {
      state: 'the doctor tab when its checks fail',
      options: { doctorFails: true },
      steps: async (view) => {
        await view.press(() => view.mockInput.pressTab({ shift: true }));
        await view.answer();
      },
      says: ['Doctor failed', 'The config check could not read the applist', 'r Run again'],
    },
  ])('draws $state', async ({ options, steps, says }) => {
    const view = await renderDashboard(120, 24, options);
    try {
      await steps(view);
      const frame = view.captureCharFrame();
      for (const line of says) expect(frame).toContain(line);
      expect(frame).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  it('turns the spinner while the backends are checked', async () => {
    const view = await renderDashboard(120, 24);
    try {
      const before = activityLine(view.captureCharFrame());
      // Past one spinner frame: a still glyph would not have moved.
      await view.wait(SPINNER_FRAME_MS);
      const after = activityLine(view.captureCharFrame());

      expect(before).toStartWith(`${SPINNER_FRAMES[0]} Checking 9 of 9 backends`);
      expect(after).toStartWith(`${SPINNER_FRAMES[1]} Checking 9 of 9 backends`);
    } finally {
      await view.dispose();
    }
  });
});

describe('the check time limit', () => {
  it('times out a hanging backend apart from a failure, and r checks it again', async () => {
    const view = await renderDashboard(120, 24, { hang: ['npm'], checkTimeoutMs: 20 });
    try {
      await view.answer();
      await tabTo(view, TAB.npm);
      const timedOut = view.captureCharFrame();
      view.unhang();
      view.hold();
      await view.press(() => view.mockInput.pressKey('r'));
      await view.answer();
      const again = view.captureCharFrame();

      expect(timedOut).toContain('NPM 1 ◷');
      expect(timedOut).toMatch(/typescript +◷ Timed out/);
      expect(timedOut).not.toContain('✖ Failed');
      expect(activityLine(timedOut)).toContain('1 timed out: npm');
      expect(again).toMatch(/typescript +5\.3\.3 +5\.4\.0 +↑ Outdated/);
      expect(again).not.toContain('Timed out');
    } finally {
      await view.dispose();
    }
  });
});

describe('the doctor tab', () => {
  it('shows the system box and the doctor sections, and r runs them again', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.press(() => view.mockInput.pressTab({ shift: true }));
      await view.answer();
      const report = view.captureCharFrame();
      view.hold();
      await view.press(() => view.mockInput.pressKey('r'));
      const running = view.captureCharFrame();
      await view.answer();

      expect(report).toMatchSnapshot();
      for (const text of [
        '╭─ SYSTEM',
        'Apple M4 Pro (arm64)',
        'brew 4.4.6, npm 10.9.0',
        'ENVIRONMENT',
        '! PATH',
        '↳ Put /opt/homebrew/bin before /usr/bin',
        '1 ok, 1 warning, 1 error',
        'r Run again',
      ])
        expect(report).toContain(text);
      expect(view.doctorRuns()).toBe(2);
      expect(running).toContain('Running checks');
      expect(running).toContain(
        'Checking the environment, the config, every backend and the shell.',
      );
      expect(view.captureCharFrame()).toBe(report);
    } finally {
      await view.dispose();
    }
  });
});
