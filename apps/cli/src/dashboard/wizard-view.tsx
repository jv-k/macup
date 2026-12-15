/**
 * The first-run wizard's window and the hook that drives it (#673, ADR
 * 0096). The steps, the keys and the lines are data in `wizard.ts`. This
 * module runs what a key asks through the session: each plugin's
 * availability as the wizard opens, the scan of the ticked plugins, and the
 * preview of the starter bundle at the cursor (ADR 0057). The finish and the
 * skip go back to the Dashboard, which runs the setup verb.
 *
 * @module
 */

import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { DetectedGroup } from '../plugins/detect';
import { LinesView } from './doctor';
import { WINDOW_BLOCK_GAP, WINDOW_BORDER } from './layout';
import type { Palette } from './pill';
import type { DashboardSession } from './session';
import { type Screen, contentBox, innerCells } from './size';
import type { ViewLine } from './window-lines';
import { FloatingWindow, smallWindowWidth } from './windows';
import {
  type BundleGlance,
  type Wizard,
  type WizardKey,
  glanceOf,
  landAvailability,
  landScan,
  newWizard,
  scanEach,
  starterEntries,
  wizardKey,
  wizardLines,
  wizardTitle,
} from './wizard';

/** The wizard's state and the key that drives it. */
export interface WizardHook {
  /** The wizard, or undefined once it has closed or when it never opened. */
  readonly wizard: Wizard | undefined;
  /** The preview of each starter bundle planned so far, by name. */
  readonly glances: ReadonlyMap<string, BundleGlance>;
  /** Answer one key while the wizard is open. */
  key(key: WizardKey): void;
}

/** What the Dashboard does when the wizard ends. */
export interface WizardEnds {
  /** Write the accepted lists and install the bundles, in the Update window. */
  readonly finish: (groups: readonly DetectedGroup[], bundles: readonly string[]) => void;
  /** Write an empty applist and show the empty Dashboard. */
  readonly skip: () => void;
}

/** How many rows a page key moves the wizard's cursor. */
const WIZARD_PAGE = 5;

/**
 * The wizard for one Dashboard, open from the first frame when `opens`. As it
 * opens, it asks each plugin whether it can run here.
 */
export function useWizard(session: DashboardSession, opens: boolean, ends: WizardEnds): WizardHook {
  const [wizard, setWizard] = useState<Wizard | undefined>(() =>
    opens
      ? newWizard(
          session.wizardPlugins().map((p) => p.manifest.id),
          starterEntries(),
          session.disabledPlugins(),
        )
      : undefined,
  );
  const [glances, setGlances] = useState<ReadonlyMap<string, BundleGlance>>(new Map());
  // A scan that lands after the person went back and started another is dropped.
  const round = useRef(0);

  useEffect(() => {
    if (!opens) return;
    for (const plugin of session.wizardPlugins()) {
      const id = plugin.manifest.id;
      void session.availability(id).then((availability) => {
        setWizard((w) => (w === undefined ? w : landAvailability(w, id, availability)));
      });
    }
  }, [opens, session]);

  // The Bundles step reads the preview of the bundle at its cursor, once each.
  const atBundle = wizard?.step === 'bundles' ? wizard.bundles[wizard.cursor]?.name : undefined;
  useEffect(() => {
    if (atBundle === undefined || glances.has(atBundle)) return;
    setGlances((prev) => new Map(prev).set(atBundle, { kind: 'planning' }));
    void session.planBundle('bundle-install', atBundle).then((outcome) => {
      const glance: BundleGlance =
        outcome.kind === 'failed'
          ? outcome
          : outcome.preview.verb === 'bundle-install'
            ? glanceOf(outcome.preview.plan.preview.packages)
            : { kind: 'failed', reason: 'The preview is not an install' };
      setGlances((prev) => new Map(prev).set(atBundle, glance));
    });
  }, [atBundle, glances, session]);

  const key = (pressed: WizardKey) => {
    if (wizard === undefined) return;
    const { wizard: next, effect } = wizardKey(wizard, pressed, WIZARD_PAGE);
    if (effect?.kind === 'finish') {
      setWizard(undefined);
      return ends.finish(effect.groups, effect.bundles);
    }
    if (effect?.kind === 'skip') {
      setWizard(undefined);
      return ends.skip();
    }
    setWizard(next);
    if (effect?.kind === 'scan')
      scanEach(
        round,
        effect.backends,
        (id) => session.scan(id),
        (id, outcome) => setWizard((w) => (w === undefined ? w : landScan(w, id, outcome))),
      );
  };

  return { wizard, glances, key };
}

/**
 * A window of the lines `draw` makes at its inner width, centred on `screen`,
 * as wide as the small windows and as tall as its lines. The wizard's window
 * and the rescan window (`rescan-view.tsx`) are both one.
 */
export function ScanWindow({
  title,
  draw,
  screen,
  stays = false,
  colors,
  onClose,
}: {
  title: string;
  draw: (width: number) => readonly ViewLine[];
  screen: Screen;
  /** Whether a click outside it leaves it open. */
  stays?: boolean;
  colors: Palette;
  onClose: () => void;
}): ReactNode {
  const width = innerCells(smallWindowWidth(screen.width));
  const lines = draw(width);
  const box = contentBox(width, lines.length + 2 * WINDOW_BLOCK_GAP, screen);
  // A screen too short for every line shows the first ones.
  const rows = Math.min(
    lines.length,
    Math.max(0, box.height - WINDOW_BORDER - 2 * WINDOW_BLOCK_GAP),
  );
  return (
    <FloatingWindow
      box={box}
      screen={screen}
      title={title}
      hintsLive
      stays={stays}
      colors={colors}
      onClose={onClose}
    >
      <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
      <LinesView lines={lines} top={0} rows={rows} colors={colors} />
    </FloatingWindow>
  );
}

/** The wizard's window, as tall as its step. */
export function WizardWindow({
  wizard,
  glances,
  applistPath,
  existing,
  names,
  leaves,
  spinner,
  screen,
  colors,
  onClose,
}: {
  wizard: Wizard;
  glances: ReadonlyMap<string, BundleGlance>;
  applistPath: string;
  /** Whether the applist is on disk already, as under `macup setup` (#674). */
  existing: boolean;
  /** Each plugin's display name, by id. */
  names: ReadonlyMap<string, string>;
  /** The plugins whose scan leaves dependencies out (ADR 0051). */
  leaves: ReadonlySet<string>;
  spinner: string;
  screen: Screen;
  colors: Palette;
  /** The `✕` in its top edge: asks whether to skip the setup, as q does. */
  onClose: () => void;
}): ReactNode {
  // The wizard closes only through its own keys and its `✕`, so a click outside it does nothing.
  return (
    <ScanWindow
      title={wizardTitle(wizard.step)}
      draw={(width) =>
        wizardLines(wizard, { applistPath, existing, width, spinner, names, glances, leaves })
      }
      screen={screen}
      stays
      colors={colors}
      onClose={onClose}
    />
  );
}
