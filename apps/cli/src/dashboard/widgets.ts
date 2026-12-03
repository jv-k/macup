/**
 * The two widgets the dashboard needs that OpenTUI lacks (ADR 0064,
 * Consequences): a spinner and a multi-select. Each is a React hook that
 * holds the widget's state, and the table draws it, so the spinner turns in
 * any cell and the marks sit in the row's own marker cells.
 *
 * Imports nothing from OpenTUI.
 *
 * @module
 */

import { useCallback, useEffect, useState } from 'react';
import { SPINNER_FRAMES } from '../ui/theme';

/** How long each spinner frame shows. */
const SPINNER_MS = 120;

/** The spinner frame to draw now. It turns while `active` and rests on its first frame. */
export function useSpinner(active: boolean): string {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    setFrame(0);
    if (!active) return;
    const timer = setInterval(() => setFrame((f) => (f + 1) % SPINNER_FRAMES.length), SPINNER_MS);
    return () => clearInterval(timer);
  }, [active]);
  return SPINNER_FRAMES[frame] ?? '';
}

/** A set of marked keys, toggled one at a time and cleared together. */
export interface MultiSelect {
  readonly marked: ReadonlySet<string>;
  toggle(key: string): void;
  clear(): void;
}

/** The multi-select over the table's row keys. */
export function useMultiSelect(): MultiSelect {
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = useCallback((key: string) => {
    setMarked((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);
  const clear = useCallback(() => setMarked(new Set()), []);
  return { marked, toggle, clear };
}
