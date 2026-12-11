// The Settings window (ADR 0099, #697): alt+, or the top bar's Settings
// button opens it over the Dashboard, and each plugin's setting changes on
// the arrows, written to the applist at once. A disabled plugin loses its
// tab, and the folder tabs count it as `+ n disabled`. The tests drive the
// real session and store through the render harness (ADR 0066).

import { describe, expect, it } from 'bun:test';
import { act } from 'react';
import { parse } from 'yaml';
import { GLYPHS } from '../src/ui/theme';
import {
  APPLIST,
  type View,
  gesture,
  locate,
  pressAlt,
  pressKey,
  renderDashboard,
} from './harness';

/** The rows of the folder tabs that hold their labels. */
const LABELS_ROW = 2;

const frame = (view: View): string => view.captureCharFrame();
const labels = (view: View): string => frame(view).split('\n')[LABELS_ROW] as string;
const hintLine = (view: View): string => frame(view).trimEnd().split('\n').at(-1) as string;
/** The window's row for `plugin`, from its name to the end of its settings. */
const settingOf = (view: View, plugin: string): string =>
  (
    frame(view)
      .split('\n')
      .find((line) =>
        new RegExp(
          `[│ ] {0,2}${GLYPHS.cursor}? ${plugin} +[${GLYPHS.mark}${GLYPHS.unmarked}]`,
        ).test(line),
      ) ?? ''
  )
    .replace(/│/g, '')
    .trim();

/** Open Settings, once the first checks have answered, and put its cursor on pip. */
async function settingsOnPip(view: View): Promise<void> {
  await view.answer();
  await pressAlt(view, ',');
  for (let i = 0; i < 3; i++) await view.press(() => view.mockInput.pressArrow('down'));
}

/** Step the setting at the cursor to the right, and let the write land. */
async function stepRight(view: View): Promise<void> {
  await view.press(() => view.mockInput.pressArrow('right'));
  await view.answer();
}

describe('the Settings window', () => {
  it('opens on alt+, and steps pip out of all, then off, then on again, writing each to the applist', async () => {
    const view = await renderDashboard(140, 40);
    try {
      await view.answer();
      expect(hintLine(view)).toContain('alt+, Settings');
      await settingsOnPip(view);
      expect(frame(view)).toContain('─ Settings ─');
      expect(settingOf(view, 'pip')).toContain(`${GLYPHS.cursor} pip`);
      expect(settingOf(view, 'pip')).toContain(`${GLYPHS.mark} Enabled`);

      await stepRight(view);
      expect(settingOf(view, 'pip')).toContain(`${GLYPHS.mark} Not in all`);
      expect(await view.applist()).toContain('skip:\n  all:\n    - pip\n');
      expect(labels(view)).toContain(' PIP ');

      await stepRight(view);
      expect(settingOf(view, 'pip')).toContain(`${GLYPHS.mark} Disabled`);
      expect(await view.applist()).toContain('plugins:\n  disabled:\n    - pip\n');
      expect(labels(view)).not.toContain(' PIP ');
      expect(labels(view)).toContain('+ 1 disabled');
      expect(frame(view)).toContain('8 PLUGINS');

      await stepRight(view);
      expect(settingOf(view, 'pip')).toContain(`${GLYPHS.mark} Enabled`);
      expect(await view.applist()).not.toContain('plugins:');
      expect(labels(view)).toContain(' PIP ');
      expect(labels(view)).not.toContain('disabled');
      expect(frame(view)).toContain('9 PLUGINS');
      const report: string[] = [];
      view.session.printReport(false, (text) => report.push(text));
      expect(report.join('\n')).toContain('Set pip to disabled (plugins.disabled)');
    } finally {
      await view.dispose();
    }
  });

  // Catches a top bar with no way in for a mouse, and a q that quits the
  // Dashboard from inside Settings, as q does from a menu or a dialog.
  it('opens from the top bar’s Settings button, and q closes it without quitting', async () => {
    const view = await renderDashboard(140, 40);
    try {
      await view.answer();
      const button = locate(view, ' Settings ');
      await gesture(view, (m) => m.click(button.x + 1, button.y));
      expect(frame(view)).toContain('─ Settings ─');
      expect(hintLine(view)).toContain('esc Close');
      expect(hintLine(view)).not.toContain('Quit');

      await pressKey(view, 'q');
      expect(frame(view)).not.toContain('─ Settings ─');
      expect(view.quits).toHaveLength(0);
    } finally {
      await view.dispose();
    }
  });

  // Catches the answer of a check that was running when pip was disabled,
  // which puts pip back in the activity line's counts with no tab.
  it('drops the late answer of a plugin disabled while its check ran', async () => {
    const view = await renderDashboard(140, 40);
    try {
      await view.pressEscape();
      await pressAlt(view, ',');
      for (let i = 0; i < 3; i++) await view.press(() => view.mockInput.pressArrow('down'));
      for (let i = 0; i < 2; i++) {
        await view.press(() => view.mockInput.pressArrow('right'));
        await act(() => view.session.settled());
        await view.renderOnce();
      }
      expect(labels(view)).not.toContain(' PIP ');
      await view.answer();
      expect(frame(view)).toContain('3 failed: pnpm, go, cargo.');
    } finally {
      await view.dispose();
    }
  });

  // Catches a setting that changes under a running verb, whose plan read the
  // plugin set as it was.
  it('changes nothing while a verb runs, and says why', async () => {
    const view = await renderDashboard(120, 40, { applist: APPLIST });
    try {
      await view.answer();
      const before = await view.applist();
      view.hold();
      await pressAlt(view, 'U');
      await view.press(() => view.mockInput.pressKey('y'));
      await view.pressEscape();
      await pressAlt(view, ',');
      await view.press(() => view.mockInput.pressArrow('right'));
      expect(frame(view)).toContain('A verb runs, so the settings stay as they are');
      expect(settingOf(view, 'brew')).toContain(`${GLYPHS.mark} Enabled`);
      expect(await view.applist()).toBe(before);
      await view.answer();
    } finally {
      await view.dispose();
    }
  });

  // Catches a failed write that the window shows as done, or that takes the
  // tab away though the applist still enables the plugin.
  it('shows why a write failed, and leaves the setting and the tab as they were', async () => {
    const view = await renderDashboard(120, 40);
    try {
      view.store.save = async () => {
        throw new Error('EACCES: permission denied');
      };
      await settingsOnPip(view);
      await stepRight(view);
      expect(frame(view)).toContain('The setting did not change. EACCES');
      expect(settingOf(view, 'pip')).toContain(`${GLYPHS.mark} Enabled`);
      expect(labels(view)).toContain(' PIP ');
    } finally {
      await view.dispose();
    }
  });
});

/** The window's row named `label`, from the label to the end of the row. */
const rowOf = (view: View, label: string): string =>
  (
    frame(view)
      .split('\n')
      .find((line) => line.includes(` ${label} `)) ?? ''
  )
    .replace(/│/g, '')
    .trim();

/** Open Settings once the first checks have answered, and put its cursor on preference `row`: 0 the theme, 1 the pill style, 2 notify. */
async function settingsOnPreference(view: View, row: number): Promise<void> {
  await view.answer();
  await pressAlt(view, ',');
  // The plugins come first.
  const plugins = view.session.settings().length;
  for (let i = 0; i < plugins + row; i++) await view.press(() => view.mockInput.pressArrow('down'));
}

describe('the Appearance and Notifications sections (#698)', () => {
  // Catches a pill style or notify that Settings does not write, and pill
  // ends that wait for a restart.
  it('steps the pill style and notify, writes each, and draws the new pill ends at once', async () => {
    const view = await renderDashboard(140, 40);
    try {
      await settingsOnPreference(view, 1);
      expect(rowOf(view, 'Pill style')).toMatch(/● auto .*default/);
      expect(frame(view)).toContain(GLYPHS.pillLeft);

      await stepRight(view);
      await stepRight(view);
      expect(rowOf(view, 'Pill style')).toMatch(/● square .*in the applist/);
      expect(parse(await view.applist())).toMatchObject({ ui: { pills: 'square' } });
      expect(frame(view)).not.toContain(GLYPHS.pillLeft);

      await view.press(() => view.mockInput.pressArrow('down'));
      expect(rowOf(view, 'Notify')).toMatch(/● Off .*default/);
      await stepRight(view);
      expect(rowOf(view, 'Notify')).toMatch(/● On .*in the applist/);
      expect(parse(await view.applist())).toMatchObject({ notify: true });
    } finally {
      await view.dispose();
    }
  });

  // Catches a theme that Settings saves but does not draw, and a Settings
  // row that still shows the theme from before alt+c changed it.
  it('draws a theme Settings picks at once, and shows the theme alt+c picks', async () => {
    const view = await renderDashboard(140, 40);
    try {
      await settingsOnPreference(view, 0);
      expect(rowOf(view, 'Theme')).toContain('Monokai Modern →  default');

      await stepRight(view);
      expect(rowOf(view, 'Theme')).toContain('Monokai Classic →  in the applist');
      expect(frame(view)).toContain('Saved as your theme');
      expect(await view.applist()).toContain('ui:\n  theme: monokai\n');

      await view.pressEscape();
      await pressAlt(view, 'c');
      await view.answer();
      await pressAlt(view, ',');
      expect(rowOf(view, 'Theme')).toContain('Monokai Machine →  in the applist');
      expect(await view.applist()).toContain('ui:\n  theme: monokai-machine\n');
    } finally {
      await view.dispose();
    }
  });

  // Catches a pick under --theme or MACUP_PILLS that changes what this run
  // draws, or that saves nothing, and a window that does not say when it shows.
  it.each([
    {
      by: '--theme',
      options: { themeFromFlag: true },
      row: 0,
      label: 'Theme',
      note: '--theme sets Monokai Modern for this run',
      after: 'Monokai Classic →  in the applist',
      written: 'ui:\n  theme: monokai\n',
    },
    {
      by: 'MACUP_PILLS',
      options: { pillsVariable: 'square' as const },
      row: 1,
      label: 'Pill style',
      note: 'MACUP_PILLS sets square for this run',
      after: '● round',
      written: 'ui:\n  pills: round\n',
    },
  ])('names $by on its row, and saves a pick for a run without it', async (each) => {
    const view = await renderDashboard(140, 40, each.options);
    try {
      await settingsOnPreference(view, each.row);
      expect(frame(view)).toContain(each.note);

      await stepRight(view);
      expect(rowOf(view, each.label)).toContain(each.after);
      expect(await view.applist()).toContain(each.written);
      expect(frame(view)).toContain(each.note);
      expect(frame(view)).toContain('Saved to the applist. It takes effect once');
    } finally {
      await view.dispose();
    }
  });

  // Catches a failed write that the window shows as done, or a theme left
  // on screen that the applist does not hold.
  it.each([
    { row: 0, label: 'Theme', before: 'Monokai Modern →  default', options: {} },
    {
      row: 0,
      label: 'Theme',
      before: 'Monokai Modern →  default',
      options: { themeFromFlag: true },
    },
    { row: 1, label: 'Pill style', before: '● auto', options: {} },
  ])(
    'shows why the $label did not save, and leaves it as it was',
    async ({ row, label, before, options }) => {
      const view = await renderDashboard(140, 40, options);
      try {
        view.store.save = async () => {
          throw new Error('EACCES: permission denied');
        };
        await settingsOnPreference(view, row);
        const ink = view.styleOf('Appearance')[0]?.fg;
        await stepRight(view);
        expect(frame(view)).toContain('The setting did not change. EACCES');
        expect(rowOf(view, label)).toContain(before);
        expect(view.styleOf('Appearance')[0]?.fg).toBe(ink);
        expect(frame(view)).toContain(GLYPHS.pillLeft);
      } finally {
        await view.dispose();
      }
    },
  );
});

describe('the disabled note on the folder tabs', () => {
  // Catches a note that pushes a plugin tab, or the count of hidden tabs,
  // off a narrow row.
  it.each([
    { width: 140, note: true },
    { width: 60, note: false },
  ])(
    'shows `+ 1 disabled` at $width columns only where every tab fits',
    async ({ width, note }) => {
      const view = await renderDashboard(width, 30, {
        applist: `${APPLIST}plugins:\n  disabled: [pip]\n`,
      });
      try {
        await view.answer();
        expect(labels(view)).not.toContain(' PIP ');
        if (note) expect(labels(view)).toContain('+ 1 disabled');
        else {
          expect(labels(view)).not.toContain('disabled');
          expect(labels(view)).toContain(GLYPHS.overflowRight);
        }
      } finally {
        await view.dispose();
      }
    },
  );
});

describe('the ALL tab with every plugin disabled', () => {
  // Catches an empty state that still sends the person to edit the applist
  // by hand, when Settings turns a plugin on.
  it('names the key that opens Settings', async () => {
    const every = 'brew, npm, pnpm, pip, go, cargo, appstore, xcode, system';
    const view = await renderDashboard(120, 40, { applist: `plugins:\n  disabled: [${every}]\n` });
    try {
      await view.answer();
      expect(frame(view)).toContain('EVERY PLUGIN IS DISABLED');
      expect(frame(view)).toContain('alt+, to open Settings');
      expect(labels(view)).toContain('+ 9 disabled');
    } finally {
      await view.dispose();
    }
  });
});
