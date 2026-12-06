// The Dashboard's key map (ADR 0091, #439): what each key does in each mode,
// the hint line each mode shows, and the help's rows, read from one table.

import { describe, expect, it } from 'vitest';
import {
  type AltKey,
  type Key,
  type Mode,
  altHeld,
  helpGroups,
  hintKey,
  hints,
  route,
} from '../../../src/dashboard/keymap';
import type { Overlay } from '../../../src/dashboard/search';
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

const DRAWER = { open: true, room: true, focused: false };
const FOCUSED = { ...DRAWER, focused: true };
/** A floating window on top of the table (#446). */
const win = (window: Extract<NonNullable<Mode['modal']>, { kind: 'window' }>['window']): Mode =>
  on({ modal: { kind: 'window', window } });
const DOCTOR = win({ id: 'doctor', checking: false });
const CHECKING = win({ id: 'doctor', checking: true });
/** A paging window's keys in its hint line, `end` the hint G gives (#446). */
const PAGER = (end: string): string[] => [
  `${ARROW_KEYS} Scroll 5`,
  'pgup pgdn Page 4',
  'g Top 2',
  end,
  'space Page down 1',
];
const BUNDLES: Mode = { ...TABLE, tab: { kind: 'bundles', open: false } };
const BUNDLE: Mode = { ...TABLE, tab: { kind: 'bundles', open: true } };
/** A bundle's preview over the bundles tab: planned, or shown and waiting for its confirm key. */
const preview = (verb: 'bundle-install' | 'bundle-uninstall', shows = true): Mode => ({
  ...BUNDLES,
  modal: { kind: 'preview', verb, shows },
});
const NPM = { backend: 'npm', label: 'npm' };
const overlay = (at: Overlay): Mode => ({ ...TABLE, modal: { kind: 'overlay', overlay: at } });
const FOUND = overlay({
  step: 'results',
  target: NPM,
  query: 'prettier',
  outcome: { kind: 'found', results: [{ name: 'prettier' }] },
  cursor: 0,
});

describe('route', () => {
  it.each([
    ['ctrl+c quits', TABLE, press('c', { ctrl: true }), { kind: 'quit' }],
    // The search takes every other key, so Ctrl-C sits above every modal layer.
    ['ctrl+c quits from the search', FOUND, press('c', { ctrl: true }), { kind: 'quit' }],
    ['q quits', TABLE, press('q'), { kind: 'quit' }],
    ['? opens the help', TABLE, press('?'), { kind: 'open-window', window: 'help' }],
    // #446: the windows the top bar's buttons open, on capitals, past a and s.
    [
      'D opens the doctor',
      TABLE,
      press('d', { shift: true, sequence: 'D' }),
      { kind: 'open-window', window: 'doctor' },
    ],
    [
      'S opens the system facts',
      TABLE,
      press('s', { shift: true, sequence: 'S' }),
      { kind: 'open-window', window: 'system' },
    ],
    [
      'A opens about',
      TABLE,
      press('a', { shift: true, sequence: 'A' }),
      { kind: 'open-window', window: 'about' },
    ],
    ['o shows a closed drawer', TABLE, press('o'), { kind: 'output', to: 'open' }],
    [
      'o gives an open drawer with room the scroll keys',
      on({ drawer: DRAWER }),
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
    // #535: c and C step through the themes, on every tab.
    ['c picks the next theme', BUNDLES, press('c'), { kind: 'theme', step: 1 }],
    [
      'C picks the previous theme',
      TABLE,
      press('c', { shift: true, sequence: 'C' }),
      { kind: 'theme', step: -1 },
    ],
    ['shift+tab moves back a tab', TABLE, press('tab', { shift: true }), { kind: 'tab', step: -1 }],
    ['3 opens the third tab', TABLE, press('3'), { kind: 'open-tab', index: 2 }],
    [
      'esc clears a kept filter',
      on({}, { filtered: true }),
      press('escape'),
      { kind: 'clear-filter' },
    ],
    ['esc clears the marks', on({}, { marked: true }), press('escape'), { kind: 'clear-marks' }],
    ['enter opens the actions', TABLE, press('return'), { kind: 'open-actions' }],
    ...(
      [
        ['down', { kind: 'actions-move', step: 1 }],
        ['k', { kind: 'actions-move', step: -1 }],
        ['return', { kind: 'actions-run' }],
        ['x', { kind: 'actions-key', id: 'untrack' }],
        // r and d act only inside the menu: on the table r checks again (#534).
        ['r', { kind: 'actions-key', id: 'reinstall' }],
        ['d', { kind: 'actions-key', id: 'uninstall' }],
        ['escape', { kind: 'actions-close' }],
      ] as const
    ).map(
      ([key, action]) =>
        [
          `the Actions menu takes ${key}`,
          on({ modal: { kind: 'actions' } }),
          press(key),
          action,
        ] as const,
    ),
    // Update all's dialog and Uninstall's (#534) take the same keys, each for its own verb.
    ...(
      [
        ['confirm-all', { kind: 'confirm-all' }, { kind: 'cancel-all' }],
        ['confirm-uninstall', { kind: 'uninstall' }, { kind: 'cancel-uninstall' }],
      ] as const
    ).flatMap(([kind, yes, no]) =>
      (
        [
          ['y', yes],
          ['return', { kind: 'press-dialog' }],
          ['n', no],
          ['escape', no],
          ['right', { kind: 'dialog-focus' }],
          ['q', { kind: 'quit' }],
        ] as const
      ).map(
        ([key, action]) =>
          [`the ${kind} dialog takes ${key}`, on({ modal: { kind } }), press(key), action] as const,
      ),
    ),
    [
      'esc clears a kept filter before the marks',
      on({}, { filtered: true, marked: true }),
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
    // The filter being typed takes every key: Return keeps it, Escape clears it.
    [
      'the filter keeps on Return',
      on({ modal: { kind: 'filter' } }),
      press('return'),
      { kind: 'keep-filter' },
    ],
    [
      'the filter clears on Escape',
      on({ modal: { kind: 'filter' } }),
      press('escape'),
      { kind: 'clear-filter' },
    ],
    ['the filter types q', on({ modal: { kind: 'filter' } }), press('q'), { kind: 'type' }],
    // An untrack waiting to be confirmed: y untracks, q quits, any other key cancels.
    [
      'the confirmation untracks on y',
      on({ modal: { kind: 'confirm' } }),
      press('y'),
      { kind: 'untrack' },
    ],
    [
      'the confirmation quits on q',
      on({ modal: { kind: 'confirm' } }),
      press('q'),
      { kind: 'quit' },
    ],
    [
      'the confirmation cancels on u',
      on({ modal: { kind: 'confirm' } }),
      press('u'),
      { kind: 'cancel' },
    ],
    // A window: Escape and q close it, and ? closes the help.
    ['a window closes on Escape', win({ id: 'system' }), press('escape'), { kind: 'close-window' }],
    ['a window closes on q', win({ id: 'loading' }), press('q'), { kind: 'close-window' }],
    ['the help closes on ?', win({ id: 'help' }), press('?'), { kind: 'close-window' }],
    // The drawer with the scroll keys takes them, Escape and o, and passes the rest down.
    [
      'the focused drawer scrolls on down',
      on({ drawer: FOCUSED }),
      press('down'),
      { kind: 'scroll', pane: 'drawer', move: 'row-down' },
    ],
    [
      'the focused drawer follows on end',
      on({ drawer: FOCUSED }),
      press('end'),
      { kind: 'scroll', pane: 'drawer', move: 'end' },
    ],
    [
      'the focused drawer gives the keys back on Escape, before a kept filter',
      on({ drawer: FOCUSED }, { filtered: true }),
      press('escape'),
      { kind: 'output', to: 'release' },
    ],
    [
      'the focused drawer hides on o',
      on({ drawer: FOCUSED }),
      press('o'),
      { kind: 'output', to: 'close' },
    ],
    [
      'the focused drawer passes u to the table',
      on({ drawer: FOCUSED }),
      press('u'),
      { kind: 'update' },
    ],
    // A window that pages: the scroll keys and space move its lines, r runs
    // the doctor again, and y copies a finished update.
    [
      'the doctor pages on pgdn',
      DOCTOR,
      press('pagedown'),
      { kind: 'scroll', pane: 'window', move: 'page-down' },
    ],
    [
      'the help pages on space',
      win({ id: 'help' }),
      press('space', { sequence: ' ' }),
      { kind: 'scroll', pane: 'window', move: 'page-down' },
    ],
    [
      'the update goes to its end on G',
      win({ id: 'update', done: false }),
      press('g', { shift: true }),
      { kind: 'scroll', pane: 'window', move: 'end' },
    ],
    ['the doctor runs again on r', DOCTOR, press('r'), { kind: 'run-doctor' }],
    [
      'a finished update copies on y',
      win({ id: 'update', done: true }),
      press('y'),
      { kind: 'copy' },
    ],
    // The bundle table: the scroll keys move its cursor, and Enter opens the bundle at it.
    [
      'the bundle table moves on j',
      BUNDLES,
      press('j'),
      { kind: 'bundle-cursor', step: { kind: 'move', move: 'row-down' } },
    ],
    [
      'the bundle table opens on Enter',
      BUNDLES,
      press('return'),
      { kind: 'bundle-cursor', step: { kind: 'open' } },
    ],
    // An open bundle: the scroll keys move through its packages, Escape goes back, f steps the supplier.
    [
      'an open bundle moves on end',
      BUNDLE,
      press('end'),
      { kind: 'bundle-cursor', step: { kind: 'move', move: 'end' } },
    ],
    [
      'an open bundle goes back on Escape',
      BUNDLE,
      press('escape'),
      { kind: 'bundle-cursor', step: { kind: 'back' } },
    ],
    [
      'an open bundle steps its supplier on f',
      BUNDLE,
      press('f'),
      { kind: 'bundle-cursor', step: { kind: 'supplier' } },
    ],
    // i, u and x act on the open bundle, else the one at the cursor, and r reads the bundles again.
    ['i installs a bundle', BUNDLES, press('i'), { kind: 'bundle-verb', verb: 'bundle-install' }],
    [
      'u updates the open bundle',
      BUNDLE,
      press('u'),
      { kind: 'bundle-verb', verb: 'bundle-update' },
    ],
    [
      'x backs out a bundle',
      BUNDLES,
      press('x'),
      { kind: 'bundle-verb', verb: 'bundle-uninstall' },
    ],
    ['r reads the bundles again', BUNDLES, press('r'), { kind: 'read-bundles' }],
    // A bundle's preview: q quits, Escape drops it, and once it shows the scroll
    // keys scroll it and the key from PREVIEW_CONFIRM runs it (ADR 0039).
    ['the preview quits on q', preview('bundle-install', false), press('q'), { kind: 'quit' }],
    [
      'the preview cancels on Escape while it plans',
      preview('bundle-install', false),
      press('escape'),
      { kind: 'cancel-preview' },
    ],
    [
      'the preview scrolls on down',
      preview('bundle-install'),
      press('down'),
      { kind: 'scroll', pane: 'preview', move: 'row-down' },
    ],
    [
      'an install runs on Enter',
      preview('bundle-install'),
      press('return'),
      { kind: 'run-preview' },
    ],
    ['a back-out runs on y', preview('bundle-uninstall'), press('y'), { kind: 'run-preview' }],
    // The search overlay takes every key but Ctrl-C, and its hook reads it.
    ['the search takes tab', FOUND, press('tab'), { kind: 'search-key' }],
  ] as const)('%s', (_case, mode, key, action) => {
    expect(route(mode, key)).toEqual(action);
  });

  // Catches a key map that lets a key through a layer that holds it, or
  // reach a binding of another tab or step.
  it.each([
    ['a window holds u', win({ id: 'help' }), press('u')],
    ['the doctor does not run again while it checks', CHECKING, press('r')],
    ['an update still running does not copy', win({ id: 'update', done: false }), press('y')],
    ['the system window does not scroll', win({ id: 'system' }), press('down')],
    ['the bundles tab offers no U', BUNDLES, press('u', { shift: true })],
    ['an open bundle opens nothing on Enter', BUNDLE, press('return')],
    // A bare Enter must not delete software (ADR 0039).
    ['a back-out ignores Enter', preview('bundle-uninstall'), press('return')],
    ['a planned preview does not run', preview('bundle-install', false), press('return')],
    // #535: a Ctrl or Super chord is not its key, though Alt with a key is.
    ['ctrl+u does not update', TABLE, press('u', { ctrl: true })],
    ['super+u does not update', TABLE, press('u', { super: true })],
  ] as const)('answers nothing: %s', (_case, mode, key) => {
    expect(route(mode, key)).toBeUndefined();
  });
});

describe('altHeld', () => {
  const kitty = (name: string, mods: Partial<AltKey> = {}): AltKey => ({
    ...press(name),
    option: false,
    eventType: 'press',
    source: 'kitty',
    ...mods,
  });

  // Catches an Alt release that leaves the caps on, a key without Alt that
  // keeps them, and a terminal without the kitty protocol, which never says
  // when Alt goes up, lighting them on an Escape-prefixed key (#535).
  it.each([
    ['an Alt press shows them', kitty('leftalt'), true],
    ['the right Alt held down shows them', kitty('rightalt', { eventType: 'repeat' }), true],
    ['an Alt release hides them', kitty('leftalt', { eventType: 'release', option: true }), false],
    ['a key with Alt keeps them', kitty('u', { option: true }), true],
    ['a key without Alt hides them', kitty('u'), false],
    ['a release without Alt hides them', kitty('u', { eventType: 'release' }), false],
    ['Alt from a terminal without the protocol shows none', kitty('u', { source: 'raw' }), false],
  ] as const)('%s', (_case, key, held) => {
    expect(altHeld(key)).toBe(held);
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
  // Catches a hint line that drifts from what its mode answers to: q missing
  // from the confirmation, o from the doctor, r offered while the doctor
  // checks, a paging window that hides g, G or space, and a focused drawer
  // that hides the keys it passes down or ranks them above its own, and a
  // main bar without the D and S windows the top bar also opens (#543).
  it.each([
    [
      'the tracked view',
      TABLE,
      [
        'tab Plugin 8',
        'shift+tab Back 1',
        '1-9 Tab 2',
        `${ARROW_KEYS} Move 13`,
        'space Mark 12',
        '/ Filter 10',
        'u Update 11',
        'U All 4',
        'i Install 5',
        'enter Actions 7',
        'c Theme 9',
        't Untrack 9',
        's Search 6',
        'r Check 3',
        'a View 7',
        'o Output 2',
        'I Info 2',
        'D Doctor 4',
        'S System 3',
        '? Help -',
        'q Quit -',
      ],
    ],
    ['the filter being typed', on({ modal: { kind: 'filter' } }), ['enter Keep 1', 'esc Clear -']],
    [
      'an untrack to confirm',
      on({ modal: { kind: 'confirm' } }),
      ['y Untrack -', 'esc Cancel -', 'q Quit -'],
    ],
    ['the help', win({ id: 'help' }), ['esc Close -', ...PAGER('G End 3')]],
    ['the doctor at rest', DOCTOR, ['esc Close -', 'r Run again 6', ...PAGER('G End 3')]],
    ['the doctor checking', CHECKING, ['esc Close -', ...PAGER('G End 3')]],
    [
      'a finished update',
      win({ id: 'update', done: true }),
      ['esc Close -', 'y Copy 7', ...PAGER('G End 3')],
    ],
    ['a running update', win({ id: 'update' }), ['esc Close -', ...PAGER('G Follow 3')]],
    ['the loading card', win({ id: 'loading' }), ['esc Close -']],
    [
      'the focused drawer, a verb running',
      on({ drawer: FOCUSED, running: true }),
      [
        `${ARROW_KEYS} Scroll 25`,
        'pgup pgdn Page 22',
        'end Follow 23',
        'esc Back 21',
        'o Hide 24',
        'tab Plugin 8',
        'shift+tab Back 1',
        '1-9 Tab 2',
        '/ Filter 10',
        'c Theme 9',
        'a View 7',
        'I Info 2',
        'D Doctor 4',
        'S System 3',
        '? Help -',
        'q Quit -',
      ],
    ],
    [
      'the bundle table',
      BUNDLES,
      [
        'tab Plugin 8',
        'shift+tab Back 1',
        '1-9 Tab 2',
        'c Theme 9',
        `${ARROW_KEYS} Move 9`,
        'enter Open 4',
        'i Install 7',
        'u Update 6',
        'x Back out 5',
        'r Check 3',
        'o Output 2',
        'D Doctor 4',
        'S System 3',
        '? Help -',
        'q Quit -',
      ],
    ],
    [
      'an open bundle',
      BUNDLE,
      [
        'tab Plugin 8',
        'shift+tab Back 1',
        '1-9 Tab 2',
        'c Theme 9',
        'esc Back 9',
        `${ARROW_KEYS} Move 8`,
        'f Supplied by 4',
        'i Install 7',
        'u Update 6',
        'x Back out 5',
        'r Check 3',
        'o Output 2',
        'D Doctor 4',
        'S System 3',
        '? Help -',
        'q Quit -',
      ],
    ],
    ['a preview being planned', preview('bundle-install', false), ['esc Cancel -', 'q Quit -']],
    [
      'an install preview',
      preview('bundle-install'),
      ['enter Install -', `${ARROW_KEYS} Scroll 1`, 'esc Cancel -', 'q Quit -'],
    ],
    [
      'a back-out preview',
      preview('bundle-uninstall'),
      ['y Back out -', `${ARROW_KEYS} Scroll 1`, 'esc Cancel -', 'q Quit -'],
    ],
    [
      'the search picking a backend',
      overlay({ step: 'pick', targets: [NPM], cursor: 0 }),
      [`${ARROW_KEYS} Move 1`, 'enter Choose 2', 'esc Close -'],
    ],
    [
      'the search query',
      overlay({ step: 'query', target: NPM }),
      ['enter Search 1', 'esc Close -'],
    ],
    [
      'the search running',
      overlay({ step: 'searching', target: NPM, query: 'prettier' }),
      ['esc Close -'],
    ],
    [
      'the search results',
      FOUND,
      [`${ARROW_KEYS} Move 1`, 'space Mark 2', 'enter Track 3', 'esc Close -'],
    ],
  ] as const)('derives the line for %s', (_case, mode, line) => {
    expect(hints(mode).map((h) => `${h.key} ${h.action} ${h.drop ?? '-'}`)).toEqual(line);
  });

  // Catches a hint word that ignores the mode: t and a name what they do in the view on show.
  // The owner's bar (#445): t follows the view, and a always reads View.
  it('words t and a for everything installed', () => {
    const words = hints(on({}, { view: 'installed' })).filter(
      (h) => h.key === 't' || h.key === 'a',
    );
    expect(words.map((h) => `${h.key} ${h.action}`)).toEqual(['t Track', 'a View']);
  });

  // Catches the dead hints of the gallery's "drawer, a verb running": the
  // verb keys offered while the handler drops them, on the table and on the
  // bundles tab, whose cursor keys still act.
  it.each([
    [
      'the table',
      on({ running: true, drawer: DRAWER }),
      VERB_KEYS,
      ['tab', 'shift+tab', '1-9', ARROW_KEYS, '/', 'c', 'a', 'o', 'I', 'D', 'S', '?', 'q'],
    ],
    [
      'an open bundle',
      { ...BUNDLE, running: true },
      [press('r'), press('i'), press('u'), press('x')],
      ['tab', 'shift+tab', '1-9', 'c', 'esc', ARROW_KEYS, 'f', 'o', 'D', 'S', '?', 'q'],
    ],
  ] as const)(
    'hides the verb keys on %s while a verb runs, and keeps the rest',
    (_case, mode, keys, shown) => {
      for (const key of keys) expect(route(mode, key)).toBeUndefined();
      expect(caps(mode)).toEqual(shown);
    },
  );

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
  // Catches a help row lost, misgrouped, or listed twice where several
  // layers share it, a key listed in two rows (#446), and the install
  // preview's Enter left out of the help (#480).
  it('lists each key once, by group', () => {
    const groups = helpGroups();
    expect(groups).toEqual([
      {
        head: 'Navigate',
        keys: [
          ['tab', 'Next tab'],
          ['shift+tab', 'Previous tab'],
          ['1-9', 'Open a tab by its place'],
          [`${ARROW_KEYS} j k`, 'Move the cursor'],
          ['pgup pgdn', 'Move a page'],
          ['home g', 'Jump to the top'],
          ['end G', 'Jump to the bottom'],
          ['enter', 'Open actions or bundles, track a search result, or run a preview'],
        ],
      },
      {
        head: 'Select',
        keys: [
          ['space', 'Mark the row, or page down in a window'],
          ['/', 'Filter by name'],
        ],
      },
      {
        head: 'Act',
        keys: [
          ['u', 'Update'],
          ['U', 'Update all outdated'],
          ['i', 'Install'],
          ['x', 'Back out a bundle'],
          ['t', 'Track or untrack'],
          ['s', 'Search and track'],
          ['r', 'Check again, run the doctor again, or reinstall in the actions'],
          ['y', 'Confirm a question, or copy a finished update'],
          ['d', 'Uninstall, in the actions'],
        ],
      },
      {
        head: 'View',
        keys: [
          ['a', 'Tracked or all installed'],
          ['f', 'Bundle packages by supplier'],
          ['o', 'Show, scroll or hide output'],
          ['c C', 'Next or previous theme'],
          ['I', 'Show or hide what the backend says about the package'],
          ['esc', 'Close the window, go back, or clear the marks or the filter'],
          ['q', 'Close the window, or quit as ctrl+c does'],
        ],
      },
      {
        head: 'Windows',
        keys: [
          ['D', 'Check the setup and show how to fix it'],
          ['S', 'Show the facts about this Mac'],
          ['A', 'Show the version, the author and the homepage'],
          ['?', 'Show this help'],
        ],
      },
    ]);
    const keys = groups.flatMap((g) => g.keys.flatMap(([cap]) => cap.split(' ')));
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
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
  { key: press('escape'), cap: 'esc', help: 'esc' },
  { key: press('return'), cap: 'enter', help: 'enter' },
  { key: press('up'), cap: ARROW_KEYS, help: ARROW_KEYS },
  { key: press('down'), cap: ARROW_KEYS, help: ARROW_KEYS },
  { key: press('j'), help: 'j' },
  { key: press('k'), help: 'k' },
  { key: press('pageup'), cap: 'pgup pgdn', help: 'pgup' },
  { key: press('pagedown'), cap: 'pgup pgdn', help: 'pgdn' },
  { key: press('home'), help: 'home' },
  { key: press('g'), cap: 'g', help: 'g' },
  { key: press('end'), cap: 'end', help: 'end' },
  { key: press('g', { shift: true }), cap: 'G', help: 'G' },
  { key: press('space', { sequence: ' ' }), cap: 'space', help: 'space' },
  { key: press('/'), cap: '/', help: '/' },
  { key: press('a'), cap: 'a', help: 'a' },
  { key: press('r'), cap: 'r', help: 'r' },
  { key: press('d'), help: 'd' },
  { key: press('s'), cap: 's', help: 's' },
  { key: press('u', { shift: true }), cap: 'U', help: 'U' },
  { key: press('u'), cap: 'u', help: 'u' },
  { key: press('i'), cap: 'i', help: 'i' },
  { key: press('t'), cap: 't', help: 't' },
  { key: press('y'), cap: 'y', help: 'y' },
  { key: press('x'), cap: 'x', help: 'x' },
  { key: press('f'), cap: 'f', help: 'f' },
  { key: press('1'), cap: '1-9', help: '1-9' },
  { key: press('9'), cap: '1-9', help: '1-9' },
  { key: press('d', { shift: true, sequence: 'D' }), cap: 'D', help: 'D' },
  { key: press('s', { shift: true, sequence: 'S' }), cap: 'S', help: 'S' },
  { key: press('i', { shift: true, sequence: 'I' }), cap: 'I', help: 'I' },
  { key: press('a', { shift: true, sequence: 'A' }), help: 'A' },
  { key: press('c'), cap: 'c', help: 'c' },
  { key: press('c', { shift: true, sequence: 'C' }), help: 'C' },
];

/**
 * A key no binding names. Only a layer that takes any key routes it, and a
 * key that routes as it does is that layer's "any key", which needs no help
 * row of its own: the filter types it, the confirmation cancels on it.
 */
const ANY = press('z');

const MODES: readonly (readonly [string, Mode])[] = [
  ['the table', TABLE],
  ["Update all's dialog", on({ modal: { kind: 'confirm-all' } })],
  ['the Actions menu', on({ modal: { kind: 'actions' } })],
  ["Uninstall's dialog", on({ modal: { kind: 'confirm-uninstall' } })],
  ['everything installed', on({}, { view: 'installed' })],
  ['a tab that cannot track or search', on({}, { trackable: false, searchable: false })],
  ['a kept filter', on({}, { filtered: true })],
  ['a verb running', on({ running: true })],
  ['a verb running, the drawer open', on({ running: true, drawer: DRAWER })],
  ['the drawer open, no room', on({ drawer: { open: true, room: false, focused: false } })],
  ['the drawer focused', on({ drawer: FOCUSED })],
  ['the drawer focused, a kept filter', on({ drawer: FOCUSED }, { filtered: true })],
  ['the bundle table', BUNDLES],
  ['an open bundle', BUNDLE],
  ['an open bundle, a verb running', { ...BUNDLE, running: true }],
  ['the bundle table, the drawer focused', { ...BUNDLES, drawer: FOCUSED }],
  ['a preview being planned', preview('bundle-uninstall', false)],
  ['an install preview', preview('bundle-install')],
  ['a back-out preview', preview('bundle-uninstall')],
  ['the search picking a backend', overlay({ step: 'pick', targets: [NPM], cursor: 0 })],
  ['the search results', FOUND],
  ['the doctor window', DOCTOR],
  ['the doctor checking, a verb running', { ...CHECKING, running: true }],
  ['the help window', win({ id: 'help' })],
  ['a finished update window', win({ id: 'update', done: true })],
  ['the loading card', win({ id: 'loading' })],
  ...(['confirm', 'filter'] as const).map(
    (kind) => [`the ${kind} open`, on({ modal: { kind } })] as const,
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
      // A click on the hint sends its key, or none where the cap names several (#445).
      const sent = hintKey(hint.key);
      if (named.length === 1 && named[0] !== undefined)
        expect(sent && route(mode, sent), `a click on ${hint.key}`).toEqual(
          route(mode, named[0].key),
        );
    }
    const any = route(mode, ANY);
    for (const { key, help } of KEYS) {
      const action = route(mode, key);
      if (action === undefined || (any !== undefined && action.kind === any.kind)) continue;
      expect(helpKeys, key.name).toContain(help);
    }
  });
});
