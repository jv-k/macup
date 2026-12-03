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
  | { readonly kind: 'submit' }
  | { readonly kind: 'cancel' };

/**
 * What `key` does to the filter text `value`. Return submits, Escape cancels,
 * Backspace takes the last character, and a printable character adds itself.
 * Any other key leaves the text as it is.
 */
export function editFilter(value: string, key: FilterKey): FilterEdit {
  if (key.name === 'return' || key.name === 'enter') return { kind: 'submit' };
  if (key.name === 'escape') return { kind: 'cancel' };
  if (key.name === 'backspace') return { kind: 'edit', value: value.slice(0, -1) };
  const printable = !key.ctrl && !key.meta && key.sequence.length === 1 && key.sequence >= ' ';
  return { kind: 'edit', value: printable ? value + key.sequence : value };
}

/** A line of text a person types into, one key at a time. */
export interface FilterInput {
  readonly value: string;
  /** Apply one key. Says `submit` or `cancel` when the key ends the input. */
  key(key: FilterKey): 'submit' | 'cancel' | undefined;
  clear(): void;
}

/** The filter input over one line of text. */
export function useFilterInput(): FilterInput {
  const [value, setValue] = useState('');
  // Keys that land in one frame each edit the text the one before left.
  const key = useCallback((pressed: FilterKey) => {
    const edit = editFilter('', pressed);
    if (edit.kind !== 'edit') return edit.kind;
    setValue((prev) => {
      const next = editFilter(prev, pressed);
      return next.kind === 'edit' ? next.value : prev;
    });
    return undefined;
  }, []);
  const clear = useCallback(() => setValue(''), []);
  return { value, key, clear };
}
