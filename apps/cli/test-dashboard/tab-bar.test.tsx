// The dashboard's tab bar (ADR 0064, #260, #445): an ALL tab, one tab for each
// backend and a bundles tab, in capitals, the window buttons at its right end
// where it has room for them (#446), the open one in the accent colour and
// underlined, and Tab, Shift-Tab and 1 to 9 moving between them. Frames at five
// terminal sizes show the size rule reach the bar: every marked tab, then a
// window around the open tab with the hidden tabs counted at each end, then no
// markers. They show the cards' spacing too: one cell of padding inside each
// card, and a blank row between cards where the height allows it.

import { describe, expect, it } from 'bun:test';
import { TextAttributes } from '@opentui/core';
import { testRender } from '@opentui/react/test-utils';
import { act } from 'react';
import type { Palette } from '../src/dashboard/pill';
import { TabBar } from '../src/dashboard/tab-bar';
import type { Tab } from '../src/dashboard/tabs';
import { GLYPHS } from '../src/ui/theme';
import { renderDashboard } from './harness';

describe('tab bar', () => {
  it.each([
    ['wide', 140, 30],
    ['large', 120, 40],
    ['standard', 80, 24],
    ['narrow', 22, 12],
    // A full table, so the blank row above the detail strip shows.
    ['short', 120, 14],
  ])('draws the bar in a %s terminal (%ix%i)', async (_name, width, height) => {
    const view = await renderDashboard(width, height);
    try {
      expect(view.captureCharFrame()).toMatchSnapshot();
    } finally {
      await view.dispose();
    }
  });

  it('moves the open tab with Tab and back with Shift-Tab, wrapping at the ends', async () => {
    const view = await renderDashboard(140, 30);
    try {
      // Escape closes the loading card, which holds the keys while it shows (#446).
      await view.pressEscape();
      expect(openTab(view)).toBe('ALL');

      await act(async () => view.mockInput.pressTab());
      await view.renderOnce();
      expect(openTab(view)).toBe('BREW');

      await act(async () => {
        view.mockInput.pressTab({ shift: true });
        view.mockInput.pressTab({ shift: true });
      });
      await view.renderOnce();
      expect(openTab(view)).toBe('BUNDLES');
    } finally {
      await view.dispose();
    }
  });

  it('draws the open tab in the accent colour and underlined, the others muted, and each marker in its colour', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      // Monokai Modern's accent and comment colours, and its warning colour on
      // brew's update count, on its own background (#446).
      expect(view.styleOf('ALL')).toEqual([
        {
          text: 'ALL',
          fg: '#ffd866',
          bg: '#2d2a2e',
          attributes: TextAttributes.BOLD | TextAttributes.UNDERLINE,
        },
      ]);
      expect(view.styleOf('BREW').map((run) => run.fg)).toEqual(['#939293']);
      expect(view.styleOf(`${GLYPHS.down}1`).map((run) => run.fg)).toEqual(['#fc9867']);
    } finally {
      await view.dispose();
    }
  });

  it('opens a tab by its place on 1 to 9, and counts the tabs hidden at each end', async () => {
    const view = await renderDashboard(80, 24);
    try {
      await view.answer();
      const bar = () => view.captureCharFrame().split('\n')[0] as string;
      expect(bar()).toMatch(/ 2› +D +$/);

      await act(async () => view.mockInput.pressKey('9'));
      await view.renderOnce();
      expect(openTab(view)).toBe('XCODE');
      // The count of plugins opens the bar, only its number under 100 columns.
      expect(bar()).toMatch(/^ {2}9 \uE0B0 ‹2 NPM /);
    } finally {
      await view.dispose();
    }
  });

  // Catches a right group out of the owner's order, or a macup pill that is
  // not the brand's dark-on-green with a pointed end (#533).
  it('draws the macup pill, then Info, Doctor, System, Help and About, in a wide terminal', async () => {
    const view = await renderDashboard(200, 30);
    try {
      await view.answer();
      const bar = view.captureCharFrame().split('\n')[0] as string;
      expect(bar).toMatch(/ macup \uE0B0 {2}Info {3}Doctor {3}System {3}Help {3}About {2}$/);
      // Monokai Modern's background on its green, then the arrow in the green.
      expect(view.styleOf('macup \uE0B0')).toEqual([
        { text: 'macup ', fg: '#2d2a2e', bg: '#a9dc76', attributes: TextAttributes.BOLD },
        { text: '\uE0B0', fg: '#a9dc76', bg: '#2d2a2e', attributes: 0 },
      ]);
    } finally {
      await view.dispose();
    }
  });

  // Catches a PLUGINS pill in white, or with no pointed end (#533). The
  // SHORTCUTS pill shares its fill (hints.test.tsx).
  it('draws the PLUGINS pill in dark letters on the muted grey, pointed', async () => {
    const view = await renderDashboard(120, 40);
    try {
      await view.answer();
      expect(view.styleOf('PLUGINS \uE0B0')).toEqual([
        { text: 'PLUGINS ', fg: '#2d2a2e', bg: '#939293', attributes: TextAttributes.BOLD },
        { text: '\uE0B0', fg: '#939293', bg: '#2d2a2e', attributes: 0 },
      ]);
    } finally {
      await view.dispose();
    }
  });

  // Catches a pill that draws the Nerd Font arrow where the terminal or the
  // theme cannot show it, or whose square end is narrower, so the bar shifts.
  it.each([
    { case: 'square pill ends', options: { roundPills: false } },
    { case: 'the mono theme', options: { theme: 'mono' as const } },
  ])('draws every pill with a square end, the same width, under $case', async ({ options }) => {
    const bars = await Promise.all(
      [{}, options].map(async (o) => {
        const view = await renderDashboard(200, 30, o);
        try {
          await view.answer();
          const frame = view.captureCharFrame();
          return [frame, frame.split('\n')[0] as string] as const;
        } finally {
          await view.dispose();
        }
      }),
    );
    const [[, pointedTop], [frame, top]] = bars as [[string, string], [string, string]];
    expect(frame).toContain('SHORTCUTS');
    expect(frame).not.toContain('\uE0B0');
    expect(top.indexOf('macup')).toBeGreaterThan(0);
    expect(top.indexOf('Info')).toBe(pointedTop.indexOf('Info'));
  });

  // Catches a macup pill that stays in a bar whose count shows only its
  // number, the short form under 100 columns (#533).
  it.each([
    { short: false, brand: true },
    { short: true, brand: false },
  ])(
    'shows the macup pill only where the count is not short (short: $short)',
    async ({ short, brand }) => {
      const tabs: Tab[] = [{ id: 'all', label: 'All' }];
      const setup = await testRender(
        <TabBar
          tabs={tabs}
          plugins={1}
          short={short}
          marks={[]}
          selected={0}
          width={80}
          badges={false}
          buttons={[{ label: 'Info', cap: 'I', onPress: () => {} }]}
          roundPills
          colors={{} as Palette}
          onOpen={() => {}}
        />,
        { width: 80, height: 1 },
      );
      try {
        await setup.renderOnce();
        expect(setup.captureCharFrame().includes('macup')).toBe(brand);
      } finally {
        await act(() => setup.dispose());
      }
    },
  );
});

/** The tab the bar draws underlined: the open one. */
function openTab(view: Awaited<ReturnType<typeof renderDashboard>>): string | undefined {
  const bar = view.captureCharFrame().split('\n')[0] as string;
  return (
    bar
      .trim()
      // The plugin count's pointed end sits between two blanks.
      .split(new RegExp(`[\\s${GLYPHS.pillPoint}]{2,}`))
      .map((tab) => tab.split(' ')[0] as string)
      .find(
        (label) =>
          /^[A-Z]+$/.test(label) &&
          (view.styleOf(label)[0]?.attributes ?? 0) & TextAttributes.UNDERLINE,
      )
  );
}
