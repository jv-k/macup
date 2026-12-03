/**
 * What a panel draws when it has nothing to show (#332): no data yet, data
 * still loading, or a check that did not load. Each state is a short title
 * after its glyph, one line that says why, and the keys that help, so no
 * panel is ever a bare line or a blank. The table, the detail strip, the
 * drawer, the search overlay and the doctor tab all draw their states here,
 * so the states keep one look.
 *
 * Glyphs and roles come from the theme tokens, and the title says the state
 * in words, so no state is told apart by colour alone.
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import type { KeyHint } from '../ui/hints';
import { GLYPHS, type Role } from '../ui/theme';
import { type BackendCheck, type CheckProblem, isProblem } from './checks';
import { hintRun } from './help';
import { GLYPH_CELLS, GLYPH_GAP, HINT_GAP, spaces } from './layout';
import type { Palette } from './pill';
import { type TableView, fitWords } from './rows';
import { ALL_TAB } from './tabs';

/** One designed state: its glyph and role, a short title, why, and the keys that help. */
export interface BlankState {
  readonly glyph: string;
  readonly role: Role;
  readonly title: string;
  readonly why: string;
  readonly keys: readonly KeyHint[];
}

const CHECK_AGAIN: KeyHint = { key: 'r', action: 'Check again' };
const NEXT_TAB: KeyHint = { key: 'tab', action: 'Next tab' };
const CLOSE: KeyHint = { key: 'esc', action: 'Close' };

/** What the table's tab is, as its blank state needs it. */
export interface TableBlankInput {
  /** The tab's id: `all` or a backend's. */
  readonly tab: string;
  /** Every backend's check, in registry order. */
  readonly checks: ReadonlyMap<string, BackendCheck>;
  /** Whether the tab's backend tracks packages in the applist. False on the ALL tab. */
  readonly tracks: boolean;
  readonly view: TableView;
  /** The filter the table is cut to, when its view has rows and none matched. */
  readonly filter: string | undefined;
  /** Whether a can switch the view on this tab. */
  readonly trackable: boolean;
  /** Whether s can search from this tab. */
  readonly searchable: boolean;
  /** The spinner frame to draw while a check runs. */
  readonly spinner: string;
}

/** Why a check that did not load left its tab blank, and the key that tries again. */
function problem(check: CheckProblem): BlankState {
  switch (check.state) {
    case 'unavailable':
      // The reason says what is missing and how to install it.
      return {
        glyph: GLYPHS.warning,
        role: 'warning',
        title: 'Not available',
        why: check.reason,
        keys: [CHECK_AGAIN],
      };
    case 'timed-out':
      return {
        glyph: GLYPHS.timeout,
        role: 'warning',
        title: 'Timed out',
        why: check.detail ?? check.reason,
        keys: [CHECK_AGAIN],
      };
    default:
      // The reason says what failed in plain words, then the backend's own message.
      return {
        glyph: GLYPHS.error,
        role: 'bad',
        title: 'Check failed',
        why: check.reason,
        keys: [CHECK_AGAIN],
      };
  }
}

/** The state an empty table draws on its tab. */
export function tableBlank(input: TableBlankInput): BlankState {
  const { tab, checks, view, filter, spinner } = input;
  if (filter !== undefined) {
    return {
      glyph: GLYPHS.info,
      role: 'muted',
      title: 'No match',
      why: `No package matches "${filter}".`,
      keys: [{ key: 'esc', action: 'Clear the filter' }],
    };
  }
  const all = tab === ALL_TAB;
  const checking = [...checks.values()].filter((c) => c.state === 'checking').length;
  const check = checks.get(tab);
  if (all ? checking > 0 : check?.state === 'checking') {
    return {
      glyph: spinner,
      role: 'muted',
      title: 'Checking',
      why: all
        ? `Waiting for ${checking} of ${checks.size} backends to answer.`
        : `Asking ${tab} what it has installed.`,
      keys: [NEXT_TAB],
    };
  }
  if (!all && check !== undefined && isProblem(check)) return problem(check);
  // Xcode and System track nothing: an empty table there means nothing to update.
  if (!all && !input.tracks) {
    return {
      glyph: GLYPHS.success,
      role: 'good',
      title: 'No updates available',
      why: `The ${tab} backend has nothing pending.`,
      keys: [CHECK_AGAIN],
    };
  }
  const search: KeyHint[] = input.searchable ? [{ key: 's', action: 'Search' }] : [];
  if (view === 'installed') {
    return {
      glyph: GLYPHS.info,
      role: 'muted',
      title: 'Nothing installed',
      why: all
        ? 'No backend lists an installed package.'
        : `The ${tab} backend lists no installed package.`,
      keys: [...(input.trackable ? [{ key: 'a', action: 'Tracked' }] : []), ...search],
    };
  }
  return {
    glyph: GLYPHS.info,
    role: 'muted',
    title: 'Nothing tracked',
    why: all ? 'The applist tracks no package yet.' : `The applist tracks no ${tab} package yet.`,
    keys: [...(input.trackable ? [{ key: 'a', action: 'All installed' }] : []), ...search],
  };
}

/** The detail strip's state when the cursor is on no row. */
export const NOTHING_SELECTED: BlankState = {
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'Nothing selected',
  why: 'The package at the cursor shows here.',
  keys: [],
};

/** The drawer's state before any verb said anything. */
export const NO_OUTPUT: BlankState = {
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'No output yet',
  why: 'What a verb prints shows here while it runs.',
  keys: [
    { key: 'u', action: 'Update' },
    { key: 'i', action: 'Install' },
  ],
};

/** The search overlay's state when the search found nothing under `label`. */
export const noResults = (label: string, query: string): BlankState => ({
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'No results',
  why: `No ${label} package matches "${query}".`,
  keys: [CLOSE],
});

/** The search overlay's state when the search did not run. */
export const searchFailed = (reason: string): BlankState => ({
  glyph: GLYPHS.error,
  role: 'bad',
  title: 'Search failed',
  why: reason,
  keys: [CLOSE],
});

/** The doctor tab's state while its checks run. */
export const doctorRunning = (spinner: string): BlankState => ({
  glyph: spinner,
  role: 'muted',
  title: 'Running checks',
  why: 'Checking the environment, the config, every backend and the shell.',
  keys: [NEXT_TAB],
});

/** The doctor tab's state when its checks did not finish. */
export const doctorFailed = (reason: string): BlankState => ({
  glyph: GLYPHS.error,
  role: 'bad',
  title: 'Doctor failed',
  why: reason,
  keys: [{ key: 'r', action: 'Run again' }],
});

/**
 * A blank state in `rows` rows and `width` cells, after `indent` cells: its
 * title, why under it, and the keys under that. With two rows the keys move
 * up beside the title, and with one only the title and the keys show.
 */
export function Blank({
  state,
  rows,
  width,
  indent,
  colors,
}: {
  state: BlankState;
  rows: number;
  width: number;
  indent: number;
  colors: Palette;
}): ReactNode {
  if (rows < 1) return null;
  const under = spaces(indent + GLYPH_CELLS);
  const keys = state.keys.length === 0 ? null : hintRun(state.keys, colors);
  const keysBeside = rows < 3 && keys !== null;
  return (
    <>
      <text wrapMode="none">
        <span fg={colors[state.role]}>{`${spaces(indent)}${state.glyph}${spaces(GLYPH_GAP)}`}</span>
        <span fg={colors[state.role]} attributes={TextAttributes.BOLD}>
          {state.title}
        </span>
        {keysBeside ? <span>{spaces(HINT_GAP)}</span> : null}
        {keysBeside ? keys : null}
      </text>
      {rows >= 2 ? (
        <text wrapMode="none" fg={colors.muted}>
          {`${under}${fitWords(state.why, width - indent - GLYPH_CELLS).trimEnd()}`}
        </text>
      ) : null}
      {rows >= 3 && keys !== null ? (
        <text wrapMode="none">
          <span>{under}</span>
          {keys}
        </text>
      ) : null}
    </>
  );
}
