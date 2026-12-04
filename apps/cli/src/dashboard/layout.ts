/**
 * The dashboard's spacing, each gap by name (ADR 0064, Layout). A component
 * takes its padding, gaps and rules from here and writes no spacing number of
 * its own, so the whole surface keeps one rhythm and a change of spacing is a
 * change in one place. The size rule (`size.ts`) reads the same names when it
 * works out what fits.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

/** Cells between the frame's border and what it holds, each side. */
export const FRAME_PADDING = 1;

/** Cells, or rows, the rounded frame's border takes on each side. */
const FRAME_BORDER = 1;

/** Cells the rounded frame and its padding take from the terminal's width. */
const FRAME_WIDTH = 2 * (FRAME_BORDER + FRAME_PADDING);

/** Rows the rounded frame takes from the terminal's height: its top and bottom border. */
export const FRAME_ROWS = 2 * FRAME_BORDER;

/**
 * Cells of padding inside every panel, each side: the table, the detail
 * strip and the drawer. The search overlay draws in place of the table, so it
 * sits inside the same padding.
 */
export const PANEL_PADDING = 1;

/** Blank rows between two panels, while the height allows them. */
export const PANEL_GAP = 1;

/** Rows the rule along the top of a panel takes. */
export const RULE_ROWS = 1;

/**
 * Cells between two tabs in the tab bar, past the blank ends every tab
 * keeps where a pill's cap and padding go. Those ends already part the
 * tabs, so the bar adds none of its own.
 */
export const TAB_GAP = 0;

/** Cells of padding either side of a pill's text, inside its caps, or of an unselected tab's. */
export const PILL_PADDING = 1;

/** Cells each end of a pill takes: a round cap, or a square pill's blank end. */
export const PILL_CAP = 1;

/** Cells a pill takes around text `cells` wide: its padding and its ends. */
export const pillCells = (cells: number): number => cells + 2 * (PILL_PADDING + PILL_CAP);

/**
 * Cells between a clipped tab bar's ellipsis and the tab beside it. The bar
 * keeps no gap of its own, and a selected pill's cap has no blank end, so the
 * mark keeps its own.
 */
export const CLIP_GAP = 1;

/** Cells the ellipsis and its gap take on each cut side of a clipped tab bar. */
export const CLIP_MARK = 1 + CLIP_GAP;

/** Cells between two table columns. */
export const COLUMN_GAP = 2;

/** Cells between one key hint and the next, the gap the command line's hints keep too. */
export { HINT_GAP } from '../ui/hints';

/** Cells between a key cap and its action in a hint, the command line's too. */
export { CAP_GAP } from '../ui/hints';

/** Cells between an overlay's pill and the words after it. */
export const HEAD_GAP = 1;

/** Cells between a key's cap and what it does, in the help overlay. */
export const HELP_KEY_GAP = 2;

/** Cells between two columns of the help overlay. */
export const HELP_COLUMN_GAP = 4;

/** Cells between a status glyph and the text after it, in the activity line and the drawer. */
export const GLYPH_GAP = 1;

/** Cells a status glyph and its gap take before the text of a line. */
export const GLYPH_CELLS = 1 + GLYPH_GAP;

/** Cells between the package name and the installed version in the detail strip. */
export const DETAIL_GAP = 2;

/** Cells before the state in the detail strip, set further off than the versions. */
export const DETAIL_STATE_GAP = 3;

/** Cells between a search result's name and its note. */
export const NOTE_GAP = 2;

/** The most of a search result's row its name column takes, so the notes keep the rest. */
export const RESULT_NAME_SHARE = 0.5;

/** Rows the search overlay's head takes above its results, and the help's above its keys. */
export const OVERLAY_HEAD_ROWS = 1;

/** Cells either side of the words set into a panel's rule. */
export const TITLE_GAP = 1;

/** Cells between two parts of the words set into the table's rule: its view, its filter and its position. */
export const TITLE_PART_GAP = 2;

/** Cells between a box's side and what it holds, as in the doctor tab's system box. */
export const BOX_PADDING = 1;

/** Cells between a label and what follows it on the doctor tab: a fact's value, a finding's detail. */
export const FACT_GAP = 2;

/** Blank rows between two blocks of the doctor tab's report. */
export const BLOCK_GAP = 1;

/** Rows the scrolled-back drawer's new-lines marker takes at its foot. */
export const MARKER_ROWS = 1;

/** Rows of context a scrolled list keeps in view above and below its cursor. */
export const SCROLL_CONTEXT = 2;

/** Rows the table's column heads take. */
export const TABLE_HEAD_ROWS = 1;

/** Rows the tab bar takes at the top of the frame. */
export const TAB_BAR_ROWS = 1;

/** Rows the activity line takes under the table. */
export const ACTIVITY_ROWS = 1;

/** Rows the key hints take at the foot of the frame. */
export const HINT_ROWS = 1;

/** Cells inside the frame of a terminal `width` columns wide. */
export const frameInner = (width: number): number => width - FRAME_WIDTH;

/** Cells inside a panel's padding in a terminal `width` columns wide. */
export const panelInner = (width: number): number => frameInner(width) - 2 * PANEL_PADDING;

/** `cells` blank cells, for a gap inside a line of text. */
export const spaces = (cells: number): string => ' '.repeat(cells);
