/**
 * The rescan window and the hook that drives it (#677). The keys and the
 * lines are data in `rescan.ts`. This module scans each plugin through the
 * session as the window opens, and hands the accepted lists back to the
 * Dashboard, which tracks them with the `rescan` verb.
 *
 * @module
 */

import { type ReactNode, useRef, useState } from 'react';
import type { DetectedGroup } from '../plugins/detect';
import { LinesView } from './doctor';
import { WINDOW_BLOCK_GAP, WINDOW_BORDER } from './layout';
import type { Palette } from './pill';
import { RESCAN_TITLE, type Rescan, landRescan, newRescan, rescanKey, rescanLines } from './rescan';
import type { DashboardSession } from './session';
import { type Screen, contentBox, innerCells } from './size';
import { FloatingWindow, smallWindowWidth } from './windows';
import type { WizardKey } from './wizard';

/** The rescan's state, and what opens it and drives it. */
export interface RescanHook {
  /** The rescan, or undefined while its window is closed. */
  readonly rescan: Rescan | undefined;
  /** Open the window and scan `backends`, each on its own. */
  open(backends: readonly string[]): void;
  /** Answer one key while the window is open. */
  key(key: WizardKey): void;
}

/** How many rows a page key moves the rescan's cursor. */
const RESCAN_PAGE = 5;

/** The rescan for one Dashboard. `enter` hands `track` the lists the person accepted. */
export function useRescan(
  session: DashboardSession,
  track: (groups: readonly DetectedGroup[]) => void,
): RescanHook {
  const [rescan, setRescan] = useState<Rescan | undefined>();
  // A scan that lands after its window closed and another opened is dropped.
  const round = useRef(0);

  const open = (backends: readonly string[]) => {
    const mine = ++round.current;
    setRescan(newRescan(backends));
    for (const id of backends) {
      void session.rescan(id).then((outcome) => {
        if (round.current === mine)
          setRescan((r) => (r === undefined ? r : landRescan(r, id, outcome)));
      });
    }
  };

  const key = (pressed: WizardKey) => {
    if (rescan === undefined) return;
    const { rescan: next, track: groups } = rescanKey(rescan, pressed, RESCAN_PAGE);
    setRescan(next);
    if (groups !== undefined) track(groups);
  };

  return { rescan, open, key };
}

/** The rescan's window, centred on `screen`, as wide as the small windows and as tall as its rows. */
export function RescanWindow({
  rescan,
  spinner,
  screen,
  colors,
  onClose,
}: {
  rescan: Rescan;
  spinner: string;
  screen: Screen;
  colors: Palette;
  onClose: () => void;
}): ReactNode {
  const width = innerCells(smallWindowWidth(screen.width));
  const lines = rescanLines(rescan, { width, spinner });
  const box = contentBox(width, lines.length + 2 * WINDOW_BLOCK_GAP, screen);
  // A screen too short for every row shows the first ones.
  const rows = Math.min(
    lines.length,
    Math.max(0, box.height - WINDOW_BORDER - 2 * WINDOW_BLOCK_GAP),
  );
  return (
    <FloatingWindow
      box={box}
      screen={screen}
      title={RESCAN_TITLE}
      hintsLive
      colors={colors}
      onClose={onClose}
    >
      <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
      <LinesView lines={lines} top={0} rows={rows} colors={colors} />
    </FloatingWindow>
  );
}
