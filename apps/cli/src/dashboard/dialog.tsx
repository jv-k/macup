/**
 * The Dashboard's small windows (#445): Update all's confirm dialog and the
 * Actions menu.
 *
 * Update all's confirm dialog: a floating window over the cards that
 * asks before Update all runs. It lists the first packages it will update,
 * each with its plugin and its installed and latest versions, then how many
 * more, then two buttons. The yes button has the focus when it opens. A
 * click on either button answers it, and the keys are the key map's
 * `confirm-all` layer.
 *
 * While Alt is held (#535), each button and menu entry shows its key as a
 * bright cap to the left of its label, and the window widens to hold it.
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import type { ActionEntry } from './actions';
import { DIALOG_KEYS, actionKey } from './keymap';
import {
  BUTTON_PADDING,
  COLUMN_GAP,
  DIALOG_BUTTON_GAP,
  DIALOG_BUTTON_PADDING,
  DIALOG_BUTTON_ROWS,
  DIALOG_LIST_ROWS,
  TITLE_GAP,
  WINDOW_BORDER,
  WINDOW_MARGIN,
  WINDOW_PADDING,
  spaces,
} from './layout';
import { AltCap, type Palette, selectedFill } from './pill';
import { type Row, fitWords } from './rows';
import { altCapCells } from './size';

/** Rows the dialog holds besides its list: the question, two blank rows and the buttons. */
const DIALOG_FRAME_ROWS = 4;

/** What the dialog lists for each package: its name, plugin and versions. */
const packageLine = (row: Row): string => {
  const versions =
    row.installed !== undefined && row.latest !== undefined
      ? `${row.installed} ${GLYPHS.arrow} ${row.latest}`
      : (row.latest ?? row.installed ?? '');
  return [row.name, row.backend, versions].join(spaces(COLUMN_GAP)).trimEnd();
};

/** One of the dialog's buttons, filled when it has the focus, after its Alt key cap while Alt is held. */
function Button({
  label,
  cap,
  focused,
  colors,
  onPress,
}: {
  label: string;
  cap: string | undefined;
  focused: boolean;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  const pad = spaces(DIALOG_BUTTON_PADDING);
  const style = focused ? selectedFill(colors) : { fg: colors.text, bg: colors.cap };
  return (
    <text wrapMode="none" onMouseDown={onPress}>
      <AltCap cap={cap} colors={colors} />
      <span {...style}>{`${pad}${label}${pad}`}</span>
    </text>
  );
}

/**
 * Update all's dialog, centred in the package card's body, `width` cells by
 * `height` rows, which it takes in place of the table. Drawn over the table,
 * it would let the rows show through its blank cells, since no theme names
 * the terminal's background for it to fill with.
 */
export function UpdateAllDialog({
  rows,
  where,
  focus,
  alt = false,
  width,
  height,
  colors,
  onYes,
  onNo,
}: {
  /** The outdated packages Update all will update. */
  rows: readonly Row[];
  /** Where it updates them: `in every plugin`, or `in BREW`. */
  where: string;
  /** The button with the focus: 0 for yes, 1 for Cancel. */
  focus: 0 | 1;
  /** Whether Alt is held, so each button shows its key (#535). */
  alt?: boolean;
  width: number;
  height: number;
  colors: Palette;
  onYes: () => void;
  onNo: () => void;
}): ReactNode {
  const noun = rows.length === 1 ? 'package' : 'packages';
  const question = `Update ${rows.length} outdated ${noun} ${where}?`;
  const listed = rows.slice(0, DIALOG_LIST_ROWS);
  const more = rows.length - listed.length;
  const lines = [...listed.map(packageLine), ...(more > 0 ? [`And ${more} more.`] : [])];
  const yes = `Update ${rows.length} ${noun}`;
  const caps = alt ? DIALOG_KEYS : { yes: undefined, no: undefined };
  const buttons =
    (
      [
        [yes, caps.yes],
        ['Cancel', caps.no],
      ] as const
    ).reduce(
      (sum, [label, cap]) =>
        sum + altCapCells(cap) + visualWidth(label) + 2 * DIALOG_BUTTON_PADDING,
      0,
    ) + DIALOG_BUTTON_GAP;
  const inner = Math.min(
    width - 2 * WINDOW_MARGIN - 2 * WINDOW_PADDING - WINDOW_BORDER,
    Math.max(visualWidth(question), buttons, ...lines.map(visualWidth)),
  );
  const boxWidth = inner + 2 * WINDOW_PADDING + WINDOW_BORDER;
  const boxHeight = Math.min(height, lines.length + DIALOG_FRAME_ROWS + WINDOW_BORDER);
  return (
    <box
      marginLeft={Math.max(0, Math.floor((width - boxWidth) / 2))}
      marginTop={Math.max(0, Math.floor((height - boxHeight) / 2))}
      flexShrink={0}
      width={boxWidth}
      height={boxHeight}
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={colors.accent}
      title={`${spaces(TITLE_GAP)}Update all${spaces(TITLE_GAP)}`}
      titleAlignment="left"
      paddingLeft={WINDOW_PADDING}
      paddingRight={WINDOW_PADDING}
    >
      <text wrapMode="none" fg={colors.text} attributes={TextAttributes.BOLD}>
        {fitWords(question, inner).trimEnd()}
      </text>
      <text>{spaces(inner)}</text>
      {lines.map((line) => (
        <text key={line} wrapMode="none" fg={colors.muted}>
          {fitWords(line, inner).padEnd(inner)}
        </text>
      ))}
      <text>{spaces(inner)}</text>
      <box flexDirection="row" height={DIALOG_BUTTON_ROWS}>
        <Button label={yes} cap={caps.yes} focused={focus === 0} colors={colors} onPress={onYes} />
        <text>{spaces(DIALOG_BUTTON_GAP)}</text>
        <Button label="Cancel" cap={caps.no} focused={focus === 1} colors={colors} onPress={onNo} />
      </box>
    </box>
  );
}

/**
 * The Actions menu (#445), centred in the package card's body in place of
 * the table, as Update all's dialog is. Its title names the row, or how many
 * rows are marked, and it lists only its entries, the one at its cursor
 * filled. A click on an entry runs it.
 */
export function ActionsMenu({
  title,
  entries,
  cursor,
  alt = false,
  width,
  height,
  colors,
  onRun,
}: {
  title: string;
  entries: readonly ActionEntry[];
  cursor: number;
  /** Whether Alt is held, so each entry shows its key (#535). */
  alt?: boolean;
  width: number;
  height: number;
  colors: Palette;
  onRun: (index: number) => void;
}): ReactNode {
  const capOf = (entry: ActionEntry) => (alt ? actionKey(entry.id) : undefined);
  const inner = Math.min(
    width - 2 * WINDOW_MARGIN - 2 * WINDOW_PADDING - WINDOW_BORDER,
    Math.max(
      visualWidth(title) + 2 * TITLE_GAP,
      ...entries.map((e) => altCapCells(capOf(e)) + visualWidth(e.label) + 2 * BUTTON_PADDING),
    ),
  );
  const boxWidth = inner + 2 * WINDOW_PADDING + WINDOW_BORDER;
  const boxHeight = Math.min(height, entries.length + WINDOW_BORDER);
  const pad = spaces(BUTTON_PADDING);
  return (
    <box
      marginLeft={Math.max(0, Math.floor((width - boxWidth) / 2))}
      marginTop={Math.max(0, Math.floor((height - boxHeight) / 2))}
      flexShrink={0}
      width={boxWidth}
      height={boxHeight}
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={colors.accent}
      title={`${spaces(TITLE_GAP)}${title}${spaces(TITLE_GAP)}`}
      titleAlignment="left"
      paddingLeft={WINDOW_PADDING}
      paddingRight={WINDOW_PADDING}
    >
      {entries.map((entry, i) => {
        const at = i === cursor;
        const style = at ? selectedFill(colors) : { fg: colors.text };
        return (
          <text key={entry.id} wrapMode="none" onMouseDown={() => onRun(i)}>
            <AltCap cap={capOf(entry)} colors={colors} />
            <span {...style}>
              {`${pad}${entry.label}${pad}`.padEnd(inner - altCapCells(capOf(entry)))}
            </span>
          </text>
        );
      })}
    </box>
  );
}
