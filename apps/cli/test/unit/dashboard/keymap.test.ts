// The Dashboard's key map (ADR 0091, #439): what each key does in each mode,
// the hint line each mode shows, and the help's rows, read from one table.

import { describe, expect, it } from 'vitest';
import { type Key, type Mode, helpGroups, hints, route } from '../../../src/dashboard/keymap';
import { ARROW_KEYS } from '../../../src/ui/hints';

const press = (name: string, mods: Partial<Key> = {}): Key => ({
  name,
  shift: false,
  ctrl: false,
  sequence: name.length === 1 ? name : '',
  ...mods,
});

/** The ALL tab at rest: tracks, searches, the tracked view, no filter, no drawer, no verb. */
const TABLE: Mode = {
  drawer: { open: false, room: false, focused: false },
  tab: { kind: 'table', trackable: true, searchable: true, view: 'tracked', filtered: false },
  running: false,
};

const on = (change: Partial<Mode>, tab: Partial<Extract<Mode['tab'], { kind: 'table' }>> = {}) =>
  ({
    ...TABLE,
    ...change,
    tab: { ...TABLE.tab, ...tab },
  }) as Mode;

describe('route', () => {
  it.each([
    ['ctrl+c quits', TABLE, press('c', { ctrl: true }), { kind: 'quit' }],
    [
      'ctrl+c quits under a modal layer',
      on({ modal: 'preview' }),
      press('c', { ctrl: true }),
      { kind: 'quit' },
    ],
    ['q quits', TABLE, press('q'), { kind: 'quit' }],
    ['? opens the help', TABLE, press('?'), { kind: 'help' }],
    ['o shows a closed drawer', TABLE, press('o'), { kind: 'output', to: 'open' }],
    [
      'o gives an open drawer with room the scroll keys',
      on({ drawer: { open: true, room: true, focused: false } }),
      press('o'),
      { kind: 'output', to: 'focus' },
    ],
    [
      'o hides an open drawer with no room',
      on({ drawer: { open: true, room: false, focused: false } }),
      press('o'),
      { kind: 'output', to: 'close' },
    ],
    ['tab moves to the next tab', TABLE, press('tab'), { kind: 'tab', step: 1 }],
    ['shift+tab moves back a tab', TABLE, press('tab', { shift: true }), { kind: 'tab', step: -1 }],
    [
      'esc clears a kept filter',
      on({}, { filtered: true }),
      press('escape'),
      { kind: 'clear-filter' },
    ],
    ['j moves the cursor down', TABLE, press('j'), { kind: 'move', move: 'row-down' }],
    ['pgup moves a page up', TABLE, press('pageup'), { kind: 'move', move: 'page-up' }],
    ['G jumps to the bottom', TABLE, press('g', { shift: true }), { kind: 'move', move: 'end' }],
    ['/ starts the filter', TABLE, press('/'), { kind: 'filter' }],
    ['a switches the view', TABLE, press('a'), { kind: 'view' }],
    ['r checks again', TABLE, press('r'), { kind: 'check' }],
    ['s opens the search', TABLE, press('s'), { kind: 'search' }],
    [
      's says a tab has no search',
      on({}, { searchable: false }),
      press('s'),
      { kind: 'no-search' },
    ],
    ['space marks the row', TABLE, press('space', { sequence: ' ' }), { kind: 'mark' }],
    ['u updates', TABLE, press('u'), { kind: 'update' }],
    ['U updates every outdated', TABLE, press('u', { shift: true }), { kind: 'update-all' }],
    ['i installs', TABLE, press('i'), { kind: 'install' }],
    ['t tracks or untracks', TABLE, press('t'), { kind: 'track' }],
  ] as const)('%s', (_case, mode, key, action) => {
    expect(route(mode, key)).toEqual(action);
  });

  // Catches a key map that takes a key from a layer app.tsx still handles,
  // such as q typed into the filter or Escape meant for the focused drawer.
  it.each([
    ['the filter being typed holds q', on({ modal: 'filter' }), press('q')],
    ['the search holds tab', on({ modal: 'overlay' }), press('tab')],
    ['the help holds u', on({ modal: 'help' }), press('u')],
    [
      'the focused drawer takes Escape before a kept filter',
      on({ drawer: { open: true, room: true, focused: true } }, { filtered: true }),
      press('escape'),
    ],
    [
      'the focused drawer takes the scroll keys',
      on({ drawer: { open: true, room: true, focused: true } }),
      press('down'),
    ],
    [
      'the focused drawer takes o',
      on({ drawer: { open: true, room: true, focused: true } }),
      press('o'),
    ],
    ['the bundles tab takes i', { ...TABLE, tab: { kind: 'bundles' } }, press('i')],
    ['the doctor tab takes r', { ...TABLE, tab: { kind: 'doctor' } }, press('r')],
  ] as const)('leaves a key to app.tsx: %s', (_case, mode, key) => {
    expect(route(mode, key)).toBeUndefined();
  });
});

/** The keys a verb runs from, which do nothing while one runs. */
const VERB_KEYS = [
  press('r'),
  press('s'),
  press('space', { sequence: ' ' }),
  press('u', { shift: true }),
  press('u'),
  press('i'),
  press('t'),
];
const caps = (mode: Mode): string[] => hints(mode).map((h) => h.key);

describe('hints', () => {
  it.each([
    [
      'the tracked view',
      TABLE,
      [
        'tab Next 8',
        'shift+tab Back 1',
        `${ARROW_KEYS} Move 13`,
        'space Mark 12',
        '/ Filter 10',
        'u Update 11',
        'U All 4',
        'i Install 5',
        't Untrack 9',
        's Search 6',
        'r Check 3',
        'a Installed 7',
        'o Output 2',
        '? Help -',
        'q Quit -',
      ],
    ],
  ] as const)('names every table key, in order, on %s', (_case, mode, line) => {
    expect(hints(mode).map((h) => `${h.key} ${h.action} ${h.drop ?? '-'}`)).toEqual(line);
  });

  // Catches a hint word that ignores the mode: t and a name what they do in the view on show.
  it('words t and a for everything installed', () => {
    const words = hints(on({}, { view: 'installed' })).filter(
      (h) => h.key === 't' || h.key === 'a',
    );
    expect(words.map((h) => `${h.key} ${h.action}`)).toEqual(['t Track', 'a Tracked']);
  });

  // Catches the dead hints of the gallery's "drawer, a verb running": the
  // verb keys offered while the handler drops them.
  it('hides the verb keys while a verb runs, and keeps the rest', () => {
    const mode = on({ running: true, drawer: { open: true, room: true, focused: false } });
    for (const key of VERB_KEYS) expect(route(mode, key)).toBeUndefined();
    expect(caps(mode)).toEqual(['tab', 'shift+tab', ARROW_KEYS, '/', 'a', 'o', '?', 'q']);
  });

  // Catches a tab that cannot track (Xcode, System) offering a or t.
  it('offers neither a nor t on a tab that cannot track', () => {
    const mode = on({}, { trackable: false });
    expect(route(mode, press('a'))).toBeUndefined();
    expect(route(mode, press('t'))).toBeUndefined();
    expect(caps(mode)).not.toContain('a');
    expect(caps(mode)).not.toContain('t');
  });
});

describe('helpGroups', () => {
  // Catches a help row lost, misgrouped, or listed twice where two bindings share it.
  it('lists each key once, by group', () => {
    expect(helpGroups()).toEqual([
      {
        head: 'Navigate',
        keys: [
          ['tab', 'Next tab'],
          ['shift+tab', 'Previous tab'],
          [`${ARROW_KEYS} j k`, 'Move the cursor'],
          ['pgup pgdn', 'Move a page'],
          ['home g', 'Jump to the top'],
          ['end G', 'Jump to the bottom'],
        ],
      },
      {
        head: 'Select',
        keys: [
          ['space', 'Mark the row'],
          ['/', 'Filter by name'],
        ],
      },
      {
        head: 'Act',
        keys: [
          ['u', 'Update'],
          ['U', 'Update all outdated'],
          ['i', 'Install'],
          ['t', 'Track or untrack'],
          ['s', 'Search and track'],
          ['r', 'Check again'],
        ],
      },
      {
        head: 'View',
        keys: [
          ['a', 'Tracked or all installed'],
          ['o', 'Show, scroll or hide output'],
          ['?', 'Show this help'],
          ['esc', 'Go back or clear the filter'],
          ['q', 'Quit, as ctrl+c does'],
        ],
      },
    ]);
  });
});

/** The finite key set: each key, the hint cap that names it, and the word its help row lists. */
const KEYS: readonly { key: Key; cap?: string; help?: string }[] = [
  // ctrl+c shares q's help row, which names it.
  { key: press('c', { ctrl: true }), help: 'q' },
  { key: press('q'), cap: 'q', help: 'q' },
  { key: press('?'), cap: '?', help: '?' },
  { key: press('o'), cap: 'o', help: 'o' },
  { key: press('tab'), cap: 'tab', help: 'tab' },
  { key: press('tab', { shift: true }), cap: 'shift+tab', help: 'shift+tab' },
  { key: press('escape'), help: 'esc' },
  { key: press('up'), cap: ARROW_KEYS, help: ARROW_KEYS },
  { key: press('down'), cap: ARROW_KEYS, help: ARROW_KEYS },
  { key: press('j'), help: 'j' },
  { key: press('k'), help: 'k' },
  { key: press('pageup'), help: 'pgup' },
  { key: press('pagedown'), help: 'pgdn' },
  { key: press('home'), help: 'home' },
  { key: press('g'), help: 'g' },
  { key: press('end'), help: 'end' },
  { key: press('g', { shift: true }), help: 'G' },
  { key: press('space', { sequence: ' ' }), cap: 'space', help: 'space' },
  { key: press('/'), cap: '/', help: '/' },
  { key: press('a'), cap: 'a', help: 'a' },
  { key: press('r'), cap: 'r', help: 'r' },
  { key: press('s'), cap: 's', help: 's' },
  { key: press('u', { shift: true }), cap: 'U', help: 'U' },
  { key: press('u'), cap: 'u', help: 'u' },
  { key: press('i'), cap: 'i', help: 'i' },
  { key: press('t'), cap: 't', help: 't' },
  { key: press('return') },
  { key: press('y') },
  { key: press('x') },
  { key: press('f') },
  { key: press('c') },
];

const DRAWER = { open: true, room: true, focused: false };
const MODES: readonly (readonly [string, Mode])[] = [
  ['the table', TABLE],
  ['everything installed', on({}, { view: 'installed' })],
  ['a tab that cannot track or search', on({}, { trackable: false, searchable: false })],
  ['a kept filter', on({}, { filtered: true })],
  ['a verb running', on({ running: true })],
  ['a verb running, the drawer open', on({ running: true, drawer: DRAWER })],
  ['the drawer open, no room', on({ drawer: { open: true, room: false, focused: false } })],
  ['the drawer focused', on({ drawer: { ...DRAWER, focused: true } })],
  ['the bundles tab', { ...TABLE, tab: { kind: 'bundles' } }],
  ['the doctor tab, a verb running', { ...TABLE, tab: { kind: 'doctor' }, running: true }],
  ...(['overlay', 'preview', 'confirm', 'filter', 'help'] as const).map(
    (modal) => [`the ${modal} open`, on({ modal })] as const,
  ),
];

describe('the sweep over every mode and key', () => {
  const helpKeys = new Set(
    helpGroups().flatMap((g) => g.keys.flatMap(([keys]) => keys.split(' '))),
  );

  // Catches a hint for a dead key, and a key that acts with no help row.
  it.each(MODES)('%s', (_name, mode) => {
    for (const hint of hints(mode)) {
      const named = KEYS.filter((k) => k.cap === hint.key);
      expect(named, `the hint ${hint.key} names a key in the set`).not.toEqual([]);
      for (const { key } of named) expect(route(mode, key), `${hint.key} acts`).toBeDefined();
    }
    for (const { key, help } of KEYS) {
      if (route(mode, key) !== undefined) expect(helpKeys, key.name).toContain(help);
    }
  });
});
