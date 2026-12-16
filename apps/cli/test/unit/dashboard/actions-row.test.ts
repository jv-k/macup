// Layout H: the Actions row's rules. Which buttons each tab shows, when a
// button is dead, the fill each kind takes and the one width they share are
// data, so they are proved here and the render suite checks only the drawing
// (ADR 0066).

import { describe, expect, it } from 'vitest';
import {
  ACTION_FILLS,
  type ActionButton,
  type PackageTab,
  actionButtonCells,
  altHint,
  bundleButtons,
  middleCells,
  packageButtons,
  showsRun,
} from '../../../src/dashboard/actions-row';
import { GLYPHS } from '../../../src/ui/theme';

/** A tracked package tab at rest, its cursor on a tracked, outdated brew row. */
const TAB: PackageTab = {
  view: 'tracked',
  outdated: 3,
  targets: [{ backend: 'brew', tracked: true, state: 'outdated' }],
  tracks: () => true,
  searchable: true,
  running: false,
  busy: false,
};

const words = (buttons: readonly ActionButton[]) =>
  buttons.map((b) => `${b.label}${b.key === undefined ? '' : ` (${b.key})`}`);

describe('the buttons each tab shows', () => {
  it.each([
    [
      'a tracked view',
      packageButtons(TAB),
      ['Rescan', 'Search (s)', 'Update all 3 (U)', 'Untrack (t)', 'Update (u)'],
    ],
    [
      'everything installed',
      packageButtons({
        ...TAB,
        view: 'installed',
        targets: [{ backend: 'brew', tracked: false, state: 'outdated' }],
      }),
      ['Rescan', 'Search (s)', 'Update all 3 (U)', 'Track (t)', 'Update (u)'],
    ],
    [
      'BUNDLES',
      bundleButtons({ bundle: { adopted: true }, previewing: false, running: false, busy: false }),
      ['Rescan', `${GLYPHS.down} Install bundle (i)`, `${GLYPHS.undo} Back out (x)`],
    ],
  ])('shows its buttons in order on %s', (_tab, buttons, want) => {
    expect(words(buttons)).toEqual(want);
    expect(buttons.every((b) => b.live)).toBe(true);
  });
});

describe('dead buttons', () => {
  // Catches a Track that offers to track a package the applist tracks
  // already, and a Back out that offers to back out a bundle never adopted.
  it.each([
    [
      'Track, on a tracked package',
      packageButtons({
        ...TAB,
        view: 'installed',
        targets: [{ backend: 'brew', tracked: true, state: 'current' }],
      }),
      'Track',
    ],
    // ADR 0107: pip, go, xcode and system have no search, so Search is dead there.
    [
      'Search, on a tab that cannot search',
      packageButtons({ ...TAB, searchable: false }),
      'Search',
    ],
    [
      'Back out, on a bundle not adopted',
      bundleButtons({ bundle: { adopted: false }, previewing: false, running: false, busy: false }),
      `${GLYPHS.undo} Back out`,
    ],
  ])('makes %s dead', (_case, buttons, label) => {
    expect(buttons.find((b) => b.label === label)?.live).toBe(false);
  });
});

describe('fills', () => {
  // Catches a fill that drifts from the risk scheme: what adds good, what
  // changes many warning, what takes away bad, and Rescan and Track bare.
  it('fills each button by what it does', () => {
    const fills = Object.fromEntries(
      [
        ...packageButtons(TAB),
        ...packageButtons({ ...TAB, view: 'installed' }),
        ...bundleButtons({ bundle: undefined, previewing: false, running: false, busy: false }),
      ].map((b) => [b.label, ACTION_FILLS[b.kind]]),
    );
    expect(fills).toEqual({
      Rescan: undefined,
      'Update all 3': 'warning',
      Untrack: 'bad',
      Track: undefined,
      Update: 'good',
      [`${GLYPHS.down} Install bundle`]: 'good',
      [`${GLYPHS.undo} Back out`]: 'bad',
    });
  });
});

describe('actionButtonCells', () => {
  // Catches a width measured without the ellipsis, so a running label
  // overflows its button, and a row of buttons that overflows its room.
  it.each([
    // `↓ Install bundle` (16), room for the ellipsis (2), the padding (2) and the ends (2).
    { room: 200, cells: 22 },
    // Four buttons and three gaps in 75 cells.
    { room: 75, cells: 18 },
  ])('gives each button $cells cells in $room', ({ room, cells }) => {
    expect(actionButtonCells(3, [{ count: 4, room }])).toBe(cells);
  });

  it('narrows every button to the tightest group beside a docked card', () => {
    expect(
      actionButtonCells(3, [
        { count: 2, room: 60 },
        { count: 2, room: 31 },
      ]),
    ).toBe(15);
  });
});

describe('showsRun', () => {
  const update = packageButtons(TAB).find((b) => b.label === 'Update') as ActionButton;
  // Catches progress on a button while its window shows, or on a button
  // that does not stand for the running verb.
  it.each([
    { running: 'update', shown: false, shows: true },
    { running: 'install', shown: false, shows: true },
    { running: 'update', shown: true, shows: false },
    { running: 'update-all', shown: false, shows: false },
    { running: undefined, shown: false, shows: false },
  ] as const)(
    'shows the run on Update while $running runs, its window shown $shown',
    ({ running, shown, shows: want }) => {
      expect(showsRun(update, running, shown)).toBe(want);
    },
  );
});

describe('middleCells', () => {
  const buttons = packageButtons(TAB);
  // Catches a middle that overlaps a button, or that forgets the docked
  // card's width on the right.
  it.each([
    // Three list buttons of 10 with their gaps, two more and a gap, then a gap each side of the middle.
    { side: undefined, middle: 100 - 32 - 21 - 2 },
    // Three list buttons and their gaps, the side card's 40, then the two gaps.
    { side: 40, middle: 100 - 32 - 40 - 2 },
  ])('leaves the middle $middle cells beside $side', ({ side, middle }) => {
    expect(middleCells(100, buttons, 10, side)).toBe(middle);
  });
});

describe('altHint', () => {
  // Catches a hint that runs into a button, and a short form that shows
  // where the full one fits.
  it.each([
    { cells: 19, hint: 'Hint: hold down alt' },
    { cells: 18, hint: 'hold alt' },
    { cells: 8, hint: 'hold alt' },
    { cells: 7, hint: '' },
  ])('shows "$hint" in $cells cells', ({ cells, hint }) => {
    expect(altHint(cells)).toBe(hint);
  });
});
