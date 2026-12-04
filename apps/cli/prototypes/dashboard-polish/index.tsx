// PROTOTYPE, throw away. Three Dashboard looks for polish loops #445 and #446,
// on fixture data, so the owner can pick before the loops run.
// Question it answers: what should the polished Dashboard look like?
//
// Run: pnpm proto:polish   (or: bun index.tsx --variant=B --theme=Graphite)
//
// [ and ] switch the layout. c switches the colours. D opens doctor, I opens
// system info, L replays the loading card. The mouse works: click tabs, rows,
// the section halves, the buttons and the tiles, and scroll with the wheel.
// q quits. Nothing runs a backend.

import { createCliRenderer } from '@opentui/core';
import { createRoot, useKeyboard, useRenderer, useTerminalDimensions } from '@opentui/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BACKENDS, PACKAGES } from './data';
import type { Actions, Float, Model, Section } from './parts';
import { Floats, Switcher, TABS } from './parts';
import { THEMES } from './theme';
import { VARIANTS } from './variants';

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];

export function App({ variant0, theme0, float0 }: { variant0?: number; theme0?: number; float0?: Float }) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [variant, setVariant] = useState(variant0 ?? Math.max(0, VARIANTS.findIndex((v) => v.key === arg('variant'))));
  const [themeIdx, setThemeIdx] = useState(theme0 ?? Math.max(0, THEMES.findIndex((t) => t.name === arg('theme'))));
  const [tab, setTabState] = useState(0);
  const [section, setSectionState] = useState<Section>('tracked');
  const [cursor, setCursorState] = useState(0);
  const [offset, setOffset] = useState(0);
  const [float, setFloat] = useState<Float>(float0 === undefined ? 'loading' : float0);
  const [loaded, setLoaded] = useState<Model['loaded']>({});
  const [tick, setTick] = useState(0);
  const [doctorRun, setDoctorRun] = useState(0);
  const [pkgs, setPkgs] = useState(PACKAGES);

  const rows = useMemo(() => {
    const id = TABS[tab].id;
    return pkgs.filter((p) => (id === 'all' || p.backend === id) && (section === 'all' || p.tracked));
  }, [pkgs, tab, section]);

  const visible = Math.max(3, height - VARIANTS[variant].chrome);

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 90);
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

  useEffect(() => {
    if (doctorRun > 0) {
      const id = setTimeout(() => setDoctorRun(0), 1400);
      return () => clearTimeout(id);
    }
  }, [doctorRun]);

  const setCursor = useCallback(
    (i: number) => {
      const c = Math.max(0, Math.min(rows.length - 1, i));
      setCursorState(c);
      setOffset((o) => (c < o ? c : c >= o + visible ? c - visible + 1 : o));
    },
    [rows.length, visible],
  );

  const a: Actions = {
    setTab: (i) => {
      setTabState(Math.max(0, Math.min(TABS.length - 1, i)));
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
      if (f === 'doctor') setDoctorRun(1);
      setFloat(f);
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
    if (float) {
      if (key.name === 'escape') setFloat(null);
      if (s === 'r' && float === 'doctor') setDoctorRun(1);
      return;
    }
    if (s === ']') setVariant((v) => (v + 1) % VARIANTS.length);
    else if (s === '[') setVariant((v) => (v + VARIANTS.length - 1) % VARIANTS.length);
    else if (s === 'c') setThemeIdx((i) => (i + 1) % THEMES.length);
    else if (s === 'D') a.open('doctor');
    else if (s === 'I') a.open('system');
    else if (s === 'L') load();
    else if (s === 'a') a.setSection(section === 'tracked' ? 'all' : 'tracked');
    else if (s === 't') a.track();
    else if (s && /^[1-9]$/.test(s)) a.setTab(Number(s) - 1);
    else if (key.name === 'tab') a.setTab((tab + (key.shift ? TABS.length - 1 : 1)) % TABS.length);
    else if (key.name === 'down' || s === 'j') setCursor(cursor + 1);
    else if (key.name === 'up' || s === 'k') setCursor(cursor - 1);
    else if (key.name === 'pagedown') setCursor(cursor + visible);
    else if (key.name === 'pageup') setCursor(cursor - visible);
  });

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
    doctorRun,
  };
  const V = VARIANTS[variant];
  return (
    <box flexDirection="column" width={width} height={height}>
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
