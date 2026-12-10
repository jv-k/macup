// The Dashboard's key map (ADR 0091, #439): what each key does in each mode,
// the hint line each mode shows, and the help's rows, read from one table.

import { describe, expect, it } from 'vitest';
import {
  type AltKey,
  type Key,
  type MenuFactory,
  type Mode,
  altHeld,
  helpGroups,
  hintKey,
  hints,
  route,
} from '../../../src/dashboard/keymap';
import { newRescan } from '../../../src/dashboard/rescan';
import type { Overlay } from '../../../src/dashboard/search';
import { ARROW_KEYS, fitHints } from '../../../src/ui/hints';

const press = (name: string, mods: Partial<Key> = {}): Key => ({
  name,
  shift: false,
  ctrl: false,
  sequence: name.length === 1 ? name : '',
  ...mods,
});
/** The key that types `char`, as a terminal names it: a capital is its letter with shift. */
const typing = (char: string, mods: Partial<Key> = {}): Key =>
  press(char.toLowerCase(), { sequence: char, shift: char !== char.toLowerCase(), ...mods });
/** Alt with the key that types `char`, as the kitty protocol reports it (#558). */
const alt = (char: string): Key => typing(char, { meta: true });

/** The ALL tab at rest: tracks, searches, the tracked view, no filter, no drawer, no verb. */
const TABLE: Mode = {
  drawer: { open: false, room: false, focused: false },
  tab: { kind: 'table', trackable: true, searchable: true, view: 'tracked', filtered: false },
  info: true,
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
/** The bundle table selects no package, so it has no Info, and an open bundle selects one. */
const BUNDLES: Mode = { ...TABLE, tab: { kind: 'bundles', open: false }, info: false };
const BUNDLE: Mode = { ...TABLE, tab: { kind: 'bundles', open: true } };
/** A bundle's preview over the bundles tab: planned, or shown and waiting for its confirm key. */
const preview = (verb: 'bundle-install' | 'bundle-uninstall', shows = true): Mode => ({
  ...BUNDLES,
  modal: { kind: 'preview', verb, shows },
});
const NPM = { backend: 'npm', label: 'npm' };
/** The Refresh menu over the table (#677), and the rescan window it opens, brew still scanning. */
const REFRESH = on({ modal: { kind: 'refresh' } });
const RESCAN = on({ modal: { kind: 'rescan', rescan: newRescan(['brew']) } });
/** The search at `at`, with Info once a result is highlighted. */
const overlay = (at: Overlay, info = false): Mode => ({
  ...TABLE,
  modal: { kind: 'overlay', overlay: at },
  info,
});
const FOUND = overlay(
  {
    step: 'results',
    target: NPM,
    query: 'prettier',
    outcome: { kind: 'found', results: [{ name: 'prettier' }] },
    cursor: 0,
  },
  true,
);

describe('route', () => {
  it.each([
    ['ctrl+c quits', TABLE, press('c', { ctrl: true }), { kind: 'quit' }],
    // The search takes every other key, so Ctrl-C sits above every modal layer.
    ['ctrl+c quits from the search', FOUND, press('c', { ctrl: true }), { kind: 'quit' }],
    // #558: every shortcut at a table is Alt with the key it had.
    ['alt+q quits', TABLE, alt('q'), { kind: 'quit' }],
    ['alt+? opens the help', TABLE, alt('?'), { kind: 'open-window', window: 'help' }],
    // #446: the windows the top bar's buttons open, on capitals, past a and s.
    ['alt+D opens the doctor', TABLE, alt('D'), { kind: 'open-window', window: 'doctor' }],
    ['alt+S opens the system facts', TABLE, alt('S'), { kind: 'open-window', window: 'system' }],
    ['alt+A opens about', TABLE, alt('A'), { kind: 'open-window', window: 'about' }],
    ['alt+o shows a closed drawer', TABLE, alt('o'), { kind: 'output', to: 'open' }],
    [
      'alt+o gives an open drawer with room the scroll keys',
      on({ drawer: DRAWER }),
      alt('o'),
      { kind: 'output', to: 'focus' },
    ],
    [
      'alt+o hides an open drawer with no room',
      on({ drawer: { open: true, room: false, focused: false } }),
      alt('o'),
      { kind: 'output', to: 'close' },
    ],
    ['tab moves to the next tab', TABLE, press('tab'), { kind: 'tab', step: 1 }],
    // #535: alt+c and alt+C step through the themes, on every tab.
    ['alt+c picks the next theme', BUNDLES, alt('c'), { kind: 'theme', step: 1 }],
    ['alt+C picks the previous theme', TABLE, alt('C'), { kind: 'theme', step: -1 }],
    ['shift+tab moves back a tab', TABLE, press('tab', { shift: true }), { kind: 'tab', step: -1 }],
    ['alt+3 opens the third tab', TABLE, alt('3'), { kind: 'open-tab', index: 2 }],
    ['alt+b opens the BUNDLES tab', TABLE, alt('b'), { kind: 'open-bundles' }],
    // A terminal without the kitty protocol sends Alt as an Escape before the key.
    [
      'alt+u from a terminal without the kitty protocol updates',
      TABLE,
      press('u', { meta: true, sequence: '\x1bu' }),
      { kind: 'update' },
    ],
    // #558: Escape steps back, to the filter, then the marks, then quitting.
    [
      'esc clears the filter',
      on({}, { filtered: true }),
      press('escape'),
      { kind: 'clear-filter' },
    ],
    [
      'esc clears the filter before the marks',
      on({}, { filtered: true, marked: true }),
      press('escape'),
      { kind: 'clear-filter' },
    ],
    ['esc clears the marks', on({}, { marked: true }), press('escape'), { kind: 'clear-marks' }],
    ['esc quits from a table at rest', TABLE, press('escape'), { kind: 'quit' }],
    [
      "esc clears the bundle table's filter",
      { ...BUNDLES, tab: { kind: 'bundles', open: false, filtered: true } },
      press('escape'),
      { kind: 'clear-filter' },
    ],
    ['esc quits from the bundle table', BUNDLES, press('escape'), { kind: 'quit' }],
    [
      'backspace edits the filter',
      on({}, { filtered: true }),
      press('backspace'),
      { kind: 'type' },
    ],
    ['enter opens the actions', TABLE, press('return'), { kind: 'open-actions' }],
    ...(
      [
        ['down', press('down'), { kind: 'actions-move', step: 1 }],
        ['k', typing('k'), { kind: 'actions-move', step: -1 }],
        ['return', press('return'), { kind: 'actions-run' }],
        ['x', typing('x'), { kind: 'actions-key', id: 'untrack' }],
        // A modal layer keeps its bare keys, and Alt with one acts the same (#558).
        ['alt+x', alt('x'), { kind: 'actions-key', id: 'untrack' }],
        // r and d act only inside the menu: on the table alt+r checks again (#534).
        ['r', typing('r'), { kind: 'actions-key', id: 'reinstall' }],
        ['d', typing('d'), { kind: 'actions-key', id: 'uninstall' }],
        ['escape', press('escape'), { kind: 'actions-close' }],
      ] as const
    ).map(
      ([name, key, action]) =>
        [
          `the Actions menu takes ${name}`,
          on({ modal: { kind: 'actions' } }),
          key,
          action,
        ] as const,
    ),
    // Update all's dialog, Uninstall's (#534) and macup's own update's (ADR 0098) take the same keys, each for its own verb, and cancel alike (#632).
    ...(
      [
        ['confirm-all', { kind: 'confirm-all' }],
        ['confirm-uninstall', { kind: 'uninstall' }],
        ['confirm-self-update', { kind: 'confirm-self-update' }],
      ] as const
    ).flatMap(([kind, yes]) =>
      (
        [
          ['y', yes],
          ['return', { kind: 'press-dialog' }],
          ['n', { kind: 'cancel-dialog' }],
          ['escape', { kind: 'cancel-dialog' }],
          ['right', { kind: 'dialog-focus' }],
          ['q', { kind: 'quit' }],
        ] as const
      ).map(
        ([key, action]) =>
          [`the ${kind} dialog takes ${key}`, on({ modal: { kind } }), press(key), action] as const,
      ),
    ),
    ['down moves the cursor down', TABLE, press('down'), { kind: 'move', move: 'row-down' }],
    ['pgup moves a page up', TABLE, press('pageup'), { kind: 'move', move: 'page-up' }],
    ['end jumps to the bottom', TABLE, press('end'), { kind: 'move', move: 'end' }],
    ['alt+a switches the view', TABLE, alt('a'), { kind: 'view' }],
    ['alt+r checks again', TABLE, alt('r'), { kind: 'check' }],
    // #677: alt+R opens the Refresh menu on every tab, where n rescans and r checks.
    ['alt+R opens the Refresh menu', BUNDLES, alt('R'), { kind: 'open-refresh' }],
    ['the Refresh menu rescans on n', REFRESH, typing('n'), { kind: 'refresh-key', id: 'rescan' }],
    ['the Refresh menu checks on alt+r', REFRESH, alt('r'), { kind: 'refresh-key', id: 'check' }],
    ['the rescan window takes any key', RESCAN, typing('q'), { kind: 'rescan-key' }],
    // ADR 0098: alt+M asks to update macup on every tab, once a newer macup is out.
    ['alt+M asks to update macup', on({ selfUpdate: true }), alt('M'), { kind: 'self-update' }],
    [
      'alt+M asks to update macup on the bundles tab',
      { ...BUNDLES, selfUpdate: true },
      alt('M'),
      { kind: 'self-update' },
    ],
    ['alt+s opens the search', TABLE, alt('s'), { kind: 'search' }],
    [
      'alt+s says a tab has no search',
      on({}, { searchable: false }),
      alt('s'),
      { kind: 'no-search' },
    ],
    ['space marks the row', TABLE, press('space', { sequence: ' ' }), { kind: 'mark' }],
    ['alt+u updates', TABLE, alt('u'), { kind: 'update' }],
    ['alt+U updates every outdated', TABLE, alt('U'), { kind: 'update-all' }],
    ['alt+i installs', TABLE, alt('i'), { kind: 'install' }],
    ['alt+t tracks or untracks', TABLE, alt('t'), { kind: 'track' }],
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
    // The drawer with the scroll keys takes them, Escape and alt+o, and passes the rest down.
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
      'the focused drawer gives the keys back on Escape, before the filter',
      on({ drawer: FOCUSED }, { filtered: true }),
      press('escape'),
      { kind: 'output', to: 'release' },
    ],
    [
      'the focused drawer hides on alt+o',
      on({ drawer: FOCUSED }),
      alt('o'),
      { kind: 'output', to: 'close' },
    ],
    [
      'the focused drawer passes alt+u to the table',
      on({ drawer: FOCUSED }),
      alt('u'),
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
      typing('G'),
      { kind: 'scroll', pane: 'window', move: 'end' },
    ],
    ['the doctor runs again on r', DOCTOR, press('r'), { kind: 'run-doctor' }],
    [
      'a finished update copies on y',
      win({ id: 'update', done: true }),
      press('y'),
      { kind: 'copy' },
    ],
    ['about stars macup on GitHub on s', win({ id: 'about' }), typing('s'), { kind: 'star' }],
    // The bundle table: the scroll keys move its cursor, and Enter opens the bundle at it.
    [
      'the bundle table moves on down',
      BUNDLES,
      press('down'),
      { kind: 'bundle-cursor', step: { kind: 'move', move: 'row-down' } },
    ],
    [
      'the bundle table opens on Enter',
      BUNDLES,
      press('return'),
      { kind: 'bundle-cursor', step: { kind: 'open' } },
    ],
    // An open bundle: the scroll keys move through its packages, and Escape
    // goes back.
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
    // alt+i, alt+u and alt+x act on the open bundle, else the one at the
    // cursor, and alt+r reads the bundles again.
    ['alt+i installs a bundle', BUNDLES, alt('i'), { kind: 'bundle-verb', verb: 'bundle-install' }],
    [
      'alt+u updates the open bundle',
      BUNDLE,
      alt('u'),
      { kind: 'bundle-verb', verb: 'bundle-update' },
    ],
    [
      'alt+x backs out a bundle',
      BUNDLES,
      alt('x'),
      { kind: 'bundle-verb', verb: 'bundle-uninstall' },
    ],
    ['alt+r reads the bundles again', BUNDLES, alt('r'), { kind: 'read-bundles' }],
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

  // Catches a table that runs a shortcut from its old bare key, or holds back
  // a character the filter needs (#558): each types into the filter, on a
  // package table, the bundle table, and past a drawer that has the scroll keys.
  it.each(
    [TABLE, BUNDLES, on({ drawer: FOCUSED })].flatMap((mode) =>
      ['u', 'U', 'q', 'j', 'G', '/', '?', '@', '.', '-', '1', 'ü'].map(
        (char) => [char, mode.tab.kind, mode] as const,
      ),
    ),
  )('%s types into the filter on the %s tab', (char, _tab, mode) => {
    expect(route(mode, typing(char))).toEqual({ kind: 'type' });
  });

  // Catches a key map that lets a key through a layer that holds it, or
  // reach a binding of another tab or step.
  it.each([
    ['a window holds u', win({ id: 'help' }), press('u')],
    ['the doctor does not run again while it checks', CHECKING, press('r')],
    ['an update still running does not copy', win({ id: 'update', done: false }), press('y')],
    ['about does not star on S', win({ id: 'about' }), typing('S')],
    ['the help does not star on s', win({ id: 'help' }), typing('s')],
    ['the system window does not scroll', win({ id: 'system' }), press('down')],
    ['the bundles tab offers no alt+U', BUNDLES, alt('U')],
    ['an open bundle opens nothing on Enter', BUNDLE, press('return')],
    ['an open bundle takes no filter', BUNDLE, typing('x')],
    ['backspace edits no empty filter', TABLE, press('backspace')],
    // #677: the Refresh button and its entries wait for a verb or a check.
    ['alt+R opens no menu while a verb runs', on({ running: true }), alt('R')],
    ['alt+R opens no menu while a check runs', on({ checking: true }), alt('R')],
    [
      'the Refresh menu runs nothing while a check runs',
      { ...REFRESH, checking: true },
      typing('n'),
    ],
    // ADR 0098: alt+M acts only while a newer macup is out and no verb runs.
    ['alt+M asks nothing while no newer macup is out', TABLE, alt('M')],
    ['alt+M asks nothing while a verb runs', on({ selfUpdate: true, running: true }), alt('M')],
    ['alt with a key no binding names does nothing', TABLE, alt('z')],
    // A bare Enter must not delete software (ADR 0039).
    ['a back-out ignores Enter', preview('bundle-uninstall'), press('return')],
    ['a planned preview does not run', preview('bundle-install', false), press('return')],
    // #535: a Ctrl or Super chord is not its key.
    ['ctrl+u does not update', TABLE, press('u', { ctrl: true })],
    ['super+u does not update', TABLE, press('u', { super: true })],
  ] as const)('answers nothing: %s', (_case, mode, key) => {
    expect(route(mode, key)).toBeUndefined();
  });

  // Catches alt+I deciding Info for itself, apart from the Info button,
  // which reads the same `info` (#597): the key, and its hint where the line
  // has one, follow it on every tab and in the search.
  // The search's hint line follows its step, not its bindings, so only the
  // tabs check the hint.
  it.each(
    (
      [
        ['package table', TABLE],
        ['bundle table', BUNDLES],
        ['open bundle', BUNDLE],
        ['search', FOUND],
      ] as const
    ).flatMap(([where, mode]) => [true, false].map((info) => [where, info, mode] as const)),
  )('alt+I on the %s follows info=%s', (_where, info, mode) => {
    const at: Mode = { ...mode, info };
    expect(route(at, alt('I'))?.kind === 'info').toBe(info);
    if (at.modal === undefined) expect(caps(at).includes('alt+I')).toBe(info);
  });
});

describe('menu', () => {
  // A compile-time contract (#683), which the typecheck runs: a menu's actions
  // take its layer's kinds, so the factory refuses the other menu's. The calls
  // sit in a function nothing calls, since only their types are under test.
  it("refuses one menu's action kinds for the other menu", () => {
    const swapped = (menu: MenuFactory, keys: never) => [
      menu('actions', keys, () => true, {
        // @ts-expect-error a Refresh kind in the Actions menu
        close: { kind: 'refresh-close' },
        // @ts-expect-error a Refresh kind in the Actions menu
        move: (step) => ({ kind: 'refresh-move', step }),
        // @ts-expect-error a Refresh kind in the Actions menu
        run: { kind: 'refresh-run' },
        // @ts-expect-error a Refresh id in the Actions menu
        key: (id) => ({ kind: 'refresh-key', id }),
      }),
      menu('refresh', keys, () => true, {
        // @ts-expect-error an Actions kind in the Refresh menu
        close: { kind: 'actions-close' },
        // @ts-expect-error an Actions kind in the Refresh menu
        move: (step) => ({ kind: 'actions-move', step }),
        // @ts-expect-error an Actions kind in the Refresh menu
        run: { kind: 'actions-run' },
        // @ts-expect-error an Actions id in the Refresh menu
        key: (id) => ({ kind: 'actions-key', id }),
      }),
    ];
    // A placeholder for vitest: the expect-errors above are the test.
    expect(swapped).toBeTypeOf('function');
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
  alt('r'),
  alt('s'),
  press('space', { sequence: ' ' }),
  alt('U'),
  alt('u'),
  alt('i'),
  alt('t'),
];
const caps = (mode: Mode): string[] => hints(mode).map((h) => h.key);

/** The keys at the end of every main hint line, from Alt with o on. */
const TAIL = ['alt+o Output 2', 'alt+D Doctor 4', 'alt+S System 3', 'alt+? Help -', 'alt+q Quit -'];
/** The bundles tab's verb keys, under either of its layers. */
const BUNDLE_VERBS = [
  'alt+i Install 7',
  'alt+u Update 6',
  'alt+x Back out 7',
  'alt+r Check 3',
  ...TAIL,
];

describe('hints', () => {
  // Catches a hint line that drifts from what its mode answers to: q missing
  // from the confirmation, alt+o from the doctor, r offered while the doctor
  // checks, a paging window that hides g, G or space, a focused drawer that
  // hides the keys it passes down or ranks them above its own, a main bar
  // without the D and S windows the top bar also opens (#543), and a table
  // that names a bare shortcut where its key types into the filter (#558).
  it.each([
    [
      'the tracked view',
      TABLE,
      [
        'tab Plugin 8',
        'shift+tab Back 1',
        'alt+1-9 Tab 2',
        'alt+b Bundles 1',
        `${ARROW_KEYS} Move 13`,
        'space Mark 12',
        'type Filter 10',
        'alt+u Update 11',
        'alt+U All 4',
        'alt+i Install 5',
        'enter Actions 7',
        'alt+c Theme 9',
        'alt+t Untrack 9',
        'alt+s Search 6',
        'alt+r Check 3',
        'alt+a View 7',
        'alt+o Output 2',
        'alt+I Info 4',
        ...TAIL.slice(1),
      ],
    ],
    [
      'a filter typed, a verb running',
      on({ running: true }, { filtered: true }),
      [
        'tab Plugin 8',
        'shift+tab Back 1',
        'alt+1-9 Tab 2',
        'alt+b Bundles 1',
        `${ARROW_KEYS} Move 13`,
        'type Filter 10',
        'esc Clear 10',
        'alt+c Theme 9',
        'alt+a View 7',
        'alt+o Output 2',
        'alt+I Info 4',
        ...TAIL.slice(1),
      ],
    ],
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
    ['the about window', win({ id: 'about' }), ['esc Close -', 's Star on GitHub -']],
    [
      'the focused drawer, a verb running',
      on({ drawer: FOCUSED, running: true }),
      [
        `${ARROW_KEYS} Scroll 25`,
        'pgup pgdn Page 22',
        'end Follow 23',
        'esc Back 21',
        'alt+o Hide 24',
        'tab Plugin 8',
        'shift+tab Back 1',
        'alt+1-9 Tab 2',
        'alt+b Bundles 1',
        'type Filter 10',
        'alt+c Theme 9',
        'alt+a View 7',
        'alt+I Info 4',
        ...TAIL.slice(1),
      ],
    ],
    [
      'the bundle table, a filter typed',
      { ...BUNDLES, tab: { kind: 'bundles', open: false, filtered: true } },
      [
        'tab Plugin 8',
        'shift+tab Back 1',
        'alt+1-9 Tab 2',
        'alt+b Bundles 1',
        'alt+c Theme 9',
        `${ARROW_KEYS} Move 9`,
        'enter Open 10',
        'type Filter 10',
        'esc Clear 10',
        ...BUNDLE_VERBS,
      ],
    ],
    // A bundle table with no bundle has nothing for Enter to open (#447).
    [
      'the bundle table with no bundle',
      { ...BUNDLES, tab: { kind: 'bundles', open: false, empty: true } },
      [
        'tab Plugin 8',
        'shift+tab Back 1',
        'alt+1-9 Tab 2',
        'alt+b Bundles 1',
        'alt+c Theme 9',
        `${ARROW_KEYS} Move 9`,
        'type Filter 10',
        ...BUNDLE_VERBS,
      ],
    ],
    [
      'an open bundle',
      BUNDLE,
      [
        'tab Plugin 8',
        'shift+tab Back 1',
        'alt+1-9 Tab 2',
        'alt+b Bundles 1',
        'alt+c Theme 9',
        'esc Back 9',
        `${ARROW_KEYS} Move 8`,
        // An open bundle selects a package, so it has Info too (#561).
        ...BUNDLE_VERBS.slice(0, 5),
        'alt+I Info 4',
        ...TAIL.slice(1),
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
      [`${ARROW_KEYS} Move 2`, 'space Mark 3', 'enter Track 4', 'esc Close -', 'alt+I Info 1'],
    ],
  ] as const)('derives the line for %s', (_case, mode, line) => {
    expect(hints(mode).map((h) => `${h.key} ${h.action} ${h.drop ?? '-'}`)).toEqual(line);
  });

  // Catches alt+I Info missing from the search results' line, or ranked to
  // outlast Move, Mark, Track or Close as the bar narrows (#598). In the bar,
  // bare: Track 11 cells, Mark 10, Move 7 and Info 10 with their gaps take 44,
  // and Close 9 with its gap 11 more.
  it.each([
    [55, [`${ARROW_KEYS} Move`, 'space Mark', 'enter Track', 'alt+I Info']],
    [54, [`${ARROW_KEYS} Move`, 'space Mark', 'enter Track']],
  ] as const)('fits the search results at %i cells', (width, start) => {
    const fitted = fitHints(hints(FOUND), width, true);
    expect(fitted.start.map((h) => `${h.key} ${h.action}`)).toEqual(start);
    expect(fitted.end.map((h) => `${h.key} ${h.action}`)).toEqual(['esc Close']);
  });

  // Catches a hint word that ignores the mode: alt+t and alt+a name what they
  // do in the view on show. The owner's bar (#445): alt+t follows the view,
  // and alt+a always reads View.
  it('words alt+t and alt+a for everything installed', () => {
    const words = hints(on({}, { view: 'installed' })).filter(
      (h) => h.key === 'alt+t' || h.key === 'alt+a',
    );
    expect(words.map((h) => `${h.key} ${h.action}`)).toEqual(['alt+t Track', 'alt+a View']);
  });

  // Catches the dead hints of the gallery's "drawer, a verb running": the
  // verb keys offered while the handler drops them, on the table and on the
  // bundles tab, whose cursor keys still act.
  it.each([
    [
      'the table',
      on({ running: true, drawer: DRAWER }),
      VERB_KEYS,
      [
        'tab',
        'shift+tab',
        'alt+1-9',
        'alt+b',
        ARROW_KEYS,
        'type',
        'alt+c',
        'alt+a',
        'alt+o',
        'alt+I',
        'alt+D',
        'alt+S',
        'alt+?',
        'alt+q',
      ],
    ],
    [
      'an open bundle',
      { ...BUNDLE, running: true },
      [alt('r'), alt('i'), alt('u'), alt('x')],
      [
        'tab',
        'shift+tab',
        'alt+1-9',
        'alt+b',
        'alt+c',
        'esc',
        ARROW_KEYS,
        'alt+o',
        'alt+I',
        'alt+D',
        'alt+S',
        'alt+?',
        'alt+q',
      ],
    ],
  ] as const)(
    'hides the verb keys on %s while a verb runs, and keeps the rest',
    (_case, mode, keys, shown) => {
      for (const key of keys) expect(route(mode, key)).toBeUndefined();
      expect(caps(mode)).toEqual(shown);
    },
  );

  // Catches a tab that cannot track (Xcode, System) offering alt+a or alt+t.
  it('offers neither alt+a nor alt+t on a tab that cannot track', () => {
    const mode = on({}, { trackable: false });
    expect(route(mode, alt('a'))).toBeUndefined();
    expect(route(mode, alt('t'))).toBeUndefined();
    expect(caps(mode)).not.toContain('alt+a');
    expect(caps(mode)).not.toContain('alt+t');
  });
});

describe('helpGroups', () => {
  // Catches a help row lost, misgrouped, or listed twice where several
  // layers share it, a key listed in two rows (#446), the install
  // preview's Enter left out of the help (#480), and a shortcut named bare
  // where a table types it into the filter (#558).
  it('lists each key once, by group', () => {
    const groups = helpGroups();
    expect(groups).toEqual([
      {
        head: 'Navigate',
        keys: [
          ['tab', 'Next tab'],
          ['shift+tab', 'Previous tab'],
          ['alt+1-9', 'Open a tab by its place'],
          ['alt+b', 'Open the BUNDLES tab'],
          [ARROW_KEYS, 'Move the cursor'],
          ['pgup pgdn', 'Move a page'],
          ['home', 'Jump to the top'],
          ['end', 'Jump to the bottom'],
          [
            'j k g G',
            'Move a row, or jump to the top or the bottom, in a window, a menu or a preview',
          ],
          ['enter', 'Open actions or bundles, track a search result, or run a preview'],
        ],
      },
      {
        head: 'Select',
        keys: [
          ['space', 'Mark the row, or page down in a window'],
          ['type backspace', 'Filter the table by name as you type, and take a character off it'],
        ],
      },
      {
        head: 'Act',
        keys: [
          ['alt+u', 'Update'],
          ['alt+U', 'Update all outdated'],
          ['alt+i', 'Install'],
          ['alt+x', 'Back out a bundle'],
          ['alt+t', 'Track or untrack'],
          ['alt+s', 'Search and track'],
          ['alt+r', 'Check again, run the doctor again, or reinstall in the actions'],
          ['alt+R', 'Refresh: check for updates, or rescan for new packages'],
          ['n', 'Rescan for new packages, in Refresh'],
          ['alt+M', 'Update macup itself, when a newer version is out'],
          ['y', 'Confirm a question, or copy a finished update'],
          ['d', 'Uninstall, in the actions'],
        ],
      },
      {
        head: 'View',
        keys: [
          ['alt+a', 'Tracked or all installed'],
          ['alt+e', 'Show the next subtype, or all of them'],
          ['alt+o', 'Show, scroll or hide output'],
          ['alt+c alt+C', 'Next or previous theme'],
          ['alt+I', 'Show or hide what the plugin says about the package'],
          ['esc', 'Close the window or menu, go back, clear the filter or the marks, or quit'],
          ['alt+q', 'Close the window, or quit as esc and ctrl+c do'],
        ],
      },
      {
        head: 'Windows',
        keys: [
          ['alt+D', 'Check the setup and show how to fix it'],
          ['alt+S', 'Show the facts about this Mac'],
          ['alt+A', 'Show the version, the author and the homepage'],
          ['s', 'Star macup on GitHub, in About'],
          ['alt+?', 'Show this help'],
        ],
      },
    ]);
    const keys = groups.flatMap((g) => g.keys.flatMap(([cap]) => cap.split(' ')));
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
  });
});

/**
 * The finite key set: each key, the hint cap that names it, and the word its
 * help row lists. A bare key that acts only in a modal layer shares the row
 * of Alt with it, which acts the same there (#558).
 */
const KEYS: readonly { key: Key; cap?: string; help?: string }[] = [
  // ctrl+c shares alt+q's help row, which names it.
  { key: press('c', { ctrl: true }), help: 'alt+q' },
  { key: typing('q'), cap: 'q', help: 'alt+q' },
  { key: alt('q'), cap: 'alt+q', help: 'alt+q' },
  { key: typing('?'), help: 'alt+?' },
  { key: alt('?'), cap: 'alt+?', help: 'alt+?' },
  { key: alt('o'), cap: 'alt+o', help: 'alt+o' },
  { key: press('tab'), cap: 'tab', help: 'tab' },
  { key: press('tab', { shift: true }), cap: 'shift+tab', help: 'shift+tab' },
  { key: press('escape'), cap: 'esc', help: 'esc' },
  { key: press('return'), cap: 'enter', help: 'enter' },
  { key: press('up'), cap: ARROW_KEYS, help: ARROW_KEYS },
  { key: press('down'), cap: ARROW_KEYS, help: ARROW_KEYS },
  { key: typing('j'), help: 'j' },
  { key: typing('k'), help: 'k' },
  { key: press('pageup'), cap: 'pgup pgdn', help: 'pgup' },
  { key: press('pagedown'), cap: 'pgup pgdn', help: 'pgdn' },
  { key: press('home'), help: 'home' },
  { key: typing('g'), cap: 'g', help: 'g' },
  { key: press('end'), cap: 'end', help: 'end' },
  { key: typing('G'), cap: 'G', help: 'G' },
  { key: press('space', { sequence: ' ' }), cap: 'space', help: 'space' },
  { key: press('backspace'), help: 'backspace' },
  // The cap names every key that types, so a click on it sends none.
  { key: typing('/'), cap: 'type', help: 'type' },
  { key: typing('z'), cap: 'type', help: 'type' },
  { key: alt('a'), cap: 'alt+a', help: 'alt+a' },
  { key: typing('r'), cap: 'r', help: 'alt+r' },
  { key: alt('r'), cap: 'alt+r', help: 'alt+r' },
  { key: typing('d'), help: 'd' },
  { key: alt('s'), cap: 'alt+s', help: 'alt+s' },
  { key: alt('U'), cap: 'alt+U', help: 'alt+U' },
  { key: typing('u'), help: 'alt+u' },
  { key: alt('u'), cap: 'alt+u', help: 'alt+u' },
  { key: typing('i'), help: 'alt+i' },
  { key: alt('i'), cap: 'alt+i', help: 'alt+i' },
  { key: typing('t'), help: 'alt+t' },
  { key: alt('t'), cap: 'alt+t', help: 'alt+t' },
  { key: typing('y'), cap: 'y', help: 'y' },
  { key: typing('n'), help: 'n' },
  { key: alt('R'), help: 'alt+R' },
  { key: typing('x'), help: 'alt+t' },
  { key: alt('x'), cap: 'alt+x', help: 'alt+x' },
  { key: alt('1'), cap: 'alt+1-9', help: 'alt+1-9' },
  { key: alt('9'), cap: 'alt+1-9', help: 'alt+1-9' },
  { key: alt('b'), cap: 'alt+b', help: 'alt+b' },
  { key: alt('D'), cap: 'alt+D', help: 'alt+D' },
  { key: alt('S'), cap: 'alt+S', help: 'alt+S' },
  { key: typing('I'), help: 'alt+I' },
  { key: alt('I'), cap: 'alt+I', help: 'alt+I' },
  { key: alt('A'), help: 'alt+A' },
  { key: typing('s'), cap: 's', help: 's' },
  { key: alt('c'), cap: 'alt+c', help: 'alt+c' },
  { key: alt('C'), help: 'alt+C' },
];

/**
 * A key no binding names. Only a layer that takes any key routes it, and a
 * key that routes as it does is that layer's "any key", which needs no help
 * row of its own: a table's filter types it, the confirmation cancels on it.
 */
const ANY = typing('z');

const MODES: readonly (readonly [string, Mode])[] = [
  ['the table', TABLE],
  ["Update all's dialog", on({ modal: { kind: 'confirm-all' } })],
  ['the Actions menu', on({ modal: { kind: 'actions' } })],
  ["Uninstall's dialog", on({ modal: { kind: 'confirm-uninstall' } })],
  ["macup's own update's dialog", on({ modal: { kind: 'confirm-self-update' } })],
  ['a newer macup out', on({ selfUpdate: true })],
  ['everything installed', on({}, { view: 'installed' })],
  ['a tab that cannot track or search', on({}, { trackable: false, searchable: false })],
  ['a filter typed', on({}, { filtered: true })],
  ['a verb running', on({ running: true })],
  ['a verb running, the drawer open', on({ running: true, drawer: DRAWER })],
  ['the drawer open, no room', on({ drawer: { open: true, room: false, focused: false } })],
  ['the drawer focused', on({ drawer: FOCUSED })],
  ['the drawer focused, a filter typed', on({ drawer: FOCUSED }, { filtered: true })],
  ['the bundle table', BUNDLES],
  [
    'the bundle table, a filter typed',
    { ...BUNDLES, tab: { kind: 'bundles', open: false, filtered: true } },
  ],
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
  ['the info window', win({ id: 'info' })],
  ['a finished update window', win({ id: 'update', done: true })],
  ['the loading card', win({ id: 'loading' })],
  ['the about window', win({ id: 'about' })],
  ['the confirm open', on({ modal: { kind: 'confirm' } })],
  ['the Refresh menu', REFRESH],
  ['the Refresh menu while a check runs', { ...REFRESH, checking: true }],
  ['the rescan window', RESCAN],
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
