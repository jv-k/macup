// The empty states (layout H, ADR 0100): a plain state is its title alone, in
// capitals, as a muted pill in the middle of its view. An error or problem
// state is a small card in the middle of its view, titled with the state,
// bordered in the state's colour, with the reason inside. The package table,
// the bundle list, the bundle card and the search all draw `Blank`, so these
// frames stand for each of them.

import { describe, expect, it } from 'bun:test';
import { RGBA, TextAttributes } from '@opentui/core';
import { testRender } from '@opentui/react/test-utils';
import { act } from 'react';
import { Blank, type BlankState, type TableBlankInput, tableBlank } from '../src/dashboard/blank';
import { NO_BUNDLES, NO_PACKAGES, readFailed } from '../src/dashboard/bundles-view';
import { type BackendCheck, CHECKING } from '../src/dashboard/checks';
import type { Palette } from '../src/dashboard/pill';
import { styleOf } from './harness';

const WIDTH = 40;
const ROWS = 7;

/** One colour for each role a state draws in, so a run's colour names its role. */
const COLORS = {
  muted: RGBA.fromHex('#808080'),
  pillMuted: RGBA.fromHex('#303030'),
  text: RGBA.fromHex('#e0e0e0'),
  warning: RGBA.fromHex('#e0a040'),
  bad: RGBA.fromHex('#e04060'),
} as unknown as Palette;

const LOADED: BackendCheck = { state: 'loaded', statuses: [] };

/** An empty npm tab with nothing tracked. */
const TABLE: TableBlankInput = {
  tab: 'npm',
  checks: new Map([['npm', LOADED]]),
  tracks: true,
  view: 'tracked',
  filter: undefined,
};

/** `state` drawn in a view `WIDTH` cells by `ROWS` rows: its rows, and its style runs. */
async function draw(state: BlankState) {
  const setup = await testRender(
    <Blank state={state} rows={ROWS} width={WIDTH} colors={COLORS} />,
    { width: WIDTH, height: ROWS },
  );
  try {
    await setup.renderOnce();
    const spans = setup.captureSpans();
    return {
      rows: setup.captureCharFrame().split('\n').slice(0, ROWS),
      style: (text: string) => styleOf(spans, text),
    };
  } finally {
    await act(() => setup.dispose());
  }
}

/** Cells left of `row`'s first drawn cell, and right of its last. */
const margins = (row: string): [number, number] => [
  row.length - row.trimStart().length,
  WIDTH - row.trimEnd().length,
];

describe('a plain empty state', () => {
  it.each<[string, BlankState]>([
    ['NO MATCH', tableBlank({ ...TABLE, filter: 'zzz' })],
    ['NOTHING TRACKED', tableBlank(TABLE)],
    ['NOTHING INSTALLED', tableBlank({ ...TABLE, view: 'installed' })],
    ['NO UPDATES AVAILABLE', tableBlank({ ...TABLE, tab: 'system', tracks: false })],
    ['CHECKING…', tableBlank({ ...TABLE, checks: new Map([['npm', CHECKING]]) })],
    ['NONE', NO_BUNDLES],
    ['NO PACKAGES', NO_PACKAGES],
  ])('draws %s alone as a muted pill in the middle of the view', async (title, state) => {
    const { rows, style } = await draw(state);
    const pill = `  ${title}  `;

    // The middle row holds the pill and nothing else, centred to a cell.
    expect(rows.map((r) => r.trim())).toEqual(
      rows.map((_, i) => (i === Math.floor(ROWS / 2) ? title : '')),
    );
    const [left, right] = margins(rows[Math.floor(ROWS / 2)] ?? '');
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    expect(style(pill)).toEqual([
      { text: pill, fg: '#808080', bg: '#303030', attributes: TextAttributes.BOLD },
    ]);
  });
});

describe('a problem empty state', () => {
  it.each<[string, BlankState, string, string]>([
    [
      'a warning',
      tableBlank({
        ...TABLE,
        checks: new Map([
          ['npm', { state: 'timed-out', reason: 'The npm check took longer than 30 seconds.' }],
        ]),
      }),
      'TIMED OUT',
      '#e0a040',
    ],
    ['a bad', readFailed('state.yaml is not valid YAML.'), 'COULD NOT READ BUNDLES', '#e04060'],
  ])(
    'draws %s card titled with the state, in its colour, with the reason inside',
    async (_, state, title, colour) => {
      const { rows, style } = await draw(state);
      const top = rows.findIndex((r) => r.includes(title));
      const bottom = rows.findIndex((r) => r.includes('╰'));
      const inside = rows.slice(top + 1, bottom).map((r) => r.replaceAll('│', '').trim());

      expect(rows[top]).toMatch(new RegExp(`╭─* ${title} ─*╮`));
      expect(inside.join(' ')).toBe(state.problem?.reason ?? '');
      // The card sits in the middle of the view, each way to a cell.
      expect(Math.abs(top - (ROWS - 1 - bottom))).toBeLessThanOrEqual(1);
      const [left, right] = margins(rows[top] ?? '');
      expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
      for (const part of ['╭', title, '╰']) expect(style(part)[0]?.fg).toBe(colour);
      expect(style(state.problem?.reason.split(' ')[0] ?? '')[0]?.fg).toBe('#e0e0e0');
    },
  );
});
