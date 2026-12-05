// PROTOTYPE, throw away. The pieces the three layouts share: cards, the
// section control, the package table with its scroll track, the bottom hint
// bar, the floating windows with their pager, and the prototype's own switcher
// bar. Each layout decides where the pieces go.
//
// Key hints appear only in the bottom bar and in the help window. Nothing
// else on the screen names a key.

import type { ReactNode } from 'react';
import type { Pkg } from './data';
import { BACKENDS, SYSTEM } from './data';
import type { Line, Tone } from './script';
import { doctorLines, helpLines, updateLines } from './script';
import type { Theme } from './theme';

export type Section = 'tracked' | 'all';
export type Float = null | 'doctor' | 'system' | 'loading' | 'update' | 'help';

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
  doctorTicks: number;
  updateTicks: number;
  wOffset: number; // the open window's first line
  follow: boolean; // the open window keeps its last line in view
  hints: [string, string][];
  info: boolean; // the Info sidebar is open
  infoTicks: number; // ticks since the selected row changed
}

export interface Actions {
  setTab(i: number): void;
  setSection(s: Section): void;
  setCursor(i: number): void;
  scroll(delta: number): void;
  open(f: Float): void;
  wScroll(delta: number): void;
  track(): void;
  toggleInfo(): void;
}

export const TABS = [{ id: 'all', label: 'ALL' }, ...BACKENDS.map((b) => ({ id: b.id, label: b.label.toUpperCase() }))];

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

// The bottom bar: a key cap in bold on a faint fill, then the action in muted text.
export function Hints({ m }: { m: Model }) {
  const t = m.t;
  return (
    <box height={1} paddingLeft={1}>
      <text>
        {m.hints.flatMap(([k, a], i) => [
          <span key={`g${i}`}>{i ? '  ' : ''}</span>,
          <strong key={`k${i}`} fg={t.text} bg={t.faint}>{` ${k} `}</strong>,
          <span key={`a${i}`} fg={t.muted}>{` ${a}`}</span>,
        ])}
      </text>
    </box>
  );
}

// The two sections as one control. A click on either half switches.
export function Segmented({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const t = m.t;
  const half = (s: Section, label: string) => {
    const on = m.section === s;
    const n = countFor(all, m.tab, s);
    const bg = on ? (t.fill ?? t.accent) : t.faint;
    const fg = on ? (t.onFill ?? t.onAccent) : t.muted;
    return (
      <box onMouseDown={() => a.setSection(s)} height={1}>
        <text>
          <strong fg={fg} bg={bg}>{` ${label} `}</strong>
          <span fg={fg} bg={bg}>{`${n} `}</span>
        </text>
      </box>
    );
  };
  return (
    <box flexDirection="row" height={1}>
      {half('tracked', 'Tracked')}
      {half('all', 'All installed')}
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

// A scroll track on the right: a thin rule with an accent thumb for the part in view.
function Track({ m, total, visible, offset }: { m: Model; total: number; visible: number; offset: number }) {
  const t = m.t;
  if (total <= visible) return <box width={1} />;
  const len = Math.max(1, Math.round((visible / total) * visible));
  const at = Math.round((offset / Math.max(1, total - visible)) * (visible - len));
  return (
    <box flexDirection="column" width={1}>
      {Array.from({ length: visible }, (_, i) => {
        const on = i >= at && i < at + len;
        return (
          <text key={i} fg={on ? t.accent : t.faint}>
            {on ? '┃' : '│'}
          </text>
        );
      })}
    </box>
  );
}

// The package table. It windows its rows itself so the scroll track can show
// the visible part. The wheel scrolls it, and a click moves the cursor.
export function Table({ m, a, height, width, showBackend }: { m: Model; a: Actions; height: number; width: number; showBackend: boolean }) {
  const t = m.t;
  const visible = Math.max(1, height - 1);
  const rows = m.rows.slice(m.offset, m.offset + visible);
  const w = { mark: 2, backend: showBackend ? 11 : 0, inst: 12, latest: 12, pin: 7, state: 13 };
  const nameW = Math.max(12, Math.max(30, width) - (w.mark + w.backend + w.inst + w.latest + w.pin + w.state) - 3);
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
          return (
            <box key={`${p.backend}/${p.name}`} height={1} backgroundColor={bg} onMouseDown={() => a.setCursor(idx)}>
              <text bg={bg}>
                <span fg={at ? t.accent : t.faint}>{at ? '▌ ' : '  '}</span>
                <span fg={p.tracked ? t.accent : t.faint}>{m.section === 'all' ? (p.tracked ? '● ' : '○ ') : ''}</span>
                <span fg={at || p.tracked || m.section === 'tracked' ? t.text : t.muted}>
                  {`${fit(p.name, nameW - (m.section === 'all' ? 3 : 1))} `}
                </span>
                {showBackend ? <span fg={t.muted}>{fit(p.backend, w.backend)}</span> : null}
                <span fg={t.muted}>{fit(p.installed || '-', w.inst)}</span>
                <span fg={p.state === 'outdated' ? t.text : t.muted}>{fit(p.state === 'outdated' ? p.latest : '', w.latest)}</span>
                <span fg={t.info}>{fit(p.pin, w.pin)}</span>
                <span fg={s.fg}>{fit(`${s.g} ${s.label}`, w.state)}</span>
              </text>
            </box>
          );
        })}
      </box>
      <box marginTop={1}>
        <Track m={m} total={m.rows.length} visible={visible} offset={m.offset} />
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
        <span fg={t.muted}>{`  ${p.installed || 'Not installed'}`}</span>
        {p.state === 'outdated' ? <span fg={t.warn}>{`  →  ${p.latest}`}</span> : null}
        <span fg={s.fg}>{`    ${s.g} ${s.label}`}</span>
      </text>
      <text fg={t.muted}>
        {p.tracked
          ? `Tracked in the applist under ${p.backend} ${p.kind}s${p.pin ? `, pinned to ${p.pin}` : ''}.`
          : `Installed by ${p.backend}, not tracked in the applist.`}
      </text>
    </box>
  );
}

// ---------- floating windows ----------

// The size of the large windows (update, doctor, help) and the number of lines
// their pager shows. The App uses the same numbers to clamp scrolling.
export const bigWindow = (width: number, height: number) => {
  const w = Math.min(108, width - 6);
  const h = Math.max(12, height - 5);
  return { w, h, rows: h - 5, inner: w - 2 - 4 - 2 };
};

// A floating window: a filled card in the centre with a drop shadow. The
// backdrop takes a click outside the window and closes it.
export function Floating(props: { m: Model; a: Actions; title: string; w: number; h: number; children: ReactNode }) {
  const { m, a } = props;
  const t = m.t;
  const w = Math.min(props.w, m.width - 4);
  const h = Math.min(props.h, m.height - 3);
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
        {props.children}
      </box>
    </>
  );
}

// Long output, detail and fix lines wrap to the window width at their own
// indent, so every window line is one row and the pager can count rows.
const INDENT = { out: 5, detail: 20, fix: 22 } as const;
function wrapText(text: string, width: number): string[] {
  if (text.length <= width) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > width) {
    let cut = rest.lastIndexOf(' ', width);
    if (cut <= 0) cut = width;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}
export function wrapLines(lines: Line[], inner: number): Line[] {
  return lines.flatMap((l): Line[] => {
    if (l.k === 'out' || l.k === 'detail') return wrapText(l.text, inner - INDENT[l.k]).map((text) => ({ ...l, text }));
    if (l.k === 'fix') {
      const [first, ...more] = wrapText(l.text, inner - INDENT.fix);
      return [{ ...l, text: first }, ...more.map((text): Line => ({ k: 'detail', text: `  ${text}` }))];
    }
    return [l];
  });
}

const toneFg = (t: Theme, s: Tone) => (s === 'ok' ? t.good : s === 'warn' ? t.warn : s === 'bad' ? t.bad : t.accent);
const toneGlyph = (m: Model, s: Tone) => (s === 'ok' ? '✔' : s === 'warn' ? '!' : s === 'bad' ? '✖' : spin(m));

// One window line. A heading is a rule across the window with the action's
// number on the left and where it runs on the right.
function WLine({ m, l, width }: { m: Model; l: Line; width: number }) {
  const t = m.t;
  switch (l.k) {
    case 'blank':
      return <text> </text>;
    case 'head': {
      const n = l.n ? `${l.n}   ` : '';
      const right = l.right ? ` ${l.right} ──` : '';
      const fill = Math.max(2, width - 3 - n.length - l.title.length - 1 - right.length);
      return (
        <text>
          <span fg={t.border}>{'── '}</span>
          {l.n ? <span fg={t.muted}>{n}</span> : null}
          <strong fg={t.accent}>{l.title}</strong>
          <span fg={t.border}>{` ${'─'.repeat(fill)}`}</span>
          {l.right ? <span fg={t.muted}>{` ${l.right} `}</span> : null}
          {l.right ? <span fg={t.border}>{'──'}</span> : null}
        </text>
      );
    }
    case 'out':
      return (
        <text>
          <span fg={t.faint}>{'   │ '}</span>
          <span fg={t.muted}>{l.text}</span>
        </text>
      );
    case 'res':
      return (
        <text>
          <span fg={toneFg(t, l.state)}>{`   ${toneGlyph(m, l.state)} `}</span>
          <span fg={l.state === 'run' ? t.muted : t.text}>{l.text}</span>
        </text>
      );
    case 'check':
      return (
        <text>
          <span fg={toneFg(t, l.state)}>{`   ${toneGlyph(m, l.state)} `}</span>
          <span fg={t.text}>{fit(l.name, 14)}</span>
          <span fg={l.state === 'run' ? t.muted : l.state === 'ok' ? t.muted : t.text}>{l.text}</span>
        </text>
      );
    case 'detail':
      return <text fg={t.muted}>{`                    ${l.text}`}</text>;
    case 'fix':
      return (
        <text>
          <span fg={t.info}>{'                    ↳ '}</span>
          <span fg={t.info}>{l.text}</span>
        </text>
      );
    case 'text': {
      const fg = l.tone === 'good' ? t.good : l.tone === 'warn' ? t.warn : l.tone === 'bad' ? t.bad : l.tone === 'text' ? t.text : t.muted;
      return <text fg={fg}>{`   ${l.text}`}</text>;
    }
    case 'key':
      return (
        <text>
          <span>{'   '}</span>
          <strong fg={t.text} bg={t.faint}>{` ${l.key} `}</strong>
          <span>{' '.repeat(Math.max(1, 16 - l.key.length))}</span>
          <span fg={t.muted}>{l.text}</span>
        </text>
      );
  }
}

// A window that pages long output: the lines in view, a scroll track, and a
// status row with the place in the output.
function Pager({ m, a, title, lines: raw, status }: { m: Model; a: Actions; title: string; lines: Line[]; status: ReactNode }) {
  const t = m.t;
  const { w, h, rows, inner } = bigWindow(m.width, m.height);
  const lines = wrapLines(raw, inner);
  const max = Math.max(0, lines.length - rows);
  const offset = m.follow ? max : Math.min(m.wOffset, max);
  const inView = lines.slice(offset, offset + rows);
  const last = Math.min(lines.length, offset + rows);
  return (
    <Floating m={m} a={a} title={title} w={w} h={h}>
      <box flexDirection="row" height={rows} onMouseScroll={(e) => a.wScroll(e.scroll?.direction === 'up' ? -3 : 3)}>
        <box flexDirection="column" flexGrow={1}>
          {inView.map((l, i) => (
            <WLine key={offset + i} m={m} l={l} width={inner} />
          ))}
        </box>
        <Track m={m} total={lines.length} visible={rows} offset={offset} />
      </box>
      <box height={1} />
      <box height={1} flexDirection="row" justifyContent="space-between">
        <box height={1}>{status}</box>
        <text fg={t.muted}>
          {lines.length > rows ? `Lines ${offset + 1} to ${last} of ${lines.length}${m.follow ? ', following' : ''}` : ''}
        </text>
      </box>
    </Floating>
  );
}

export function UpdateWindow({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  const u = updateLines(m.updateTicks);
  return (
    <Pager
      m={m}
      a={a}
      title={u.done ? 'Update finished' : 'Updating 11 packages'}
      lines={u.lines}
      status={
        <text>
          {u.done ? (
            <span fg={t.text}>{'8 finished, 2 held back, 1 failed'}</span>
          ) : (
            <>
              <span fg={t.accent}>{`${spin(m)} `}</span>
              <span fg={t.text}>{`${u.current + 1} of 11`}</span>
              <span fg={t.muted}>{`   ${u.label}`}</span>
            </>
          )}
        </text>
      }
    />
  );
}

export function DoctorWindow({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  const d = doctorLines(m.doctorTicks);
  return (
    <Pager
      m={m}
      a={a}
      title="Doctor"
      lines={d.lines}
      status={<text fg={d.done ? t.muted : t.accent}>{d.done ? 'Checked 22 things in 1.9 s' : `${spin(m)} Checking`}</text>}
    />
  );
}

export function HelpWindow({ m, a }: { m: Model; a: Actions }) {
  return <Pager m={m} a={a} title="Help" lines={helpLines()} status={<text fg={m.t.muted}>macup 1.0.0</text>} />;
}

export function SystemWindow({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  return (
    <Floating m={m} a={a} title="System" w={60} h={SYSTEM.length + 4}>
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
    <Floating m={m} a={a} title="Checking for updates" w={52} h={BACKENDS.length + 6}>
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
  if (m.float === 'update') return <UpdateWindow m={m} a={a} />;
  if (m.float === 'help') return <HelpWindow m={m} a={a} />;
  return null;
}

// The lines of the open window, so the App can clamp its scrolling.
export function windowLength(m: Pick<Model, 'float' | 'doctorTicks' | 'updateTicks' | 'width' | 'height'>): number {
  const inner = bigWindow(m.width, m.height).inner;
  if (m.float === 'update') return wrapLines(updateLines(m.updateTicks).lines, inner).length;
  if (m.float === 'doctor') return wrapLines(doctorLines(m.doctorTicks).lines, inner).length;
  if (m.float === 'help') return wrapLines(helpLines(), inner).length;
  return 0;
}

// A top-bar button that opens a floating window. A click opens it.
export function Button({ m, label, onClick }: { m: Model; label: string; onClick: () => void }) {
  const t = m.t;
  return (
    <box height={1} onMouseDown={onClick}>
      <text>
        <span fg={t.text} bg={t.faint}>{` ${label} `}</span>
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
        <span fg="#ffffff" bg="#5b1d99">{`  [ ]  ${variant} ${name}  `}</span>
        <span fg="#ffffff" bg="#4a1880">{`  c C  ${theme}, ${note}  `}</span>
        <span fg="#ffffff" bg="#3a1366">{'  L  Loading card  '}</span>
      </text>
    </box>
  );
}
