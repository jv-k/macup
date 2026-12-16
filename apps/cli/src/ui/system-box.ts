/**
 * The system information box (#262): the machine facts from
 * {@link SystemInfo}, one labelled row each, inside a rounded frame.
 *
 * The box takes its natural width and narrows to the terminal when the
 * terminal is narrower, wrapping a long value under its own column rather
 * than cutting it, because a cut-off build number or backend list is worse
 * in a bug report than one more row. Doctor prints it above its sections, and
 * it draws only with the theme tokens so the dashboard header can reuse it
 * once the dashboard shell lands (#260).
 *
 * @module
 */

import type { SystemInfo } from '../system-info';
import { GLYPHS, type Painter, type Role, paint } from './theme';
import { visualWidth, wrapAnsiToWidth } from './width';

/** The title in the box's top border. */
export const SYSTEM_TITLE = 'SYSTEM';
const UNKNOWN = 'Unknown';
/** Cells between the label column and the value column. */
const GAP = 2;
/** The side, then a space, on each edge of a row. */
const EDGE = 2;
/** Below this many cells a value column wraps every word, so the box stops narrowing there. */
const MIN_VALUE_CELLS = 10;

/** Options for {@link renderSystemBox}. */
export interface SystemBoxOptions {
  /** The terminal's columns. Omitted, the box takes its natural width. */
  readonly width?: number;
  /** The colours to draw with. Defaults to the live theme and colour decision. */
  readonly painter?: Painter;
  /**
   * Whether the box lists the plugins' versions. The doctor leaves them out,
   * since its Plugins section names each version with its path.
   */
  readonly plugins?: boolean;
}

// Memory is counted in powers of two and disks in powers of ten, the way
// macOS itself reports each, so the box agrees with About This Mac.
function gigabytes(bytes: number, unit: number): string {
  const gb = bytes / unit;
  const shown = gb >= 10 ? Math.round(gb) : Math.round(gb * 10) / 10;
  return `${shown} GB`;
}

/** One run of a fact's value, in the role it is drawn in, or unstyled. */
export interface FactPart {
  readonly text: string;
  readonly role?: Role;
}

/** One row of the system box: its label, and its value as styled runs. */
export interface SystemFact {
  readonly label: string;
  readonly value: readonly FactPart[];
}

/**
 * The box's rows from collected facts, each value as runs in their roles, so
 * the command line paints them and the Dashboard's System window draws them
 * in its own spans.
 */
export function systemFacts(info: SystemInfo): readonly SystemFact[] {
  const value = (fact: string | null, missing = UNKNOWN): FactPart =>
    fact === null ? { text: missing, role: 'muted' } : { text: fact, role: 'good' };
  const { name, version, build } = info.os;
  const osParts = [name, version].filter((s): s is string => s !== null);
  if (build !== null) osParts.push(`(${build})`);

  return [
    // The value names the system, so the label does not repeat it.
    { label: 'OS', value: [value(osParts.length > 0 ? osParts.join(' ') : null)] },
    { label: 'Model', value: [value(info.model)] },
    {
      label: 'Chip',
      value: [value(info.chip), { text: ' ' }, { text: `(${info.arch})`, role: 'good' }],
    },
    {
      label: 'Memory',
      value: [value(info.memoryBytes === null ? null : gigabytes(info.memoryBytes, 2 ** 30))],
    },
    {
      label: 'Disk',
      value: [
        value(
          info.disk === null
            ? null
            : `${gigabytes(info.disk.freeBytes, 1e9)} free of ${gigabytes(info.disk.totalBytes, 1e9)}`,
        ),
      ],
    },
    { label: 'Shell', value: [value(info.shell)] },
    { label: 'macup', value: [value(info.macupVersion)] },
    {
      // The word every other surface uses for a backend.
      label: 'Plugins',
      value:
        info.backends.length === 0
          ? [{ text: 'None available', role: 'muted' }]
          : info.backends.flatMap((b, i): FactPart[] => [
              // Items join with a comma, never a middle dot (ADR 0064, Look).
              ...(i > 0 ? [{ text: ', ', role: 'muted' as const }] : []),
              { text: b.bin, role: 'text' },
              { text: ' ' },
              value(b.version, 'version unknown'),
            ]),
    },
  ];
}

function rows(info: SystemInfo, p: Painter): [string, string][] {
  return systemFacts(info).map(({ label, value }) => [
    label,
    value.map((part) => (part.role === undefined ? part.text : p[part.role](part.text))).join(''),
  ]);
}

/** Draw the system box from collected facts, as many lines as it needs, fitted to `width`. */
export function renderSystemBox(info: SystemInfo, opts: SystemBoxOptions = {}): string {
  const p = opts.painter ?? paint();
  const facts = rows(info, p).filter(([label]) => opts.plugins !== false || label !== 'Plugins');
  const labelCells = Math.max(...facts.map(([label]) => label.length));
  const valueColumn = labelCells + GAP;
  const natural = valueColumn + Math.max(...facts.map(([, v]) => visualWidth(v)));
  const room = opts.width === undefined ? natural : opts.width - 2 * EDGE;
  const inner = Math.max(valueColumn + MIN_VALUE_CELLS, Math.min(natural, room));

  const side = p.muted(GLYPHS.side);
  const line = (content: string): string =>
    `${side} ${content}${' '.repeat(inner - visualWidth(content))} ${side}`;

  const body = facts.flatMap(([label, v]) => {
    const [first = '', ...more] = wrapAnsiToWidth(v, inner - valueColumn, { hard: true });
    return [
      line(`${p.muted(label.padEnd(valueColumn))}${first}`),
      ...more.map((row) => line(`${' '.repeat(valueColumn)}${row}`)),
    ];
  });

  // The title sits in the top border: `╭─ SYSTEM ───╮`.
  const titleCells = `${GLYPHS.rule} ${SYSTEM_TITLE} `.length;
  const top = `${p.muted(`${GLYPHS.cornerTopLeft}${GLYPHS.rule}`)} ${p.bold(p.section(SYSTEM_TITLE))} ${p.muted(
    `${GLYPHS.rule.repeat(inner + EDGE - titleCells)}${GLYPHS.cornerTopRight}`,
  )}`;
  const bottom = p.muted(
    `${GLYPHS.cornerBottomLeft}${GLYPHS.rule.repeat(inner + EDGE)}${GLYPHS.cornerBottomRight}`,
  );
  return [top, ...body, bottom].join('\n');
}
