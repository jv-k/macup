/**
 * The dashboard's tabs (ADR 0064, Layout): an ALL tab, one tab for each
 * backend in the registry, a bundles tab (#350) and a doctor tab, in that
 * order.
 *
 * A backend's badge is how many packages the applist tracks for it, read
 * through the operations module, so the bar shows at once without asking any
 * backend. A backend that tracks nothing in the applist (Xcode, macOS) gets no
 * badge, because a count there would always read 0. The ALL tab's badge is the
 * sum. The bundles and doctor tabs have none yet.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { type TrackedStore, trackedNames } from '../plugins/operations';
import type { Plugin } from '../plugins/types';

/** The ALL tab's id. */
export const ALL_TAB = 'all';
/** The bundles tab's id. */
export const BUNDLES_TAB = 'bundles';
/** The doctor tab's id. */
export const DOCTOR_TAB = 'doctor';

/** One tab in the bar. */
export interface Tab {
  /** `all`, a backend's plugin id, `bundles` or `doctor`. */
  readonly id: string;
  /** What the tab says. The bar draws it in capitals. */
  readonly label: string;
  /** A short count after the label, absent when the tab has nothing to count. */
  readonly badge?: string;
}

/** A tab's label where its plugin's id is not the word for it (#445). */
const LABELS: Readonly<Record<string, string>> = { appstore: 'app store' };

/** The tabs for these backends, with badges from `store`. */
export function buildTabs(plugins: readonly Plugin[], store: TrackedStore): Tab[] {
  let total = 0;
  const backends = plugins.map((plugin): Tab => {
    const { id, configKeys } = plugin.manifest;
    const label = LABELS[id] ?? id;
    if (configKeys.length === 0) return { id, label };
    const tracked = trackedNames(plugin, store).length;
    total += tracked;
    return { id, label, badge: String(tracked) };
  });
  return [
    { id: ALL_TAB, label: ALL_TAB, badge: String(total) },
    ...backends,
    { id: BUNDLES_TAB, label: BUNDLES_TAB },
    { id: DOCTOR_TAB, label: DOCTOR_TAB },
  ];
}
