/**
 * What a panel draws when it has nothing to show (#332): no data yet, data
 * still loading, or a check that did not load. Each state is a short title
 * after its glyph, one line that says why, and, where it helps, one that says
 * what to do next, so no panel is ever a bare line or a blank. The table, the
 * detail strip, the drawer, the search overlay and the doctor tab all draw
 * their states here, so the states keep one look.
 *
 * No state names a key (#479): a key hint shows only in the hint line and the
 * help. The next-step words stay true in every mode the state can show in, so
 * a state that can show while a verb runs offers nothing a running verb stops.
 *
 * Glyphs and roles come from the theme tokens, and the title says the state
 * in words, so no state is told apart by colour alone.
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS, type Role } from '../ui/theme';
import { type BackendCheck, type CheckProblem, isProblem } from './checks';
import { GLYPH_CELLS, GLYPH_GAP, spaces } from './layout';
import type { Palette } from './pill';
import { type TableView, fitWords } from './rows';
import { ALL_TAB } from './tabs';

/** One designed state: its glyph and role, a short title, why, and what to do next. */
export interface BlankState {
  readonly glyph: string;
  readonly role: Role;
  readonly title: string;
  readonly why: string;
  /** What the person can do next, in words that name no key. */
  readonly next?: string;
}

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
  /** Whether the tab can switch between its tracked and installed views. */
  readonly trackable: boolean;
  /** The spinner frame to draw while a check runs. */
  readonly spinner: string;
}

/**
 * Why `tab`'s check did not load. A check runs again only while no verb runs,
 * so the state says what happened and offers no retry. The check's `reason`
 * tells the activity line which key checks again, so the timed-out and failed
 * states word theirs from `detail`, the backend's own message.
 */
function problem(check: CheckProblem, tab: string): BlankState {
  switch (check.state) {
    case 'unavailable':
      // The reason says what is missing and how to install it.
      return {
        glyph: GLYPHS.warning,
        role: 'warning',
        title: 'Not available',
        why: check.reason,
      };
    case 'timed-out':
      return {
        glyph: GLYPHS.timeout,
        role: 'warning',
        title: 'Timed out',
        why: check.detail ?? `The ${tab} check took too long.`,
      };
    default: {
      const failed = `The ${tab} check failed.`;
      return {
        glyph: GLYPHS.error,
        role: 'bad',
        title: 'Check failed',
        why: check.detail === undefined ? failed : `${failed} ${check.detail}`,
      };
    }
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
      next: "Clear the filter to see this view's packages.",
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
    };
  }
  if (!all && check !== undefined && isProblem(check)) return problem(check, tab);
  // Xcode and System track nothing: an empty table there means nothing to update.
  if (!all && !input.tracks) {
    return {
      glyph: GLYPHS.success,
      role: 'good',
      title: 'No updates available',
      why: `The ${tab} backend has nothing pending.`,
    };
  }
  if (view === 'installed') {
    return {
      glyph: GLYPHS.info,
      role: 'muted',
      title: 'Nothing installed',
      why: all
        ? 'No backend lists an installed package.'
        : `The ${tab} backend lists no installed package.`,
      ...(input.trackable ? { next: 'Switch to Tracked to see what the applist tracks.' } : {}),
    };
  }
  return {
    glyph: GLYPHS.info,
    role: 'muted',
    title: 'Nothing tracked',
    why: all ? 'The applist tracks no package yet.' : `The applist tracks no ${tab} package yet.`,
    ...(input.trackable ? { next: 'Switch to All installed to see every package.' } : {}),
  };
}

/** The detail strip's state when the cursor is on no row. */
export const NOTHING_SELECTED: BlankState = {
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'Nothing selected',
  why: 'The package at the cursor shows here.',
};

/** The drawer's state before any verb said anything. */
export const NO_OUTPUT: BlankState = {
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'No output yet',
  why: 'What a verb prints shows here while it runs.',
};

/** The search overlay's state when the search found nothing under `label`. */
export const noResults = (label: string, query: string): BlankState => ({
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'No results',
  why: `No ${label} package matches "${query}".`,
});

/** The search overlay's state when the search did not run. */
export const searchFailed = (reason: string): BlankState => ({
  glyph: GLYPHS.error,
  role: 'bad',
  title: 'Search failed',
  why: reason,
});

/** The doctor tab's state while its checks run. */
export const doctorRunning = (spinner: string): BlankState => ({
  glyph: spinner,
  role: 'muted',
  title: 'Running checks',
  why: 'Checking the environment, the config, every backend and the shell.',
});

/** The doctor tab's state when its checks did not finish. */
export const doctorFailed = (reason: string): BlankState => ({
  glyph: GLYPHS.error,
  role: 'bad',
  title: 'Doctor failed',
  why: reason,
  // Its checks run again whenever they are not running, a verb or none.
  next: 'Run the checks again.',
});

/**
 * A blank state in `rows` rows and `width` cells, after `indent` cells: its
 * title, why under it, and what to do next under that. Each line shows only
 * where there is a row for it, so one row shows the title alone.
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
  const line = (text: string) => (
    <text wrapMode="none" fg={colors.muted}>
      {`${under}${fitWords(text, width - indent - GLYPH_CELLS).trimEnd()}`}
    </text>
  );
  return (
    <>
      <text wrapMode="none">
        <span fg={colors[state.role]}>{`${spaces(indent)}${state.glyph}${spaces(GLYPH_GAP)}`}</span>
        <span fg={colors[state.role]} attributes={TextAttributes.BOLD}>
          {state.title}
        </span>
      </text>
      {rows >= 2 ? line(state.why) : null}
      {rows >= 3 && state.next !== undefined ? line(state.next) : null}
    </>
  );
}
