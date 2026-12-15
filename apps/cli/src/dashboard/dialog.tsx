/**
 * The Dashboard's small windows (#445): Update all's and Uninstall's confirm
 * dialogs, the first-run wizard's skip question (#673) and the Actions menu.
 *
 * Both are floating windows (#536, ADR 0064): each draws on the layer
 * Doctor, Help and the other windows use (`windows.tsx`), centred over the
 * cards, which stay drawn under its dimmed backdrop. The window fills with
 * the theme's panel colour, or the terminal's own background where the
 * theme paints none, so no row text shows through its blank cells. A click
 * outside it closes it as esc does, but the bottom bar stays clear of the
 * backdrop, so a click on a hint such as `y Update` or `enter Run` runs its
 * key as it did before the two floated.
 *
 * Update all's confirm dialog asks before Update all runs, and Update's
 * asks the same way before it updates two or more marked rows. It lists the
 * first packages it will update, each with its plugin and its installed and
 * latest versions in columns that line up (#447), then how many more, then
 * two buttons. The yes button has
 * the focus when it opens. A click on either button answers it, and the
 * keys are the key map's `confirm-all` layer.
 *
 * Uninstall's confirm dialog (#534) asks before Uninstall removes anything.
 * It lists the packages with their installed versions, and opens with
 * Cancel focused. Its yes button is drawn in the theme's bad colour.
 * Its keys are the key map's `confirm-uninstall` layer, the same keys.
 *
 * The dialog that asks before macup updates itself (ADR 0098) names the two
 * versions and how the update is installed. Its keys are the key map's
 * `confirm-self-update` layer, the same keys.
 *
 * The Actions menu draws Uninstall below a rule, in the bad colour, and an
 * entry its rows' plugin cannot run faint, taking no click. The top bar's
 * Refresh button opens the same menu with its own entries (#677).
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
import type { MenuEntry } from './actions';
import { DIALOG_KEYS } from './keymap';
import {
  BUTTON_PADDING,
  COLUMN_GAP,
  DIALOG_BUTTON_GAP,
  DIALOG_BUTTON_PADDING,
  DIALOG_BUTTON_ROWS,
  DIALOG_LIST_ROWS,
  spaces,
} from './layout';
import { AltCap, type Palette, selectedFill } from './pill';
import { type Row, fitCell, fitWords, stateText } from './rows';
import { type MacupUpdate, SELF_UPDATE_LABEL, selfUpdateQuestion } from './self-update';
import { type Screen, altCapCells, contentBox, windowInner, windowTitleCells } from './size';
import { FloatingWindow, QUESTION_Z } from './windows';

/** Rows the dialog holds besides its list: the question, a blank row and the buttons. */
const DIALOG_FRAME_ROWS = 3;

/** Rows a list takes past its lines: the blank row between it and the question. */
const DIALOG_LIST_GAP = 1;

/** What Update all's dialog lists for each package: its name, plugin and versions. */
const packageCells = (row: Row): readonly string[] => {
  const versions =
    row.installed !== undefined && row.latest !== undefined
      ? `${row.installed} ${GLYPHS.arrow} ${row.latest}`
      : (row.latest ?? row.installed ?? '');
  // A held-back row says so, since the run holds it back (#734).
  return [row.name, row.backend, versions, row.state === 'outdated' ? '' : stateText(row.state)];
};

/** What Uninstall's dialog lists for each package: its name, plugin and installed version. */
const installedCells = (row: Row): readonly string[] => [
  row.name,
  row.backend,
  row.installed ?? '',
];

/** One of the dialog's buttons, filled when it has the focus, after its Alt key cap while Alt is held. */
function Button({
  label,
  cap,
  focused,
  bad = false,
  colors,
  onPress,
}: {
  label: string;
  cap: string | undefined;
  focused: boolean;
  /** Whether its words are in the bad colour, as a button that removes software is. */
  bad?: boolean;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  const pad = spaces(DIALOG_BUTTON_PADDING);
  const style = focused
    ? selectedFill(colors)
    : { fg: bad ? colors.bad : colors.text, bg: colors.cap };
  return (
    <text wrapMode="none" onMouseDown={onPress}>
      <AltCap cap={cap} colors={colors} />
      <span {...style}>{`${pad}${label}${pad}`}</span>
    </text>
  );
}

/** What the two dialogs share: a floating window centred on `screen`, over the cards. */
interface DialogProps {
  /** The button with the focus: 0 for yes, 1 for Cancel. */
  focus: 0 | 1;
  /** Whether Alt is held, so each button shows its key (#535). */
  alt?: boolean;
  screen: Screen;
  colors: Palette;
  onYes: () => void;
  /** Cancel, esc, n and a click outside the dialog. */
  onNo: () => void;
}

/** A confirm dialog: its question and its list, then yes and Cancel. */
function ConfirmDialog({
  title,
  question,
  lines,
  yes,
  bad = false,
  z,
  focus,
  alt = false,
  screen,
  colors,
  onYes,
  onNo,
}: DialogProps & {
  /** The layer the dialog draws from, where it can open over a window. */
  z?: number;
  title: string;
  question: string;
  lines: readonly string[];
  /** The yes button's label. */
  yes: string;
  /** Whether the yes button is drawn in the bad colour. */
  bad?: boolean;
}): ReactNode {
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
  const box = contentBox(
    Math.max(windowTitleCells(title), visualWidth(question), buttons, ...lines.map(visualWidth)),
    (lines.length === 0 ? 0 : lines.length + DIALOG_LIST_GAP) + DIALOG_FRAME_ROWS,
    screen,
  );
  const inner = windowInner(box);
  return (
    <FloatingWindow
      box={box}
      screen={screen}
      title={title}
      hintsLive
      {...(z === undefined ? {} : { z })}
      colors={colors}
      onClose={onNo}
    >
      <text wrapMode="none" fg={colors.text} attributes={TextAttributes.BOLD}>
        {fitWords(question, inner).trimEnd()}
      </text>
      {lines.length === 0 ? null : <text>{spaces(inner)}</text>}
      {lines.map((line) => (
        <text key={line} wrapMode="none" fg={colors.muted}>
          {fitWords(line, inner).padEnd(inner)}
        </text>
      ))}
      <text>{spaces(inner)}</text>
      <box flexDirection="row" height={DIALOG_BUTTON_ROWS}>
        <Button
          label={yes}
          cap={caps.yes}
          focused={focus === 0}
          bad={bad}
          colors={colors}
          onPress={onYes}
        />
        <text>{spaces(DIALOG_BUTTON_GAP)}</text>
        <Button label="Cancel" cap={caps.no} focused={focus === 1} colors={colors} onPress={onNo} />
      </box>
    </FloatingWindow>
  );
}

/** `lines` of cells as text, each column as wide as its widest cell, so the columns line up. */
const aligned = (lines: readonly (readonly string[])[]): string[] => {
  const widths = (lines[0] ?? []).map((_, i) =>
    Math.max(...lines.map((cells) => visualWidth(cells[i] ?? ''))),
  );
  return lines.map((cells) =>
    cells
      .map((cell, i) => fitCell(cell, widths[i] ?? 0))
      .join(spaces(COLUMN_GAP))
      .trimEnd(),
  );
};

/** The first packages a dialog lists, in columns, then how many more. */
const listed = (rows: readonly Row[], cells: (row: Row) => readonly string[]): string[] => {
  const shown = rows.slice(0, DIALOG_LIST_ROWS);
  const more = rows.length - shown.length;
  return [...aligned(shown.map(cells)), ...(more > 0 ? [`And ${more} more.`] : [])];
};

/** Update all's dialog, a floating window centred on `screen`, over the cards. */
export function UpdateAllDialog({
  rows,
  where,
  ...dialog
}: DialogProps & {
  /** The outdated packages Update all will update. */
  rows: readonly Row[];
  /** Where it updates them: `in every plugin`, or `in BREW`. */
  where: string;
}): ReactNode {
  const noun = rows.length === 1 ? 'package' : 'packages';
  return (
    <ConfirmDialog
      title="Update all"
      question={`Update ${rows.length} outdated ${noun} ${where}?`}
      lines={listed(rows, packageCells)}
      yes={`Update ${rows.length} ${noun}`}
      {...dialog}
    />
  );
}

/**
 * Update's dialog over two or more marked rows (#718 follow-up), a floating
 * window centred on `screen`, over the cards. It lists the packages as
 * Update all's does, so a person sees what Update is about to do.
 */
export function UpdateSelectedDialog({
  rows,
  ...dialog
}: DialogProps & {
  /** The outdated packages Update will update. */
  rows: readonly Row[];
}): ReactNode {
  return (
    <ConfirmDialog
      title="Update"
      question={`Update ${rows.length} selected packages?`}
      lines={listed(rows, packageCells)}
      yes={`Update ${rows.length} packages`}
      {...dialog}
    />
  );
}

/**
 * The dialog that asks before macup updates itself (ADR 0098), a floating
 * window centred on `screen`, over the cards. It says how the update is
 * installed, and that the Dashboard open now stays on the old version.
 */
export function SelfUpdateDialog({
  update,
  ...dialog
}: DialogProps & {
  /** The newer macup the top bar's button offers. */
  update: MacupUpdate;
}): ReactNode {
  const { question, lines } = selfUpdateQuestion(update);
  return (
    <ConfirmDialog
      title={SELF_UPDATE_LABEL}
      question={question}
      lines={lines}
      yes={`Update to ${update.latest}`}
      {...dialog}
    />
  );
}

/**
 * Uninstall's dialog (#534), a floating window centred on `screen`, over the
 * cards. It says the applist keeps a tracked package only when one is.
 */
export function UninstallDialog({
  rows,
  ...dialog
}: DialogProps & {
  /** The installed packages Uninstall will remove. */
  rows: readonly Row[];
}): ReactNode {
  const noun = rows.length === 1 ? 'package' : 'packages';
  return (
    <ConfirmDialog
      title="Uninstall"
      question={`Uninstall ${rows.length} ${noun}?`}
      lines={listed(rows, installedCells)}
      yes={`Uninstall ${rows.length} ${noun}`}
      bad
      {...dialog}
    />
  );
}

/**
 * The first-run wizard's skip question (#673), over the wizard. It stands
 * alone: yes writes an empty applist, or nothing over an applist on disk
 * (#674), and Cancel keeps the wizard open. No Dashboard key opens the wizard
 * (ADR 0096), so its line names the command that does (#740).
 */
export function SkipSetupDialog(dialog: DialogProps): ReactNode {
  return (
    <ConfirmDialog
      title="Skip setup"
      question="Skip setup?"
      lines={['Run macup setup to open it again.']}
      yes="Skip setup"
      {...dialog}
    />
  );
}

/**
 * The question the close button and each quitting key ask while a verb runs (layout H),
 * `doing` the verb's word, as `Updating`. Quit stops the run, and Cancel
 * keeps the Dashboard open.
 */
export function QuitDialog({ doing, ...dialog }: DialogProps & { doing: string }): ReactNode {
  return (
    <ConfirmDialog
      title="Quit"
      question={`Quit while ${doing.toLowerCase()}?`}
      lines={['Quitting stops the run. What it finished stays done.']}
      yes="Quit"
      z={QUESTION_Z}
      {...dialog}
    />
  );
}

/**
 * The Actions menu (#445), a floating window centred on `screen`, over the
 * cards, as Update all's dialog is. Its title names the row, or how many
 * rows are marked, and it lists only its entries, the one at its cursor
 * filled. A click on an entry runs it, and a click outside closes it.
 * Uninstall sits below a rule, in the bad colour, and a faint entry takes no
 * click (#534). The Refresh menu (#677) is the same menu over its entries,
 * each entry's key from `keyOf`.
 */
export function ActionsMenu<E extends MenuEntry>({
  title,
  entries,
  keyOf,
  cursor,
  alt = false,
  screen,
  colors,
  onRun,
  onClose,
}: {
  title: string;
  entries: readonly E[];
  /** The key that runs an entry inside the menu, which its Alt cap shows. */
  keyOf: (entry: E) => string;
  cursor: number;
  /** Whether Alt is held, so each entry shows its key (#535). */
  alt?: boolean;
  screen: Screen;
  colors: Palette;
  onRun: (index: number) => void;
  onClose: () => void;
}): ReactNode {
  const capOf = (entry: E) => (alt ? keyOf(entry) : undefined);
  const ruled = (entry: E) => entry.id === 'uninstall';
  const box = contentBox(
    Math.max(
      windowTitleCells(title),
      ...entries.map((e) => altCapCells(capOf(e)) + visualWidth(e.label) + 2 * BUTTON_PADDING),
    ),
    entries.length + entries.filter(ruled).length,
    screen,
  );
  const inner = windowInner(box);
  const pad = spaces(BUTTON_PADDING);
  return (
    <FloatingWindow
      box={box}
      screen={screen}
      title={title}
      hintsLive
      colors={colors}
      onClose={onClose}
    >
      {entries.flatMap((entry, i) => {
        const at = i === cursor;
        const fg = entry.faint ? colors.muted : ruled(entry) ? colors.bad : colors.text;
        const style = at ? selectedFill(colors) : { fg };
        const line = (
          <text
            key={entry.id}
            wrapMode="none"
            {...(entry.faint ? {} : { onMouseDown: () => onRun(i) })}
          >
            <AltCap cap={capOf(entry)} colors={colors} />
            <span {...style}>
              {`${pad}${entry.label}${pad}`.padEnd(inner - altCapCells(capOf(entry)))}
            </span>
          </text>
        );
        if (!ruled(entry)) return [line];
        const rule = (
          <text key={`${entry.id} rule`} wrapMode="none" fg={colors.muted}>
            {GLYPHS.rule.repeat(inner)}
          </text>
        );
        return [rule, line];
      })}
    </FloatingWindow>
  );
}
