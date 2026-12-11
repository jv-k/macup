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

/**
 * Cells between the terminal's sides and what the screen holds, each side.
 * The top bar, the cards and the hint bar share this one left edge. There is
 * no frame around the screen: the cards are the only borders (#445).
 */
export const SCREEN_PADDING = 1;

/** Cells, or rows, a card's rounded border takes on each side. */
export const CARD_BORDER = 1;

/** Rows a card's border takes from the height: its top edge, with the title, and its bottom edge. */
export const CARD_BORDER_ROWS = 2 * CARD_BORDER;

/**
 * Cells of padding inside every card, each side: the package card, the
 * Display card and the side cards. The search overlay draws in the package
 * card's place, so it sits inside the same padding. The Actions row has no
 * card, and lines up with the cards' contents inside it (layout H).
 */
export const CARD_PADDING = 1;

/** Blank rows between two stacked cards, while the height allows them. */
export const CARD_GAP = 1;

/** Rows the package card's header takes: the Display card's one row (layout H). */
export const CARD_HEADER_ROWS = 1;

/** Rows the Display card takes at the top of the package card: its border and its one row. */
export const DISPLAY_ROWS = CARD_BORDER_ROWS + CARD_HEADER_ROWS;

/**
 * Cells the Display row keeps for the activity line before a long filter
 * takes them, so the filter pill shows the end of the filter and the
 * activity line still says something.
 */
export const ACTIVITY_ROOM = 24;

/**
 * Cells of padding a tab keeps for each side of its label in the top bar,
 * both drawn after it so the first tab sits on the shared left edge, and
 * the cells between its label and its marker.
 */
export const TAB_PADDING = 1;

/** Cells of padding either side of a tag's word, inside its fill, as the version tag has it. */
export const TAG_PADDING = 1;

/** Cells between the `✕` in a window's top edge and its right side, the corner included. */
export const CLOSE_INSET = 2;

/** Cells between two controls in a row: the header's buttons, its filter and its counter. */
export const CONTROL_GAP = 1;

/** Cells of padding either side of a button's word, inside its fill. */
export const BUTTON_PADDING = 1;

/** Cells, or rows, a floating window's border takes from its size: one each side. */
export const WINDOW_BORDER = 2;

/** Cells between a floating window's border and what it holds, each side. */
export const WINDOW_PADDING = 2;

/** Cells a floating window keeps clear of the screen's sides at the least. */
export const WINDOW_MARGIN = 2;

/** Cells a floating window's drop shadow sits to the right of the window (#446). */
export const SHADOW_OFFSET_CELLS = 2;

/** Rows a floating window's drop shadow sits below the window (#446). */
export const SHADOW_OFFSET_ROWS = 1;

/** The widest a large window grows: Update, Doctor and Help (#446). */
export const BIG_WINDOW_MAX_WIDTH = 108;

/** Rows a large window keeps free above the activity line, for its shadow. */
export const BIG_WINDOW_FOOT_GAP = 1;

/** Rows between a pager's lines and its status row. */
export const PAGER_STATUS_GAP = 1;

/** Rows a pager's status row takes. */
export const PAGER_STATUS_ROWS = 1;

/** Blank rows under a pager's status row, above its bottom edge. */
export const PAGER_FOOT_ROWS = 1;

/** Rows between the lines a pager keeps at its top, as the Update queue, and the lines it pages. */
export const PAGER_HEAD_GAP = 1;

/** Cells a window line starts in from the window's padding: its glyph or its text (#446). */
export const WINDOW_LINE_INDENT = 1;

/** Cells between a heading rule's step count and its title, as in `── 3 / 11   Upgrade fd`. */
export const HEAD_LEAD_GAP = 3;

/** Rule cells at either end of a heading rule. */
export const HEAD_RULE_CELLS = 2;

/** Cells between a heading rule's line and the words it carries, each side. */
export const HEAD_TITLE_GAP = 1;

/** Rows one line of text takes, such as a pill row or the loading card's count (#446). */
export const LINE_ROWS = 1;

/** The longest a check's name column grows in the Doctor window, past which a name is cut. */
export const CHECK_NAME_MAX = 18;

/** Cells between a label column and its value: a check's name, a key, a fact's label. */
export const LABEL_GAP = 2;

/** Rows between the System window's facts and its frame, and the About window's blocks. */
export const WINDOW_BLOCK_GAP = 1;

/** The widest the System and About windows grow. */
export const SMALL_WINDOW_MAX_WIDTH = 72;

/** Cells the loading card's list takes: a plugin's glyph, its name and how its check went. */
export const LOADING_LIST_CELLS = 44;

/** Cells between the loading card's list of plugins and its brand. */
export const BRAND_GAP = 4;

/** Cells between the two buttons of a confirm dialog. */
export const DIALOG_BUTTON_GAP = 2;

/** Rows a dialog's row of buttons takes. */
export const DIALOG_BUTTON_ROWS = 1;

/** Cells of padding either side of a dialog button's words, inside its fill. */
export const DIALOG_BUTTON_PADDING = 1;

/** The packages a confirm dialog lists before it says how many more there are. */
export const DIALOG_LIST_ROWS = 8;

/** The Info sidebar's share of the terminal's width (#497, #566). */
export const INFO_SHARE = 0.41;

/**
 * Cells the Info sidebar takes at least, its border included (#497, #566).
 * The share already gives more from {@link INFO_DOCK_MIN_WIDTH} up, so the
 * floor holds only if the share or the dock width changes.
 */
export const INFO_MIN_CELLS = 43;

/** Cells the Info sidebar takes at most, its border included (#497, #566). */
export const INFO_MAX_CELLS = 58;

/** Terminal columns below which I opens Info as a floating window rather than the sidebar (#497, #566). */
export const INFO_DOCK_MIN_WIDTH = 110;

/** The bundle card's share of the package card's content width on the BUNDLES tab (layout H). */
export const BUNDLE_CARD_SHARE = 0.48;

/** Cells the bundle card takes at least, its border included (layout H). */
export const BUNDLE_CARD_MIN_CELLS = 44;

/** Cells the bundle card takes at most, its border included (layout H). */
export const BUNDLE_CARD_MAX_CELLS = 76;

/** Cells between the package card and the Info sidebar (#497). */
export const INFO_GAP = 1;

/** Rows the Info window leaves the screen, so the top bar and the bottom bar stay in sight (#497). */
export const INFO_WINDOW_ROOM = 4;

/** Cells the rest of a long info line sits in from its first row (#497). */
export const INFO_WRAP_INDENT = 2;

/** Rows the wheel moves a card's list for each notch. */
export const WHEEL_ROWS = 3;

/** Milliseconds between two presses on one row that make a double click. */
export const DOUBLE_CLICK_MS = 400;

/** Milliseconds a changed theme shows its name in the middle of the screen (#535). */
export const THEME_FLASH_MS = 1500;

/** Cells of padding either side of the key on an Alt key cap (#535). */
export const ALT_CAP_PADDING = 1;

/** Cells between an Alt key cap and the label whose key it shows (#535). */
export const ALT_CAP_GAP = 1;

/**
 * Cells between two folder tabs. Each tab's own sides part it from the
 * next, so the row adds none.
 */
export const TAB_GAP = 0;

/** Cells of padding either side of a pill's text, inside its caps, or of an unselected tab's. */
export const PILL_PADDING = 1;

/** Cells each end of a pill takes: a round cap, or a square pill's blank end. */
export const PILL_CAP = 1;

/** Cells between a clipped tab row's overflow count, `‹N` or `N›`, and the tab beside it. */
export const CLIP_GAP = 1;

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

/** Cells between a status glyph and the text after it, as the activity line has it. */
export const GLYPH_GAP = 1;

/** Cells a status glyph and its gap take before the text of a line. */
export const GLYPH_CELLS = 1 + GLYPH_GAP;

/** Cells between a search result's name and its note. */
export const NOTE_GAP = 2;

/** The most of a search result's row its name column takes, so the notes keep the rest. */
export const RESULT_NAME_SHARE = 0.5;

/** Rows the search overlay's head takes above its results, and the help's above its keys. */
export const OVERLAY_HEAD_ROWS = 1;

/** Cells either side of the words set into a card's top edge. */
export const TITLE_GAP = 1;

/** Cells of the muted fill either side of a plain empty state's title (layout H). */
export const BLANK_PILL_PADDING = 2;

/** Cells between a problem card's side and the reason inside it (layout H). */
export const BLANK_CARD_PADDING = 2;

/** The fewest cells between a problem card and each side of its view (layout H). */
export const BLANK_CARD_MARGIN = 2;

/** Cells between a box's side and what it holds, as in the doctor tab's system box. */
export const BOX_PADDING = 1;

/** Cells between a label and what follows it on the doctor tab: a fact's value, a finding's detail. */
export const FACT_GAP = 2;

/** Blank rows between two blocks of the doctor tab's report. */
export const BLOCK_GAP = 1;

/** Rows of context a scrolled list keeps in view above and below its cursor. */
export const SCROLL_CONTEXT = 2;

/** Rows the table's column heads take. */
export const TABLE_HEAD_ROWS = 1;

/** Rows the top bar takes: the breadcrumb and the buttons (layout H). */
export const TAB_BAR_ROWS = 1;

/**
 * Rows the folder tabs take (layout H): the tabs' tops, their labels, then
 * the package card's top edge, which opens under the selected tab.
 */
export const FOLDER_ROWS = 3;

/** Cells of the package card's top edge between its left corner and the first folder tab. */
export const FOLDER_LEAD = 2;

/** Rows the activity line takes under the cards, on a view with no Display row. */
export const ACTIVITY_ROWS = 1;

/** Rows the Actions row takes under the cards: its one row of buttons, with no card (layout H). */
export const ACTIONS_ROWS = 1;

/** Rows the bottom bar takes at the foot of the screen. */
export const HINT_ROWS = 1;

/** Cells inside the screen's padding in a terminal `width` columns wide. */
export const screenInner = (width: number): number => width - 2 * SCREEN_PADDING;

/** Cells a card's border and padding take from its width, both sides. */
export const CARD_FRAME_CELLS = 2 * (CARD_BORDER + CARD_PADDING);

/** Cells inside a card's border and padding in a terminal `width` columns wide. */
export const cardInner = (width: number): number => screenInner(width) - CARD_FRAME_CELLS;

/** `cells` blank cells, for a gap inside a line of text. */
export const spaces = (cells: number): string => ' '.repeat(cells);
