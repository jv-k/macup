/**
 * What a view draws when it has nothing to show (#332, layout H): no data
 * yet, data still loading, or a check that did not load. The package table,
 * the bundle list, the bundle card's package list and the search results all
 * draw their states here, so the states keep one look.
 *
 * A plain state is its title alone, in capitals, as a muted pill in the
 * middle of the view. An error or problem state is a small card in the middle
 * of the view: its title is the state, its border is the state's colour, and
 * the reason is inside it. The title says the state in words, so no state is
 * told apart by colour alone.
 *
 * No state names a key (#479): a key hint shows only in the hint line and the
 * help. The ALL tab has two exceptions. With every plugin disabled, it names
 * the key that opens Settings, the way to turn one on (ADR 0099). With nothing
 * tracked at all, it names `macup setup`, the one way back to the wizard
 * (ADR 0096), and the key that shows everything installed (#740).
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { clipToWidth, visualWidth } from '../ui/width';
import { type BackendCheck, type CheckProblem, isProblem } from './checks';
import { BUTTON_KEYS, WINDOW_KEYS, altCap } from './keymap';
import {
  BLANK_CARD_MARGIN,
  BLANK_CARD_PADDING,
  BLANK_PILL_PADDING,
  CARD_BORDER,
  CARD_BORDER_ROWS,
  TITLE_GAP,
  spaces,
} from './layout';
import type { Palette } from './pill';
import type { TableView } from './rows';
import { ALL_TAB } from './tabs';
import { wrap } from './window-lines';

/** The colours a problem card can take: a warning, a failure, or a state the person chose. */
export type ProblemRole = 'warning' | 'bad' | 'muted';

/** One designed state: its title, and for an error or problem state its colour and reason. */
export interface BlankState {
  /** The state in a few words. The view draws it in capitals. */
  readonly title: string;
  /** Set on an error or problem state only: the card's colour, and the reason inside it. */
  readonly problem?: { readonly role: ProblemRole; readonly reason: string };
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
  /**
   * The chosen subtype's name, as the subtype control shows it, when that
   * subtype has no rows and the plugin has rows under another.
   */
  readonly subtype?: string | undefined;
  /** Whether the applist disables every plugin this OS supports (ADR 0099). */
  readonly everyDisabled?: boolean;
  /** Whether the applist tracks no package of an enabled plugin, as after a skipped setup (#740). */
  readonly tracksNothing?: boolean;
}

/** Each problem's title and colour. An unavailable check's reason says how to install what is missing. */
const PROBLEM: Record<CheckProblem['state'], { title: string; role: ProblemRole }> = {
  unavailable: { title: 'Not available', role: 'warning' },
  'timed-out': { title: 'Timed out', role: 'warning' },
  failed: { title: 'Check failed', role: 'bad' },
};

/**
 * Why a backend's check did not load. A check runs again only while no verb
 * runs, so the state says what happened and offers no retry. The words are
 * the check's `reason`, which `checkBackend` owns and words without a key
 * (#518), so the card and the activity line say the same sentence.
 */
function problem(check: CheckProblem): BlankState {
  const { title, role } = PROBLEM[check.state];
  return { title, problem: { role, reason: check.reason } };
}

/** The state an empty table draws on its tab. */
export function tableBlank(input: TableBlankInput): BlankState {
  const { tab, checks, view, filter, subtype } = input;
  if (filter !== undefined) return { title: 'No match' };
  const all = tab === ALL_TAB;
  if (all && input.everyDisabled === true) {
    return {
      title: 'Every plugin is disabled',
      problem: {
        role: 'muted',
        reason: `The applist turns every plugin off, so nothing is checked. Press ${altCap(WINDOW_KEYS.settings)} to open Settings and turn a plugin on.`,
      },
    };
  }
  const checking = [...checks.values()].some((c) => c.state === 'checking');
  const check = checks.get(tab);
  if (all ? checking : check?.state === 'checking') return { title: `Checking${GLYPHS.ellipsis}` };
  if (!all && check !== undefined && isProblem(check)) return problem(check);
  // The plugin has rows, only none of the chosen subtype.
  if (subtype !== undefined) return { title: `No ${subtype}` };
  // Xcode and System track nothing: an empty table there means nothing to update.
  if (!all && !input.tracks) return { title: 'No updates available' };
  if (view === 'installed') return { title: 'Nothing installed' };
  // An empty applist, as a skipped setup leaves, says how to fill it.
  if (all && input.tracksNothing === true) {
    return {
      title: 'Nothing tracked',
      problem: {
        role: 'muted',
        reason: `Run macup setup to scan this Mac, or press ${altCap(BUTTON_KEYS.view)} to see everything installed.`,
      },
    };
  }
  return { title: 'Nothing tracked' };
}

/** The search overlay's state when the search found nothing. */
export const NO_RESULTS: BlankState = { title: 'No results' };

/** The search overlay's state when the search did not run. */
export const searchFailed = (reason: string): BlankState => ({
  title: 'Search failed',
  problem: { role: 'bad', reason },
});

/** The first `count` of `lines`, the last ending in an ellipsis when some are cut, in `cells` cells. */
function fitLines(lines: readonly string[], count: number, cells: number): string[] {
  if (lines.length <= count) return [...lines];
  const kept = lines.slice(0, count);
  const last = kept.length - 1;
  const line = kept[last] ?? '';
  // A line with room takes the ellipsis after it, and a full one is cut to make room.
  kept[last] = visualWidth(line) < cells ? `${line}${GLYPHS.ellipsis}` : clipToWidth(line, cells);
  return kept;
}

/** What a {@link Blank} takes: the view it fills, `rows` rows by `width` cells. */
interface BlankProps {
  state: BlankState;
  rows: number;
  width: number;
  colors: Palette;
}

/**
 * A plain state's title in capitals, as a muted pill in the middle of `rows`
 * rows by `width` cells. A state is not a control, so the pill's ends are
 * square. A theme with no muted fill leaves the pill to the terminal, inverted.
 */
function TitlePill({ title, rows, width, colors }: Omit<BlankProps, 'state'> & { title: string }) {
  const fill = colors.pillMuted;
  const style =
    fill === undefined
      ? { attributes: TextAttributes.INVERSE | TextAttributes.BOLD }
      : { fg: colors.muted, bg: fill, attributes: TextAttributes.BOLD };
  const padding = spaces(BLANK_PILL_PADDING);
  return (
    <box
      width={width}
      height={rows}
      flexDirection="column"
      justifyContent="center"
      alignItems="center"
      flexShrink={0}
    >
      <text wrapMode="none">
        <span {...style}>{clipToWidth(`${padding}${title.toUpperCase()}${padding}`, width)}</span>
      </text>
    </box>
  );
}

/**
 * An error or problem state as a small card in the middle of `rows` rows by
 * `width` cells: the state as its title, the border and title in the state's
 * colour, and the reason inside, broken between words. The reason keeps the
 * rows the view has, and a view too short for a card draws the title pill.
 */
function ProblemCard({
  title,
  role,
  reason,
  rows,
  width,
  colors,
}: Omit<BlankProps, 'state'> & { title: string; role: ProblemRole; reason: string }) {
  const sides = 2 * (CARD_BORDER + BLANK_CARD_PADDING);
  const room = width - 2 * BLANK_CARD_MARGIN - sides;
  if (rows <= CARD_BORDER_ROWS || room < 1)
    return <TitlePill title={title} rows={rows} width={width} colors={colors} />;
  const caps = title.toUpperCase();
  const lines = fitLines(wrap(reason, room), rows - CARD_BORDER_ROWS, room);
  // The title sits in the top edge between its gaps, with a corner and a cell
  // of edge each side, and the card grows to hold it while the view allows.
  const edge = 2 * (2 * CARD_BORDER + TITLE_GAP);
  const cells = Math.min(
    Math.max(...lines.map(visualWidth), visualWidth(caps) + edge - sides) + sides,
    width - 2 * BLANK_CARD_MARGIN,
  );
  const head = `${spaces(TITLE_GAP)}${clipToWidth(caps, cells - edge)}${spaces(TITLE_GAP)}`;
  return (
    <box
      width={width}
      height={rows}
      flexDirection="column"
      justifyContent="center"
      alignItems="center"
      flexShrink={0}
    >
      <box
        width={cells}
        flexDirection="column"
        flexShrink={0}
        border
        borderStyle="rounded"
        borderColor={colors[role]}
        title={head}
        titleAlignment="center"
        titleColor={colors[role]}
        paddingLeft={BLANK_CARD_PADDING}
        paddingRight={BLANK_CARD_PADDING}
      >
        {lines.map((line, i) => (
          // The lines never reorder, so a line's place is its key.
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of wrapped lines
          <text key={i} wrapMode="none" fg={colors.text}>
            {line}
          </text>
        ))}
      </box>
    </box>
  );
}

/** A blank state in the middle of `rows` rows by `width` cells: a title pill, or a problem card. */
export function Blank({ state, rows, width, colors }: BlankProps): ReactNode {
  if (rows < 1 || width < 1) return null;
  const { title, problem } = state;
  return problem === undefined ? (
    <TitlePill title={title} rows={rows} width={width} colors={colors} />
  ) : (
    <ProblemCard
      title={title}
      role={problem.role}
      reason={problem.reason}
      rows={rows}
      width={width}
      colors={colors}
    />
  );
}
