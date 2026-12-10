// PROTOTYPE H: layout H's Actions buttons in the four MACUP_ACTION_COLORS
// schemes, side by side, drawn with the Dashboard's own HeaderButton and
// theme. Run with: bun dev/proto-buttons.tsx [theme]. Press q to quit.
import { createCliRenderer } from '@opentui/core';
import { type ColorInput, RGBA } from '@opentui/core';
import { createRoot, useKeyboard } from '@opentui/react';
import type { ReactNode } from 'react';
import { sgrColor } from '../src/dashboard/colors';
import type { Palette } from '../src/dashboard/pill';
import { HeaderButton } from '../src/dashboard/tab-bar';
import { DEFAULT_THEME, GLYPHS, type Role, type ThemeName, themeColors } from '../src/ui/theme';

type Kind = 'add' | 'bulk' | 'remove' | 'neutral';
type Scheme = 'mixed' | 'quiet' | 'primary' | 'risk';
interface Button {
  label: string;
  kind: Kind;
  fill: 'selected' | 'good' | 'warning' | undefined;
  primary?: true;
  live?: false;
}

const SCHEMES: readonly [Scheme, string][] = [
  ['mixed', 'the colours from before the redesign'],
  ['quiet', 'coloured words on the faint fill'],
  ['primary', 'one filled button, the main action'],
  ['risk', 'a fill by what the button does'],
];

const ROWS: readonly [string, readonly Button[]][] = [
  [
    'Tracked view',
    [
      { label: 'Rescan', kind: 'neutral', fill: undefined },
      { label: 'Update all 5', kind: 'bulk', fill: 'warning' },
      { label: 'Untrack', kind: 'remove', fill: undefined },
      { label: 'Update', kind: 'add', fill: 'good', primary: true },
    ],
  ],
  [
    'All installed',
    [
      { label: 'Rescan', kind: 'neutral', fill: undefined },
      { label: 'Update all 5', kind: 'bulk', fill: 'warning' },
      { label: 'Track', kind: 'neutral', fill: undefined },
      { label: 'Update', kind: 'add', fill: 'good', primary: true, live: false },
    ],
  ],
  [
    'Bundles',
    [
      { label: 'Rescan', kind: 'neutral', fill: undefined },
      { label: `${GLYPHS.down} Install bundle`, kind: 'add', fill: 'good', primary: true },
      { label: '↩ Back out', kind: 'remove', fill: 'selected' },
    ],
  ],
];

const WIDTH = 18;
// As app.tsx's palette(): the theme holds SGR parameters, and the screen
// takes colours.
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

function colorsFor(
  scheme: Scheme,
  b: Button,
): { fill?: 'selected' | ColorInput | undefined; ink?: ColorInput | undefined } {
  const role: Record<Kind, ColorInput | undefined> = {
    add: theme.good,
    bulk: theme.warning,
    remove: theme.bad,
    neutral: undefined,
  };
  const own = b.fill === 'selected' ? 'selected' : b.fill ? theme[b.fill] : undefined;
  if (scheme === 'quiet') return { ink: role[b.kind] };
  if (scheme === 'primary') return { fill: b.primary ? 'selected' : undefined };
  if (scheme === 'risk') return { fill: role[b.kind] };
  return { fill: own };
}

function Board(): ReactNode {
  useKeyboard((key) => {
    if (key.name === 'q' || key.name === 'escape') process.exit(0);
  });
  return (
    <box flexDirection="column" padding={1} backgroundColor={theme.screen}>
      {SCHEMES.map(([scheme, note]) => (
        <box key={scheme} flexDirection="column" marginBottom={1}>
          <text wrapMode="none">
            <span fg={theme.accent}>{scheme}</span>
            <span fg={theme.muted}>{`  ${note}`}</span>
          </text>
          {ROWS.map(([name, buttons]) => (
            <box key={name} flexDirection="row" height={1}>
              <text wrapMode="none" width={16} fg={theme.muted}>
                {name}
              </text>
              {buttons.map((b) => (
                <box key={b.label} marginLeft={1} flexShrink={0}>
                  <HeaderButton
                    width={WIDTH}
                    label={b.label}
                    live={b.live !== false}
                    colors={theme}
                    onPress={() => {}}
                    {...colorsFor(scheme, b)}
                  />
                </box>
              ))}
            </box>
          ))}
        </box>
      ))}
      <text fg={theme.muted}>The faint Update under All installed has nothing to do. q quits.</text>
    </box>
  );
}

const renderer = await createCliRenderer({ exitOnCtrlC: true, useMouse: false });
createRoot(renderer).render(<Board />);
