/**
 * The widgets the dashboard needs that OpenTUI lacks (ADR 0064,
 * Consequences): a spinner, a multi-select and a filter input. Each is a
 * React hook that holds the widget's state, and the dashboard draws it, so
 * the spinner turns in any cell, the marks sit in the row's own marker cells,
 * and the filter input's text sits wherever the dashboard asks for it.
 *
 * Imports nothing from OpenTUI.
 *
 * @module
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { SPINNER_FRAMES } from '../ui/theme';

/** How long each spinner frame shows. */
const SPINNER_MS = 120;

/** A timer's handle, as the global timers and the renderer's clock return it. */
type TimerHandle = ReturnType<typeof setInterval> | number;

/**
 * The timers the spinner turns on. The dashboard passes its renderer's clock,
 * so a render test moves the spinner by moving that clock on.
 */
export interface SpinnerTimers {
  setInterval(fn: () => void, delayMs: number): TimerHandle;
  clearInterval(handle: TimerHandle): void;
}

const GLOBAL_TIMERS: SpinnerTimers = {
  setInterval: (fn, delayMs) => setInterval(fn, delayMs),
  clearInterval: (handle) => clearInterval(handle),
};

/** The spinner frame to draw now. It turns on `timers` while `active` and rests on its first frame. */
export function useSpinner(active: boolean, timers: SpinnerTimers = GLOBAL_TIMERS): string {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    setFrame(0);
    if (!active) return;
    const timer = timers.setInterval(
      () => setFrame((f) => (f + 1) % SPINNER_FRAMES.length),
      SPINNER_MS,
    );
    return () => timers.clearInterval(timer);
  }, [active, timers]);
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

/** The parts of a key press the filter input reads. OpenTUI's key events have them all. */
export interface FilterKey {
  readonly name: string;
  readonly sequence: string;
  readonly ctrl: boolean;
  readonly meta: boolean;
}

/** What one key does to a filter input: change its text, submit it, or cancel it. */
export type FilterEdit =
  | { readonly kind: 'edit'; readonly value: string }
  | { readonly kind: 'submit'; readonly value: string }
  | { readonly kind: 'cancel' };

/** Whether `key` is Return, which terminals name either way. */
export const isReturn = (key: Pick<FilterKey, 'name'>): boolean =>
  key.name === 'return' || key.name === 'enter';

/**
 * What `key` does to the filter text `value`. Return submits, Escape cancels,
 * Backspace takes the last character, and a printable character adds itself.
 * Any other key leaves the text as it is.
 */
export function editFilter(value: string, key: FilterKey): FilterEdit {
  if (isReturn(key)) return { kind: 'submit', value };
  if (key.name === 'escape') return { kind: 'cancel' };
  if (key.name === 'backspace') return { kind: 'edit', value: value.slice(0, -1) };
  const printable = !key.ctrl && !key.meta && key.sequence.length === 1 && key.sequence >= ' ';
  return { kind: 'edit', value: printable ? value + key.sequence : value };
}

/** A line of text a person types into, one key at a time. */
export interface FilterInput {
  readonly value: string;
  /** Apply one key, and say what it did. A submit carries the text as it stands after every key before it. */
  key(key: FilterKey): FilterEdit;
  clear(): void;
}

/** The filter input over one line of text. */
export function useFilterInput(): FilterInput {
  const [value, setValue] = useState('');
  // Keys that land in one frame each edit the text the one before left, and
  // a Return among them submits that text, not the text the last frame drew.
  const latest = useRef('');
  const key = useCallback((pressed: FilterKey) => {
    const edit = editFilter(latest.current, pressed);
    if (edit.kind === 'edit') {
      latest.current = edit.value;
      setValue(edit.value);
    }
    return edit;
  }, []);
  const clear = useCallback(() => {
    latest.current = '';
    setValue('');
  }, []);
  return { value, key, clear };
}
