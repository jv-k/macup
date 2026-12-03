/**
 * The theme tokens give each role its colour as an SGR parameter, the form the
 * command line writes (`ui/theme.ts`, #248). The dashboard reads the same
 * tokens, so a theme restyles both surfaces at once (ADR 0064, Look). This
 * module reads each form a theme uses into a colour description the renderer
 * can take, and defines no colour of its own.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { isBackground } from '../ui/theme';

/** A colour as the renderer takes it: 24-bit, or an index into the terminal's palette. */
export type ColorSpec =
  | { readonly rgb: readonly [number, number, number] }
  | { readonly index: number };

/**
 * The colour an SGR parameter names, foreground or background: `38;2;r;g;b`
 * or `48;2;r;g;b`, `38;5;n` or `48;5;n`, `30` to `37` or `40` to `47`, and
 * `90` to `97` or `100` to `107`. Anything else, the empty string included,
 * is the terminal's own colour, returned as `undefined`.
 */
export function sgrColor(params: string): ColorSpec | undefined {
  const parts = params.split(';').map(Number);
  const [first, mode, ...rest] = parts;
  if ((first === 38 || first === 48) && mode === 2 && rest.length === 3) {
    return { rgb: rest as [number, number, number] };
  }
  if ((first === 38 || first === 48) && mode === 5 && rest.length === 1) {
    return { index: rest[0] as number };
  }
  if (parts.length === 1 && first !== undefined) {
    // A background code is its foreground's plus ten.
    const code = isBackground(params) ? first - 10 : first;
    if (code >= 30 && code <= 37) return { index: code - 30 };
    if (code >= 90 && code <= 97) return { index: code - 90 + 8 };
  }
  return undefined;
}
