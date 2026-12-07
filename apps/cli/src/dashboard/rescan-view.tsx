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
import type { Palette } from './pill';
import { RESCAN_TITLE, type Rescan, landRescan, newRescan, rescanKey, rescanLines } from './rescan';
import type { DashboardSession } from './session';
import type { Screen } from './size';
import { type WizardKey, scanEach } from './wizard';
import { ScanWindow } from './wizard-view';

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
    setRescan(newRescan(backends));
    scanEach(
      round,
      backends,
      (id) => session.rescan(id),
      (id, outcome) => setRescan((r) => (r === undefined ? r : landRescan(r, id, outcome))),
    );
  };

  const key = (pressed: WizardKey) => {
    if (rescan === undefined) return;
    const { rescan: next, track: groups } = rescanKey(rescan, pressed, RESCAN_PAGE);
    setRescan(next);
    if (groups !== undefined) track(groups);
  };

  return { rescan, open, key };
}

/** The rescan's window, as tall as its rows. */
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
  return (
    <ScanWindow
      title={RESCAN_TITLE}
      draw={(width) => rescanLines(rescan, { width, spinner })}
      screen={screen}
      colors={colors}
      onClose={onClose}
    />
  );
}
