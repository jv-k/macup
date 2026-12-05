// PROTOTYPE, throw away. The pieces the three layouts share: cards, the
// section control, the package table with its scroll track, key hints, the
// floating windows and the prototype's own switcher bar. Each layout decides
// where the pieces go.

import type { ReactNode } from 'react';
import type { Pkg } from './data';
import { BACKENDS, DOCTOR, SYSTEM } from './data';
import type { Theme } from './theme';

export type Section = 'tracked' | 'all';
export type Float = null | 'doctor' | 'system' | 'loading';

export interface Model {
  t: Theme;
  width: number;
  height: number;
  tab: number; // 0 is ALL, then one per backend
  section: Section;
  cursor: number;
  offset: number;
  rows: Pkg[];
  float: Float;
  loaded: Record<string, number | 'failed' | undefined>;
  tick: number;
  doctorRun: number;
}

export interface Actions {
  setTab(i: number): void;
  setSection(s: Section): void;
  setCursor(i: number): void;
  scroll(delta: number): void;
  open(f: Float): void;
  track(): void;
}

export const TABS = [{ id: 'all', label: 'All' }, ...BACKENDS.map((b) => ({ id: b.id, label: b.label }))];

const FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
export const spin = (m: Model) => FRAMES[m.tick % FRAMES.length];

export const fit = (s: string, n: number): string => {
  if (n <= 0) return '';
  if (s.length > n) return `${s.slice(0, Math.max(0, n - 1))}…`;
  return s + ' '.repeat(n - s.length);
};

// The window of tabs that fits, kept around the active tab. Returns [start, end).
export function tabWindow(widths: number[], active: number, avail: number): [number, number] {
  const total = widths.reduce((a, b) => a + b, 0);
  if (total <= avail) return [0, widths.length];
  const room = avail - 8; // the two overflow arrows and their counts
  let start = active;
  let end = active + 1;
  let used = widths[active];
  while (true) {
    const grewRight = end < widths.length && used + widths[end] <= room;
    if (grewRight) used += widths[end++];
    const grewLeft = start > 0 && used + widths[start - 1] <= room;
    if (grewLeft) used += widths[--start];
    if (!grewRight && !grewLeft) break;
  }
  return [start, end];
}

export const countFor = (all: Pkg[], tab: number, section: Section) => {
  const id = TABS[tab]?.id;
  return all.filter((p) => (id === 'all' || p.backend === id) && (section === 'all' || p.tracked)).length;
};

export const outdatedFor = (all: Pkg[], tab: number) => {
  const id = TABS[tab]?.id;
  return all.filter((p) => (id === 'all' || p.backend === id) && p.tracked && p.state === 'outdated').length;
};

export const failedFor = (all: Pkg[], tab: number) => {
  const id = TABS[tab]?.id;
  return all.filter((p) => (id === 'all' || p.backend === id) && p.state === 'failed').length;
};

// A card: rounded border, a title in the top edge, the accent border when it has focus.
export function Card(props: {
  m: Model;
  title?: string;
  focus?: boolean;
  children?: ReactNode;
  flexGrow?: number;
  width?: number | `${number}%`;
  height?: number;
  onMouseDown?: () => void;
}) {
  const { m } = props;
  return (
    <box
      border
      borderStyle="rounded"
      borderColor={props.focus ? m.t.accent : m.t.border}
      title={props.title ? ` ${props.title} ` : undefined}
      titleAlignment="left"
      paddingLeft={1}
      paddingRight={1}
      flexGrow={props.flexGrow}
      width={props.width}
      height={props.height}
      flexDirection="column"
      onMouseDown={props.onMouseDown}
    >
      {props.children}
    </box>
  );
}

// A key cap: the key in bold on a faint fill, then the action in muted text.
export function Hints({ m, items }: { m: Model; items: [string, string][] }) {
  const t = m.t;
  return (
    <text>
      {items.flatMap(([k, a], i) => [
        <span key={`g${i}`}>{i ? '  ' : ''}</span>,
        <strong key={`k${i}`} fg={t.text} bg={t.faint}>{` ${k} `}</strong>,
        <span key={`a${i}`} fg={t.muted}>{` ${a}`}</span>,
      ])}
    </text>
  );
}

// The segmented control for the two sections. A click on either half switches.
export function Segmented({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const t = m.t;
  const half = (s: Section, label: string) => {
    const on = m.section === s;
    const n = countFor(all, m.tab, s);
    return (
      <box onMouseDown={() => a.setSection(s)} height={1}>
        <text>
          <strong fg={on ? (t.onFill ?? t.onAccent) : t.muted} bg={on ? (t.fill ?? t.accent) : t.faint}>{` ${label} `}</strong>
          <span fg={on ? (t.onFill ?? t.onAccent) : t.muted} bg={on ? (t.fill ?? t.accent) : t.faint}>{`${n} `}</span>
        </text>
      </box>
    );
  };
  return (
    <box flexDirection="row" height={1} gap={0}>
      {half('tracked', 'Tracked')}
      {half('all', 'All installed')}
      <text fg={t.muted}>{'   a switches'}</text>
    </box>
  );
}

const glyph = (t: Theme, p: Pkg) =>
  p.state === 'outdated'
    ? { g: '↑', label: 'Outdated', fg: t.warn }
    : p.state === 'failed'
      ? { g: '✖', label: 'Failed', fg: t.bad }
      : p.state === 'missing'
        ? { g: '○', label: 'Not installed', fg: t.muted }
        : { g: '✔', label: 'Current', fg: t.good };

// The package table. It windows its rows itself so the scroll track can show
// the visible part. The wheel scrolls it, and a click moves the cursor.
export function Table({ m, a, height, width, showBackend }: { m: Model; a: Actions; height: number; width: number; showBackend: boolean }) {
  const t = m.t;
  const visible = Math.max(1, height - 1);
  const total = m.rows.length;
  const rows = m.rows.slice(m.offset, m.offset + visible);
  const inner = Math.max(30, width);
  const w = { mark: 2, backend: showBackend ? 11 : 0, inst: 12, latest: 12, pin: 7, state: 13 };
  const nameW = Math.max(12, inner - (w.mark + w.backend + w.inst + w.latest + w.pin + w.state) - 11);
  const scrolls = total > visible;
  const thumbLen = scrolls ? Math.max(1, Math.round((visible / total) * visible)) : 0;
  const thumbAt = scrolls ? Math.round((m.offset / Math.max(1, total - visible)) * (visible - thumbLen)) : 0;
  const header = `${fit('', w.mark)}${fit('Name', nameW)}${showBackend ? fit('Backend', w.backend) : ''}${fit('Installed', w.inst)}${fit('Latest', w.latest)}${fit('Pin', w.pin)}${fit('State', w.state)}`;
  return (
    <box flexDirection="row" flexGrow={1} onMouseScroll={(e) => a.scroll(e.scroll?.direction === 'up' ? -3 : 3)}>
      <box flexDirection="column" flexGrow={1}>
        <text fg={t.muted}>{header}</text>
        {rows.map((p, i) => {
          const idx = m.offset + i;
          const at = idx === m.cursor;
          const s = glyph(t, p);
          const bg = at ? t.cursor : undefined;
          const showTrack = at && m.section === 'all' && !p.tracked;
          return (
            <box key={`${p.backend}/${p.name}`} height={1} backgroundColor={bg} onMouseDown={() => a.setCursor(idx)} flexDirection="row">
              <text bg={bg}>
                <span fg={at ? t.accent : t.faint}>{at ? '▌ ' : '  '}</span>
                <span fg={p.tracked ? t.accent : t.faint}>{m.section === 'all' ? (p.tracked ? '● ' : '○ ') : ''}</span>
                <span fg={at ? t.text : p.tracked || m.section === 'tracked' ? t.text : t.muted}>
                  {`${fit(p.name, nameW - (m.section === 'all' ? 3 : 1))} `}
                </span>
                {showBackend ? <span fg={t.muted}>{fit(p.backend, w.backend)}</span> : null}
                <span fg={t.muted}>{fit(p.installed || '-', w.inst)}</span>
                <span fg={p.state === 'outdated' ? t.text : t.muted}>{fit(p.state === 'outdated' ? p.latest : '', w.latest)}</span>
                <span fg={t.info}>{fit(p.pin, w.pin)}</span>
                <span fg={s.fg}>{fit(`${s.g} ${s.label}`, w.state)}</span>
                {showTrack ? (
                  <span>
                    <strong fg={t.onAccent} bg={t.accent}>{' t '}</strong>
                    <span fg={t.accent}>{' Track'}</span>
                  </span>
                ) : null}
              </text>
            </box>
          );
        })}
      </box>
      <box flexDirection="column" width={1} marginTop={1}>
        {scrolls
          ? Array.from({ length: visible }, (_, i) => (
              <text key={i} fg={i >= thumbAt && i < thumbAt + thumbLen ? t.accent : t.faint}>
                {i >= thumbAt && i < thumbAt + thumbLen ? '┃' : '│'}
              </text>
            ))
          : null}
      </box>
    </box>
  );
}

export function Detail({ m }: { m: Model }) {
  const t = m.t;
  const p = m.rows[m.cursor];
  if (!p) return <text fg={t.muted}>Nothing is selected.</text>;
  const s = glyph(t, p);
  return (
    <box flexDirection="column">
      <text>
        <strong fg={t.text}>{p.name}</strong>
        <span fg={t.muted}>{'  '}</span>
        <span fg={t.muted}>{p.installed || 'Not installed'}</span>
        {p.state === 'outdated' ? <span fg={t.warn}>{`  →  ${p.latest}`}</span> : null}
        <span fg={s.fg}>{`    ${s.g} ${s.label}`}</span>
      </text>
      <text fg={t.muted}>
        {p.tracked
          ? `Tracked in the applist under ${p.backend} ${p.kind}s${p.pin ? `, pinned to ${p.pin}` : ''}.`
          : `Not tracked. Press t to track it in the applist under ${p.backend} ${p.kind}s.`}
      </text>
    </box>
  );
}

// A floating window: a filled card in the centre with a cheap drop shadow.
// The backdrop takes a click outside the window and closes it.
export function Floating(props: { m: Model; a: Actions; title: string; w: number; h: number; children: ReactNode; footer?: [string, string][] }) {
  const { m, a } = props;
  const t = m.t;
  const w = Math.min(props.w, m.width - 4);
  const h = Math.min(props.h, m.height - 4);
  const left = Math.max(0, Math.floor((m.width - w) / 2));
  const top = Math.max(0, Math.floor((m.height - h) / 2) - 1);
  return (
    <>
      <box position="absolute" left={0} top={0} width={m.width} height={m.height} zIndex={20} onMouseDown={() => a.open(null)} />
      <box position="absolute" left={left + 2} top={top + 1} width={w} height={h} zIndex={21} backgroundColor={t.shadow} />
      <box
        position="absolute"
        left={left}
        top={top}
        width={w}
        height={h}
        zIndex={22}
        border
        borderStyle="rounded"
        borderColor={t.accent}
        backgroundColor={t.panel}
        shouldFill
        title={` ${props.title} `}
        titleAlignment="left"
        paddingLeft={2}
        paddingRight={2}
        paddingTop={1}
        flexDirection="column"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <box flexDirection="column" flexGrow={1}>
          {props.children}
        </box>
        <box height={1} flexDirection="row" justifyContent="flex-end">
          <Hints m={m} items={props.footer ?? [['esc', 'Close']]} />
        </box>
      </box>
    </>
  );
}

export function DoctorWindow({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  const running = m.doctorRun > 0;
  const n = (s: string) => DOCTOR.filter((c) => c.state === s).length;
  const groups = ['Environment', 'Plugins', 'Bundles'] as const;
  const lines: ReactNode[] = [];
  for (const g of groups) {
    lines.push(
      <text key={g} fg={t.muted}>
        <strong fg={t.muted}>{g}</strong>
      </text>,
    );
    for (const c of DOCTOR.filter((x) => x.group === g)) {
      const fg = c.state === 'ok' ? t.good : c.state === 'warn' ? t.warn : t.bad;
      const gl = running ? spin(m) : c.state === 'ok' ? '✔' : c.state === 'warn' ? '!' : '✖';
      lines.push(
        <text key={`${g}${c.name}`}>
          <span fg={running ? t.muted : fg}>{`  ${gl} `}</span>
          <span fg={t.text}>{fit(c.name, 10)}</span>
          <span fg={t.muted}>{c.message}</span>
        </text>,
      );
      if (c.fix && !running)
        lines.push(
          <text key={`${g}${c.name}f`} fg={t.info}>
            {`             ↳ ${c.fix}`}
          </text>,
        );
    }
    lines.push(<text key={`${g}gap`}> </text>);
  }
  return (
    <Floating m={m} a={a} title="Doctor" w={78} h={26} footer={[['r', 'Run again'], ['esc', 'Close']]}>
      <text>
        {running ? (
          <span fg={t.muted}>{`${spin(m)} Running ${DOCTOR.length} checks`}</span>
        ) : (
          <>
            <span fg={t.good}>{`✔ ${n('ok')} passed`}</span>
            <span fg={t.muted}>{'    '}</span>
            <span fg={t.warn}>{`! ${n('warn')} warnings`}</span>
            <span fg={t.muted}>{'    '}</span>
            <span fg={t.bad}>{`✖ ${n('error')} error`}</span>
          </>
        )}
      </text>
      <text> </text>
      {lines}
    </Floating>
  );
}

export function SystemWindow({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  return (
    <Floating m={m} a={a} title="System" w={60} h={SYSTEM.length + 6}>
      {SYSTEM.map(([k, v]) => (
        <text key={k}>
          <span fg={t.muted}>{fit(k, 12)}</span>
          <span fg={t.text}>{v}</span>
        </text>
      ))}
    </Floating>
  );
}

export function LoadingCard({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  const done = BACKENDS.filter((b) => m.loaded[b.id] !== undefined).length;
  return (
    <Floating m={m} a={a} title="Checking for updates" w={52} h={BACKENDS.length + 7} footer={[['esc', 'Hide']]}>
      <text fg={t.muted}>{`${done} of ${BACKENDS.length} backends have answered`}</text>
      <text> </text>
      {BACKENDS.map((b) => {
        const r = m.loaded[b.id];
        return (
          <text key={b.id}>
            {r === undefined ? (
              <span fg={t.accent}>{`${spin(m)} `}</span>
            ) : r === 'failed' ? (
              <span fg={t.bad}>{'✖ '}</span>
            ) : (
              <span fg={t.good}>{'✔ '}</span>
            )}
            <span fg={t.text}>{fit(b.label, 14)}</span>
            <span fg={r === 'failed' ? t.bad : t.muted}>
              {r === undefined ? 'Checking' : r === 'failed' ? 'The list probe failed' : `${(r / 1000).toFixed(1)} s`}
            </span>
          </text>
        );
      })}
    </Floating>
  );
}

export function Floats({ m, a }: { m: Model; a: Actions }) {
  if (m.float === 'doctor') return <DoctorWindow m={m} a={a} />;
  if (m.float === 'system') return <SystemWindow m={m} a={a} />;
  if (m.float === 'loading') return <LoadingCard m={m} a={a} />;
  return null;
}

// A top-bar button that opens a floating window. A click opens it.
export function Button({ m, label, k, onClick }: { m: Model; label: string; k: string; onClick: () => void }) {
  const t = m.t;
  return (
    <box height={1} onMouseDown={onClick}>
      <text>
        <span fg={t.muted} bg={t.faint}>{` ${label} `}</span>
        <strong fg={t.text} bg={t.border}>{` ${k} `}</strong>
      </text>
    </box>
  );
}

// The prototype's own bar, not part of the design: magenta so it reads apart.
export function Switcher({ variant, name, theme, note }: { variant: string; name: string; theme: string; note: string }) {
  return (
    <box height={1} flexDirection="row" justifyContent="center">
      <text>
        <strong fg="#ffffff" bg="#8a2be2">{' PROTOTYPE '}</strong>
        <span fg="#ffffff" bg="#5b1d99">{`  [ ‹  ${variant} ${name}  › ]  `}</span>
        <span fg="#ffffff" bg="#4a1880">{`  c Colours: ${theme}, ${note}  `}</span>
        <span fg="#ffffff" bg="#3a1366">{'  L Loading card  '}</span>
      </text>
    </box>
  );
}
