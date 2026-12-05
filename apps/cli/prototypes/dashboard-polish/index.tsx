// PROTOTYPE, throw away. Dashboard looks for polish loops #445 and #446, on
// fixture data, so the owner can pick before the loops run.
// Question it answers: what should the polished Dashboard look like?
//
// Run: pnpm proto:polish   (or: bun index.tsx --variant=B --theme=Dracula)
//
// D is the owner's pick and opens first, in Monokai Modern.
// [ and ] switch the layout (--bar shows the prototype's switcher bar). c and C switch the colours. L replays the loading
// card. Every other key is in the bottom bar or in the help window (?).
// Hold Alt to see each button's key.
// The mouse works on tabs, rows, the section halves, the buttons and tiles,
// and the wheel scrolls the card or window under the pointer. q quits.
// Nothing runs a backend.

import { createCliRenderer } from '@opentui/core';
import { createRoot, useKeyboard, useRenderer, useTerminalDimensions } from '@opentui/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BACKENDS, PACKAGES } from './data';
import type { Pkg } from './data';
import type { Actions, ConfirmKind, Float, Model, Section } from './parts';
import {
  Floats,
  Switcher,
  TABS,
  ThemeFlash,
  actionsFor,
  bigWindow,
  pkgKey,
  windowLength,
} from './parts';
import { ABOUT } from './brand';
import { lineText, updateLines } from './script';
import { THEMES } from './theme';
import { VARIANTS } from './variants';

// The prototype's switcher bar is off. Run with --bar to show it.
const BAR: 0 | 1 = process.argv.includes('--bar') ? 1 : 0;

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];

// The main view's hints. The bar drops them from the right when it is short,
// so the most used come first.
function mainHints(o: { section: Section; marks: number; sidebar: boolean }): [string, string][] {
  return [
    ...(o.marks ? ([['esc', 'Clear marks']] as [string, string][]) : []),
    ['↑↓', 'Move'],
    ['space', 'Mark'],
    ['enter', 'Actions'],
    ['c', 'Theme'],
    ['tab', 'Plugin'],
    ['a', 'View'],
    ['t', o.section === 'tracked' ? 'Untrack' : 'Track'],
    ...(o.sidebar ? ([['I', 'Info']] as [string, string][]) : []),
    ['u', 'Update'],
    ['U', 'Update all'],
    ['D', 'Doctor'],
    ['S', 'System'],
    ['?', 'Help'],
    ['q', 'Quit'],
  ];
}

const PAGER_HINTS: [string, string][] = [
  ['↑↓', 'Scroll'],
  ['PgUp PgDn', 'Page'],
  ['g G', 'Top, end'],
];

export function App({
  variant0,
  theme0,
  float0,
  ticks0,
  info0,
  alt0,
  marks0,
  flash0,
  confirm0,
}: {
  variant0?: number;
  theme0?: number;
  float0?: Float;
  ticks0?: number;
  info0?: boolean;
  alt0?: boolean;
  marks0?: string[];
  flash0?: boolean;
  confirm0?: ConfirmKind;
}) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [variant, setVariant] = useState(
    variant0 ?? VARIANTS.findIndex((v) => v.key === (arg('variant') ?? 'D')),
  );
  const [themeIdx, setThemeIdx] = useState(
    theme0 ?? THEMES.findIndex((t) => t.name === (arg('theme') ?? 'Monokai Modern')),
  );
  // c and C change the theme, save it, and flash its name for a moment.
  const [flash, setFlash] = useState(Boolean(flash0));
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cycleTheme = (step: number) => {
    setThemeIdx((i) => (i + step + THEMES.length) % THEMES.length);
    setFlash(true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(false), 1500);
  };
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
  const [alt, setAlt] = useState(alt0 ?? false);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set(marks0 ?? []));
  const [menuAt, setMenuAt] = useState(0);
  // Copy reads Copied for two seconds.
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirmAt, setConfirmAt] = useState(confirm0 === 'uninstall' ? 1 : 0);
  const [confirmKind, setConfirmKind] = useState<ConfirmKind>(confirm0 ?? 'updateAll');
  const [confirmList, setConfirmList] = useState<Pkg[]>([]);
  const [infoAt, setInfoAt] = useState(info0 ? -10 : 0);

  const rows = useMemo(() => {
    const id = TABS[tab].id;
    return pkgs.filter(
      (p) => (id === 'all' || p.backend === id) && (section === 'all' || p.tracked),
    );
  }, [pkgs, tab, section]);

  const visible = Math.max(3, height - VARIANTS[variant].chrome + 1 - BAR);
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
      setTimeout(
        () => setLoaded((l) => ({ ...l, [b.id]: b.fails ? 'failed' : b.loadMs })),
        b.loadMs,
      );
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
      setCursorState((old) => {
        if (old !== c) setInfoAt(tickRef.current);
        return c;
      });
      setOffset((o) => (c < o ? c : c >= o + visible ? c - visible + 1 : o));
    },
    [rows.length, visible],
  );

  // An action applies to the marked rows, or to the row at the cursor when none is marked.
  const target = marked.size
    ? pkgs.filter((p) => marked.has(pkgKey(p)))
    : rows[cursor]
      ? [rows[cursor]]
      : [];
  const updatable = target.filter((p) => p.state === 'outdated').length;
  const allOutdated = pkgs.filter(
    (p) =>
      (TABS[tab].id === 'all' || p.backend === TABS[tab].id) && p.tracked && p.state === 'outdated',
  );
  const actions = actionsFor(target, VARIANTS[variant].key === 'D');
  // A confirm dialog: Update all starts on its yes button, Uninstall on Cancel.
  const ask = (kind: ConfirmKind, list: Pkg[]) => {
    setConfirmKind(kind);
    setConfirmList(list);
    setConfirmAt(kind === 'uninstall' ? 1 : 0);
    setFloat('confirm');
  };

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
      setInfoAt(tick);
      setCursorState(0);
      setOffset(0);
    },
    setCursor,
    scroll: (d) =>
      setOffset((o) => Math.max(0, Math.min(Math.max(0, rows.length - visible), o + d))),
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
      if (p) setPkgs((all) => all.map((x) => (x === p ? { ...x, tracked: !x.tracked } : x)));
    },
    mark: () => {
      const p = rows[cursor];
      if (!p) return;
      setMarked((m0) => {
        const next = new Set(m0);
        if (next.has(pkgKey(p))) next.delete(pkgKey(p));
        else next.add(pkgKey(p));
        return next;
      });
      setCursor(cursor + 1);
    },
    update: () => {
      if (!updatable) return;
      a.open('update');
      setMarked(new Set());
    },
    askUpdateAll: () => {
      if (allOutdated.length) ask('updateAll', allOutdated);
    },
    answer: (yes) => {
      if (yes && confirmKind === 'updateAll') return a.open('update');
      if (yes) {
        const keys = confirmList.map(pkgKey);
        setPkgs((all) =>
          all.map((x) =>
            keys.includes(pkgKey(x)) ? { ...x, state: 'missing', installed: '' } : x,
          ),
        );
        setMarked(new Set());
      }
      setFloat(null);
    },
    copy: () => {
      const u = updateLines(updateTicks);
      if (!u.done) return;
      // OSC 52 asks the terminal to set the clipboard, so it works over SSH too.
      renderer.copyToClipboardOSC52(u.lines.map(lineText).join('\n'));
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    },
    star: () => {
      // The real Dashboard runs `open <url>` through ExecRunner.
      Bun.spawn(['open', ABOUT.homepage]);
    },
    runAction: (id) => {
      const keys = target.map(pkgKey);
      // Uninstall asks first and keeps the marks until the answer.
      if (id === 'uninstall')
        return ask(
          'uninstall',
          target.filter((p) => p.state !== 'missing'),
        );
      if (id === 'update' || id === 'install' || id === 'reinstall') a.open('update');
      else {
        if (id === 'track' || id === 'untrack')
          setPkgs((all) =>
            all.map((x) => (keys.includes(pkgKey(x)) ? { ...x, tracked: id === 'track' } : x)),
          );
        if (id === 'info') {
          setInfo(true);
          setInfoAt(tick);
        }
        setFloat(null);
      }
      setMarked(new Set());
    },
  };

  useKeyboard(
    (key) => {
      // Alt alone: the kitty keyboard protocol reports its press and release, so
      // the buttons show their keys while it is held. Alt with a key acts as that key.
      if (key.name === 'leftalt' || key.name === 'rightalt')
        return setAlt(key.eventType !== 'release');
      if (key.eventType === 'release') return;
      // A lost Alt release (focus moved away) must not leave the caps on: every
      // kitty key event carries the real modifier state.
      if (alt && !key.option && !key.meta) setAlt(false);
      // Ctrl and Super chords are the terminal's or the shell's, not ours.
      if (key.super || (key.ctrl && key.name !== 'c')) return;
      const s = key.sequence;
      if (s === 'q' || (key.ctrl && key.name === 'c')) {
        renderer.destroy();
        process.exit(0);
      }
      if (s === 'c' || s === 'C') return cycleTheme(s === 'c' ? 1 : -1);
      if (float === 'confirm') {
        if (key.name === 'escape' || s === 'n') a.answer(false);
        else if (s === 'y') a.answer(true);
        else if (key.name === 'return') a.answer(confirmAt === 0);
        else if (['left', 'right', 'tab'].includes(key.name) || s === 'h' || s === 'l')
          setConfirmAt((i) => 1 - i);
        return;
      }
      if (float === 'actions') {
        const pick = actions.findIndex((x) => x.key === s);
        if (key.name === 'escape') setFloat(null);
        else if (key.name === 'down' || s === 'j')
          setMenuAt((i) => Math.min(actions.length - 1, i + 1));
        else if (key.name === 'up' || s === 'k') setMenuAt((i) => Math.max(0, i - 1));
        else if (key.name === 'return' && actions[menuAt]) a.runAction(actions[menuAt].id);
        else if (pick >= 0) a.runAction(actions[pick].id);
        return;
      }
      if (float) {
        if (key.name === 'escape') setFloat(null);
        else if (s === 'r' && float === 'doctor') a.open('doctor');
        else if (s === 'y' && float === 'update') a.copy();
        else if (s === 's' && float === 'about') a.star();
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
      else if (s === 'A') a.open('about');
      else if (s === '?') a.open('help');
      else if (s === 'u') a.update();
      else if (s === 'U') a.askUpdateAll();
      else if (key.name === 'space') a.mark();
      else if (key.name === 'return' && target.length) {
        setMenuAt(0);
        setFloat('actions');
      } else if (key.name === 'escape') setMarked(new Set());
      else if (s === 'L') load();
      else if (s === 'a') a.setSection(section === 'tracked' ? 'all' : 'tracked');
      else if (s === 't') a.track();
      else if (s === 'I') a.toggleInfo();
      else if (s && /^[1-9]$/.test(s)) a.setTab(Number(s) - 1);
      else if (key.name === 'tab')
        a.setTab((tab + (key.shift ? TABS.length - 1 : 1)) % TABS.length);
      else if (key.name === 'down' || s === 'j') setCursor(cursor + 1);
      else if (key.name === 'up' || s === 'k') setCursor(cursor - 1);
      else if (key.name === 'pagedown') setCursor(cursor + visible);
      else if (key.name === 'pageup') setCursor(cursor - visible);
    },
    { release: true },
  );

  // esc Close comes first, so a short bar never hides the way out.
  const hints: [string, string][] =
    float === 'update' && updateLines(updateTicks).done
      ? [['esc', 'Close'], ['y', 'Copy'], ...PAGER_HINTS]
      : float === 'update' || float === 'help'
        ? [['esc', 'Close'], ...PAGER_HINTS]
        : float === 'doctor'
          ? [['esc', 'Close'], ['r', 'Run again'], ...PAGER_HINTS]
          : float === 'about'
            ? [
                ['esc', 'Close'],
                ['s', 'Star on GitHub'],
              ]
            : float === 'confirm'
              ? [
                  ['esc', 'Cancel'],
                  [
                    'enter',
                    confirmAt === 0
                      ? confirmKind === 'uninstall'
                        ? 'Uninstall'
                        : 'Update'
                      : 'Cancel',
                  ],
                  ['←→', 'Choose'],
                ]
              : float === 'actions'
                ? [
                    ['esc', 'Close'],
                    ['↑↓', 'Move'],
                    ['enter', 'Run'],
                  ]
                : float
                  ? [['esc', 'Close']]
                  : mainHints({
                      section,
                      marks: marked.size,
                      sidebar: VARIANTS[variant].key === 'D',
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
    doctorTicks,
    updateTicks,
    wOffset,
    follow,
    hints,
    info,
    alt,
    infoTicks: tick - infoAt,
    marked,
    actions,
    menuAt,
    target: target.length,
    copied,
    updatable,
    allOutdated,
    confirmAt,
    confirmKind,
    // Update all always lists what is outdated now; Uninstall keeps the rows it was given.
    confirmList:
      confirmKind === 'updateAll'
        ? allOutdated
        : confirmList.length
          ? confirmList
          : target.filter((p) => p.state !== 'missing'),
    bar: BAR,
    flash,
  };
  const V = VARIANTS[variant];
  return (
    <box flexDirection="column" width={width} height={height} backgroundColor={m.t.bg}>
      <V.C m={m} a={a} all={pkgs} />
      {BAR ? <Switcher variant={V.key} name={V.name} theme={m.t.name} note={m.t.note} /> : null}
      <Floats m={m} a={a} />
      {flash ? <ThemeFlash m={m} /> : null}
    </box>
  );
}

if (import.meta.main) {
  // Kitty keyboard mode reports Alt on its own, with press and release. A terminal
  // without the protocol (Apple Terminal) ignores the request, and Alt shows nothing.
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    useMouse: true,
    useKittyKeyboard: { events: true, allKeysAsEscapes: true },
  });
  createRoot(renderer).render(<App />);
}
