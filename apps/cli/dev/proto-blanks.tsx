// PROTOTYPE H: the package card's empty states as title pills, with one
// reason line under the pill for an error or problem state only. Drawn with
// the Dashboard's own CentrePill and theme. Run with:
// bun dev/proto-blanks.tsx [theme]. Press q to quit.
import { type ColorInput, RGBA } from '@opentui/core';
import { createCliRenderer } from '@opentui/core';
import { createRoot, useKeyboard } from '@opentui/react';
import type { ReactNode } from 'react';
import { borderColor } from '../src/dashboard/card';
import { sgrColor } from '../src/dashboard/colors';
import type { Palette } from '../src/dashboard/pill';
import { CentrePill } from '../src/dashboard/proto-folder';
import { DEFAULT_THEME, GLYPHS, type Role, type ThemeName, themeColors } from '../src/ui/theme';

function palette(colors: Readonly<Record<Role, string>>): Palette {
  const out: Partial<Record<Role, ColorInput | undefined>> = {};
  for (const [role, params] of Object.entries(colors) as [Role, string][]) {
    const spec = sgrColor(params);
    out[role] =
      spec === undefined
        ? undefined
        : 'rgb' in spec
          ? RGBA.fromInts(...spec.rgb)
          : RGBA.fromIndex(spec.index);
  }
  if (out.screen !== undefined && out.ink !== undefined) out.text = out.ink;
  return out as Palette;
}
const theme = palette(
  themeColors((process.argv[2] as ThemeName | undefined) ?? DEFAULT_THEME, true),
);

interface State {
  tab: string;
  title: string;
  /** Set on an error or problem state only. */
  reason?: string;
  role?: 'warning' | 'bad';
}

const STATES: readonly State[] = [
  { tab: 'BREW', title: 'No match' },
  { tab: 'NPM', title: 'Nothing tracked' },
  { tab: 'PIP', title: `Checking${GLYPHS.ellipsis}` },
  {
    tab: 'GO',
    title: 'Not available',
    role: 'warning',
    reason: 'go is not on PATH. Install it with brew install go.',
  },
  {
    tab: 'CARGO',
    title: 'Timed out',
    role: 'warning',
    reason: 'cargo install --list took longer than 30 seconds.',
  },
  {
    tab: 'APP STORE',
    title: 'Check failed',
    role: 'bad',
    reason: 'mas exited 1: not signed in to the App Store.',
  },
];

const W = 58;
const H = 9;

/** A small card centred in the view: the state as its title, in the state's colour, and the reason inside. */
function ErrorBlank({ s, width, rows }: { s: State; width: number; rows: number }): ReactNode {
  const color = s.role ? theme[s.role] : theme.muted;
  return (
    <box width={width} height={rows} justifyContent="center" alignItems="center">
      <box
        border
        borderStyle="rounded"
        borderColor={color}
        title={` ${s.title.toUpperCase()} `}
        titleAlignment="center"
        paddingLeft={2}
        paddingRight={2}
        maxWidth={width - 4}
      >
        <text wrapMode="word" fg={theme.text}>
          {s.reason}
        </text>
      </box>
    </box>
  );
}

function Card({ s }: { s: State }): ReactNode {
  const inner = W - 2;
  const rows = H - 2;
  return (
    <box
      width={W}
      height={H}
      border
      borderStyle="rounded"
      borderColor={borderColor(false, theme)}
      title={` ${s.tab} `}
      marginRight={2}
      marginBottom={1}
    >
      {s.reason === undefined ? (
        <CentrePill text={s.title.toUpperCase()} width={inner} rows={rows} colors={theme} />
      ) : (
        <ErrorBlank s={s} width={inner} rows={rows} />
      )}
    </box>
  );
}

function Board(): ReactNode {
  useKeyboard((key) => {
    if (key.name === 'q' || key.name === 'escape') process.exit(0);
  });
  return (
    <box flexDirection="column" padding={1} backgroundColor={theme.screen}>
      <text wrapMode="none" marginBottom={1}>
        <span fg={theme.accent}>Plain states</span>
        <span fg={theme.muted}>  the title pill alone</span>
      </text>
      <box flexDirection="row">
        {STATES.slice(0, 3).map((s) => (
          <Card key={s.tab} s={s} />
        ))}
      </box>
      <text wrapMode="none" marginBottom={1}>
        <span fg={theme.accent}>Error and problem states</span>
        <span fg={theme.muted}>  a card in the state's colour, the reason inside</span>
      </text>
      <box flexDirection="row">
        {STATES.slice(3).map((s) => (
          <Card key={s.tab} s={s} />
        ))}
      </box>
    </box>
  );
}

const renderer = await createCliRenderer({ exitOnCtrlC: true, useMouse: false });
createRoot(renderer).render(<Board />);
