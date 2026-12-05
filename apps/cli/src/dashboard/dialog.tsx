/**
 * Update all's confirm dialog (#445): a floating window over the cards that
 * asks before Update all runs. It lists the first packages it will update,
 * each with its plugin and its installed and latest versions, then how many
 * more, then two buttons. The yes button has the focus when it opens. A
 * click on either button answers it, and the keys are the key map's
 * `confirm-all` layer.
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import {
  DIALOG_BUTTON_GAP,
  DIALOG_BUTTON_PADDING,
  DIALOG_LIST_ROWS,
  TITLE_GAP,
  WINDOW_BORDER,
  WINDOW_MARGIN,
  WINDOW_PADDING,
  spaces,
} from './layout';
import type { Palette } from './pill';
import { type Row, fitWords } from './rows';

/** Rows the dialog holds besides its list: the question, two blank rows and the buttons. */
const DIALOG_FRAME_ROWS = 4;

/** What the dialog lists for each package: its name, plugin and versions. */
const packageLine = (row: Row): string => {
  const versions =
    row.installed !== undefined && row.latest !== undefined
      ? `${row.installed} ${GLYPHS.arrow} ${row.latest}`
      : (row.latest ?? row.installed ?? '');
  return `${row.name}  ${row.backend}  ${versions}`.trimEnd();
};

/** One of the dialog's buttons, filled when it has the focus. */
function Button({
  label,
  focused,
  colors,
  onPress,
}: {
  label: string;
  focused: boolean;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  const pad = spaces(DIALOG_BUTTON_PADDING);
  const style = focused
    ? colors.pillSelected === undefined
      ? { attributes: TextAttributes.INVERSE | TextAttributes.BOLD }
      : { fg: colors.pillSelectedText, bg: colors.pillSelected, attributes: TextAttributes.BOLD }
    : { fg: colors.text, bg: colors.cap };
  return (
    <text wrapMode="none" onMouseDown={onPress}>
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
  const buttons =
    visualWidth(yes) + visualWidth('Cancel') + 4 * DIALOG_BUTTON_PADDING + DIALOG_BUTTON_GAP;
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
      <box flexDirection="row" height={1}>
        <Button label={yes} focused={focus === 0} colors={colors} onPress={onYes} />
        <text>{spaces(DIALOG_BUTTON_GAP)}</text>
        <Button label="Cancel" focused={focus === 1} colors={colors} onPress={onNo} />
      </box>
    </box>
  );
}
