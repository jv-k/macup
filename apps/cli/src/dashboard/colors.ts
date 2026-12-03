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

/** A colour as the renderer takes it: 24-bit, or an index into the terminal's palette. */
export type ColorSpec =
  | { readonly rgb: readonly [number, number, number] }
  | { readonly index: number };

/**
 * The colour an SGR foreground parameter names: `38;2;r;g;b`, `38;5;n`, `30`
 * to `37` or `90` to `97`. Anything else, the empty string included, is the
 * terminal's own colour, returned as `undefined`.
 */
export function sgrColor(params: string): ColorSpec | undefined {
  const parts = params.split(';').map(Number);
  const [first, mode, ...rest] = parts;
  if (first === 38 && mode === 2 && rest.length === 3) {
    return { rgb: rest as [number, number, number] };
  }
  if (first === 38 && mode === 5 && rest.length === 1) return { index: rest[0] as number };
  if (parts.length === 1 && first !== undefined) {
    if (first >= 30 && first <= 37) return { index: first - 30 };
    if (first >= 90 && first <= 97) return { index: first - 90 + 8 };
  }
  return undefined;
}
