// PROTOTYPE, throw away. Dashboard looks for polish loops #445 and #446, on
// fixture data, so the owner can pick before the loops run.
// Question it answers: what should the polished Dashboard look like?
//
// Run: pnpm proto:polish   (or: bun index.tsx --variant=B --theme=Dracula)
//
// D is the owner's pick and opens first, in Monokai Pro.
// [ and ] switch the layout. c and C switch the colours. L replays the loading
// card. Every other key is in the bottom bar or in the help window (?).
// The mouse works on tabs, rows, the section halves, the buttons and tiles,
// and the wheel scrolls the card or window under the pointer. q quits.
// Nothing runs a backend.

import { createCliRenderer } from '@opentui/core';
import { createRoot, useKeyboard, useRenderer, useTerminalDimensions } from '@opentui/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BACKENDS, PACKAGES } from './data';
import type { Actions, Float, Model, Section } from './parts';
import { Floats, Switcher, TABS, bigWindow, windowLength } from './parts';
import { THEMES } from './theme';
import { VARIANTS } from './variants';

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];

const MAIN_HINTS: [string, string][] = [
  ['tab', 'Backend'],
  ['↑↓', 'Move'],
  ['a', 'View'],
  ['t', 'Track'],
  ['I', 'Info'],
  ['u', 'Update'],
  ['D', 'Doctor'],
  ['S', 'System'],
  ['?', 'Help'],
  ['q', 'Quit'],
];

const PAGER_HINTS: [string, string][] = [
  ['↑↓', 'Scroll'],
  ['PgUp PgDn', 'Page'],
  ['g G', 'Top, end'],
];

export function App({ variant0, theme0, float0, ticks0, info0 }: { variant0?: number; theme0?: number; float0?: Float; ticks0?: number; info0?: boolean }) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [variant, setVariant] = useState(variant0 ?? VARIANTS.findIndex((v) => v.key === (arg('variant') ?? 'D')));
  const [themeIdx, setThemeIdx] = useState(theme0 ?? THEMES.findIndex((t) => t.name === (arg('theme') ?? 'Monokai Pro')));
  const [tab, setTabState] = useState(0);
  const [section, setSectionState] = useState<Section>('tracked');
  const [cursor, setCursorState] = useState(0);
  const [offset, setOffset] = useState(0);
  const [float, setFloat] = useState<Float>(float0 === undefined ? 'loading' : float0);
  const [loaded, setLoaded] = useState<Model['loaded']>({});
  const [tick, setTick] = useState(0);
  const [doctorTicks, setDoctorTicks] = useState(ticks0 ?? 0);
  const [updateTicks, setUpdateTicks] = useState(ticks0 ?? 0);
  const [wOffset, setWOffset] = useState(0);
  const [follow, setFollow] = useState(float0 === 'update');
  const [pkgs, setPkgs] = useState(PACKAGES);
  const [info, setInfo] = useState(info0 ?? false);
  const [infoAt, setInfoAt] = useState(info0 ? -10 : 0);

  const rows = useMemo(() => {
    const id = TABS[tab].id;
    return pkgs.filter((p) => (id === 'all' || p.backend === id) && (section === 'all' || p.tracked));
  }, [pkgs, tab, section]);

  const visible = Math.max(3, height - VARIANTS[variant].chrome);
  const pageRows = bigWindow(width, height).rows;
  const wLen = windowLength({ float, doctorTicks, updateTicks, width, height });
  const wMax = Math.max(0, wLen - pageRows);

  // One clock drives the spinners and the canned runs.
  useEffect(() => {
    const id = setInterval(() => {
      setTick((n) => n + 1);
      setDoctorTicks((n) => n + 1);
      setUpdateTicks((n) => n + 1);
    }, 110);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(() => {
    setLoaded({});
    setFloat('loading');
    for (const b of BACKENDS) {
      setTimeout(() => setLoaded((l) => ({ ...l, [b.id]: b.fails ? 'failed' : b.loadMs })), b.loadMs);
    }
  }, []);

  useEffect(() => {
    if (float0 === undefined) load();
  }, [load, float0]);

  // The loading card closes by itself when every backend has answered.
  useEffect(() => {
    if (float === 'loading' && BACKENDS.every((b) => loaded[b.id] !== undefined)) {
      const id = setTimeout(() => setFloat((f) => (f === 'loading' ? null : f)), 600);
      return () => clearTimeout(id);
    }
  }, [float, loaded]);

  const tickRef = useRef(0);
  tickRef.current = tick;

  const setCursor = useCallback(
    (i: number) => {
      const c = Math.max(0, Math.min(rows.length - 1, i));
      setCursorState(c);
      setInfoAt(tickRef.current);
      setOffset((o) => (c < o ? c : c >= o + visible ? c - visible + 1 : o));
    },
    [rows.length, visible],
  );

  const wScroll = (d: number) => {
    const from = follow ? wMax : Math.min(wOffset, wMax);
    const to = Math.max(0, Math.min(wMax, from + d));
    setWOffset(to);
    setFollow(to >= wMax && float === 'update');
  };

  const a: Actions = {
    setTab: (i) => {
      setTabState(Math.max(0, Math.min(TABS.length - 1, i)));
      setInfoAt(tick);
      setCursorState(0);
      setOffset(0);
    },
    setSection: (s) => {
      setSectionState(s);
      setCursorState(0);
      setOffset(0);
    },
    setCursor,
    scroll: (d) => setOffset((o) => Math.max(0, Math.min(Math.max(0, rows.length - visible), o + d))),
    open: (f) => {
      if (f === 'doctor') setDoctorTicks(0);
      if (f === 'update') setUpdateTicks(0);
      setWOffset(0);
      setFollow(f === 'update');
      setFloat(f);
    },
    wScroll,
    toggleInfo: () => {
      setInfo((x) => !x);
      setInfoAt(tick);
    },
    track: () => {
      const p = rows[cursor];
      if (p && !p.tracked) setPkgs((all) => all.map((x) => (x === p ? { ...x, tracked: true } : x)));
    },
  };

  useKeyboard((key) => {
    const s = key.sequence;
    if (s === 'q' || (key.ctrl && key.name === 'c')) {
      renderer.destroy();
      process.exit(0);
    }
    if (s === 'c') return setThemeIdx((i) => (i + 1) % THEMES.length);
    if (s === 'C') return setThemeIdx((i) => (i + THEMES.length - 1) % THEMES.length);
    if (float) {
      if (key.name === 'escape') setFloat(null);
      else if (s === 'r' && float === 'doctor') a.open('doctor');
      else if (key.name === 'down' || s === 'j') wScroll(1);
      else if (key.name === 'up' || s === 'k') wScroll(-1);
      else if (key.name === 'pagedown' || s === ' ') wScroll(pageRows - 1);
      else if (key.name === 'pageup') wScroll(-(pageRows - 1));
      else if (s === 'g') {
        setWOffset(0);
        setFollow(false);
      } else if (s === 'G') {
        setWOffset(wMax);
        setFollow(float === 'update');
      }
      return;
    }
    if (s === ']') setVariant((v) => (v + 1) % VARIANTS.length);
    else if (s === '[') setVariant((v) => (v + VARIANTS.length - 1) % VARIANTS.length);
    else if (s === 'D') a.open('doctor');
    else if (s === 'S') a.open('system');
    else if (s === '?') a.open('help');
    else if (s === 'u' || s === 'U') a.open('update');
    else if (s === 'L') load();
    else if (s === 'a') a.setSection(section === 'tracked' ? 'all' : 'tracked');
    else if (s === 't') a.track();
    else if (s === 'I') a.toggleInfo();
    else if (s && /^[1-9]$/.test(s)) a.setTab(Number(s) - 1);
    else if (key.name === 'tab') a.setTab((tab + (key.shift ? TABS.length - 1 : 1)) % TABS.length);
    else if (key.name === 'down' || s === 'j') setCursor(cursor + 1);
    else if (key.name === 'up' || s === 'k') setCursor(cursor - 1);
    else if (key.name === 'pagedown') setCursor(cursor + visible);
    else if (key.name === 'pageup') setCursor(cursor - visible);
  });

  const hints: [string, string][] =
    float === 'update' || float === 'help'
      ? [...PAGER_HINTS, ['esc', 'Close']]
      : float === 'doctor'
        ? [...PAGER_HINTS, ['r', 'Run again'], ['esc', 'Close']]
        : float
          ? [['esc', 'Close']]
          : MAIN_HINTS;

  const m: Model = {
    t: THEMES[themeIdx],
    width,
    height,
    tab,
    section,
    cursor,
    offset,
    rows,
    float,
    loaded,
    tick,
    doctorTicks,
    updateTicks,
    wOffset,
    follow,
    hints,
    info,
    infoTicks: tick - infoAt,
  };
  const V = VARIANTS[variant];
  return (
    <box flexDirection="column" width={width} height={height} backgroundColor={m.t.bg}>
      <V.C m={m} a={a} all={pkgs} />
      <Switcher variant={V.key} name={V.name} theme={m.t.name} note={m.t.note} />
      <Floats m={m} a={a} />
    </box>
  );
}

if (import.meta.main) {
  const renderer = await createCliRenderer({ exitOnCtrlC: false, useMouse: true });
  createRoot(renderer).render(<App />);
}
