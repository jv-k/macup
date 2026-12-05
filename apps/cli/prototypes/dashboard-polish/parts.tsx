// PROTOTYPE, throw away. The pieces the three layouts share: cards, the
// section control, the package table with its scroll track, the bottom hint
// bar, the floating windows with their pager, and the prototype's own switcher
// bar. Each layout decides where the pieces go.
//
// Key hints appear only in the bottom bar and in the help window. Nothing
// else on the screen names a key.

import type { ReactNode } from 'react';
import { ABOUT, APPLES, AboutBody, Apple, LabelPill, WORDMARK_WIDTH, Wordmark } from './brand';
import type { Pkg } from './data';
import { BACKENDS, SYSTEM } from './data';
import type { Line, Tone } from './script';
import { doctorLines, helpLines, updateLines } from './script';
import type { Theme } from './theme';

export type Section = 'tracked' | 'all';
export type Float =
  | null
  | 'doctor'
  | 'system'
  | 'loading'
  | 'update'
  | 'help'
  | 'about'
  | 'actions'
  | 'confirm';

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
  alt: boolean; // Alt is held: every button shows its key
  infoTicks: number; // ticks since the selected row changed
  marked: ReadonlySet<string>; // the marked rows, by pkgKey
  actions: Action[]; // what enter offers for the target rows
  menuAt: number; // the Actions menu's cursor
  target: number; // how many rows an action applies to
  picked: Pkg[]; // those rows: the marked rows, or the row at the cursor
  copied: boolean; // the Copy button reads Copied for a moment
  updatable: number; // outdated rows among the target: what Update changes
  allOutdated: Pkg[]; // every tracked outdated package in this tab: what Update all changes
  confirmAt: number; // the confirm dialog's focused button: 0 confirms, 1 cancels
  confirmKind: ConfirmKind; // what the confirm dialog asks about
  confirmList: Pkg[]; // the packages it would change
  bar: 0 | 1; // the prototype's own bar takes the last row: off unless --bar
  flash: boolean; // the theme's name shows in the middle of the screen
}

export const pkgKey = (p: Pkg) => `${p.backend}/${p.name}`;

export type ActionId =
  | 'update'
  | 'install'
  | 'reinstall'
  | 'track'
  | 'untrack'
  | 'info'
  | 'uninstall';
export type ConfirmKind = 'updateAll' | 'uninstall';
export interface Action {
  id: ActionId;
  key: string;
  danger?: boolean; // drawn in the bad colour, and asks before it runs
  label: string;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

// The actions that apply to the target rows: the marked rows, or the row at
// the cursor when none is marked. Each one names how many rows it touches.
// The menu for the marked rows, or the row at the cursor. Each entry counts
// the rows it changes, and an entry that changes none is left out. Update all
// is not here: it acts on the whole tab, not on these rows, so it stays a
// button and the U key. The one destructive entry, Uninstall, comes last, in the bad colour, and asks
// before it runs.
export function actionsFor(target: Pkg[], sidebar: boolean): Action[] {
  const out: Action[] = [];
  const outdated = target.filter((p) => p.state === 'outdated').length;
  const missing = target.filter((p) => p.state === 'missing').length;
  const installed = target.length - missing;
  const untracked = target.filter((p) => !p.tracked).length;
  const tracked = target.length - untracked;
  if (outdated)
    out.push({ id: 'update', key: 'u', label: `Update ${plural(outdated, 'package')}` });
  if (missing)
    out.push({ id: 'install', key: 'i', label: `Install ${plural(missing, 'package')}` });
  if (installed)
    out.push({ id: 'reinstall', key: 'r', label: `Reinstall ${plural(installed, 'package')}` });
  if (untracked)
    out.push({ id: 'track', key: 't', label: `Track ${plural(untracked, 'package')}` });
  if (tracked)
    out.push({ id: 'untrack', key: 'x', label: `Untrack ${plural(tracked, 'package')}` });
  if (sidebar && target.length === 1) out.push({ id: 'info', key: 'I', label: 'Show the info' });
  if (installed)
    out.push({
      id: 'uninstall',
      key: 'd',
      label: `Uninstall ${plural(installed, 'package')}`,
      danger: true,
    });
  return out;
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
  mark(): void;
  runAction(id: ActionId): void;
  copy(): void; // the finished update's output, to the clipboard
  update(): void; // the marked rows, or the row at the cursor
  askUpdateAll(): void; // opens the confirm dialog
  answer(yes: boolean): void; // the confirm dialog's answer
}

export const TABS = [
  { id: 'all', label: 'ALL' },
  ...BACKENDS.map((b) => ({ id: b.id, label: b.label.toUpperCase() })),
];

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
  return all.filter((p) => (id === 'all' || p.backend === id) && (section === 'all' || p.tracked))
    .length;
};

export const outdatedFor = (all: Pkg[], tab: number) => {
  const id = TABS[tab]?.id;
  return all.filter(
    (p) => (id === 'all' || p.backend === id) && p.tracked && p.state === 'outdated',
  ).length;
};

export const failedFor = (all: Pkg[], tab: number) => {
  const id = TABS[tab]?.id;
  return all.filter((p) => (id === 'all' || p.backend === id) && p.state === 'failed').length;
};

// The marker after a tab's label: ↓N when N tracked packages have an update,
// ✔ when every tracked package is current. A backend whose check failed, or
// that tracks nothing, shows no marker: neither claim would be true.
export function tabMark(t: Theme, all: Pkg[], tab: number): { text: string; fg: string } | null {
  const out = outdatedFor(all, tab);
  if (out) return { text: `↓${out}`, fg: t.warn };
  const id = TABS[tab]?.id;
  const tracked = all.filter((p) => (id === 'all' || p.backend === id) && p.tracked);
  if (tracked.length && tracked.every((p) => p.state === 'current'))
    return { text: '✔', fg: t.good };
  return null;
}

// A label that shows its key while Alt is held: a bright key cap to the left
// of the label, as ` u  Update`. Without Alt the label is plain.
export function keyed(
  m: Model,
  label: string,
  key: string | undefined,
  fg: string,
  bg?: string,
  bold = false,
): ReactNode[] {
  const piece = (text: string, f: string, b: string | undefined, i: number, strong = bold) =>
    strong ? (
      <strong key={i} fg={f} bg={b}>
        {text}
      </strong>
    ) : (
      <span key={i} fg={f} bg={b}>
        {text}
      </span>
    );
  if (!m.alt || !key) return [piece(label, fg, bg, 0)];
  return [piece(` ${key} `, m.t.onAccent, m.t.info, 0, true), piece(` ${label}`, fg, bg, 1)];
}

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

// The bottom bar: a key cap in bold on a faint fill, then the action in muted
// text. About sits at the right end as a plain button.
// A colour f of the way from a to b, both #rrggbb.
function mix(a: string, b: string, f: number): string {
  const c = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [c(a), c(b)];
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i] - v) * f)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export function Hints({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  // Subdued: the keys in the muted colour with no cap fill, and the actions
  // dimmer still, halfway between muted and the border colour. Hints drop
  // from the right until the rest fit.
  const dim = mix(t.muted, t.border, 0.5);
  let room = m.width - 2 - 1 - 14; // the SHORTCUTS pill and its gap
  const shown = m.hints.filter(([k, act], i) => {
    const w = (i ? 3 : 0) + k.length + 1 + act.length;
    if (w > room) {
      room = -1;
      return false;
    }
    room -= w;
    return true;
  });
  return (
    <box height={1} paddingLeft={1} flexDirection="row" gap={2}>
      <LabelPill t={t} label="SHORTCUTS" />
      <text>
        {shown.flatMap(([k, act], i) => [
          <span key={`g${i}`}>{i ? '   ' : ''}</span>,
          <strong key={`k${i}`} fg={t.muted}>
            {k}
          </strong>,
          <span key={`a${i}`} fg={dim}>{` ${act}`}</span>,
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
          <strong fg={fg} bg={bg}>
            {' '}
          </strong>
          {keyed(m, label, s === 'all' ? 'a' : undefined, fg, bg, true)}
          <span fg={fg} bg={bg}>{` ${n} `}</span>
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
    ? { g: '↓', label: 'Outdated', fg: t.warn }
    : p.state === 'failed'
      ? { g: '✖', label: 'Failed', fg: t.bad }
      : p.state === 'missing'
        ? { g: '○', label: 'Not installed', fg: t.muted }
        : { g: '✔', label: 'Current', fg: t.good };

// A scroll track on the right: a thin rule with an accent thumb for the part in view.
function Track({
  m,
  total,
  visible,
  offset,
}: { m: Model; total: number; visible: number; offset: number }) {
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
export function Table({
  m,
  a,
  height,
  width,
  showBackend,
}: { m: Model; a: Actions; height: number; width: number; showBackend: boolean }) {
  const t = m.t;
  const visible = Math.max(1, height - 1);
  const rows = m.rows.slice(m.offset, m.offset + visible);
  // The columns fit the width: Pin goes first, then Backend, then State
  // shrinks to its glyph, then Latest goes. Name takes what is left.
  const room = width - 2; // the scroll track and its gap
  const dot = m.section === 'all' ? 2 : 0;
  const lead = 3 + dot; // cursor bar, mark, space, tracked dot
  const c = { backend: showBackend ? 11 : 0, inst: 12, latest: 12, pin: 7, state: 13 };
  const need = () => lead + 16 + c.backend + c.inst + c.latest + c.pin + c.state;
  if (need() > room) c.pin = 0;
  if (need() > room) c.backend = 0;
  if (need() > room) c.state = 3;
  if (need() > room) c.latest = 0;
  const nameW = Math.max(10, room - (need() - 16));
  const header = `${fit('', lead)}${fit('Name', nameW)}${c.backend ? fit('Plugin', c.backend) : ''}${fit('Installed', c.inst)}${c.latest ? fit('Latest', c.latest) : ''}${c.pin ? fit('Pin', c.pin) : ''}${c.state > 3 ? fit('State', c.state) : ''}`;
  return (
    <box
      flexDirection="row"
      flexGrow={1}
      onMouseScroll={(e) => a.scroll(e.scroll?.direction === 'up' ? -3 : 3)}
    >
      <box flexDirection="column" flexGrow={1}>
        <text fg={t.muted}>{fit(header, room)}</text>
        {rows.map((p, i) => {
          const idx = m.offset + i;
          const at = idx === m.cursor;
          const on = m.marked.has(pkgKey(p));
          const s = glyph(t, p);
          const bg = at ? t.cursor : undefined;
          return (
            <box
              key={pkgKey(p)}
              height={1}
              backgroundColor={bg}
              onMouseDown={() => a.setCursor(idx)}
            >
              <text bg={bg}>
                <span fg={t.accent}>{at ? '▌' : ' '}</span>
                <span fg={t.accent}>{on ? '◆ ' : '  '}</span>
                {dot ? (
                  <span fg={p.tracked ? t.accent : t.faint}>{p.tracked ? '● ' : '○ '}</span>
                ) : null}
                {on ? (
                  <strong fg={t.text}>{fit(p.name, nameW - 1)}</strong>
                ) : (
                  <span fg={at || p.tracked || m.section === 'tracked' ? t.text : t.muted}>
                    {fit(p.name, nameW - 1)}
                  </span>
                )}
                <span> </span>
                {c.backend ? <span fg={t.muted}>{fit(p.backend, c.backend)}</span> : null}
                <span fg={t.muted}>{fit(p.installed || '-', c.inst)}</span>
                {c.latest ? (
                  <span fg={p.state === 'outdated' ? t.text : t.muted}>
                    {fit(p.state === 'outdated' ? p.latest : '', c.latest)}
                  </span>
                ) : null}
                {c.pin ? <span fg={t.info}>{fit(p.pin, c.pin)}</span> : null}
                <span fg={s.fg}>{fit(c.state > 3 ? `${s.g} ${s.label}` : s.g, c.state)}</span>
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

// The row's facts as tags, in place of a sentence: whether the applist
// tracks it first, then how many rows are marked, the plugin, the kind and its pin.
// Each tag is a short capitalised word on the faint fill, one space apart.
// Quiet tags are all muted, for the actions menu.
export function Tags({ m, p, quiet = false }: { m: Model; p: Pkg; quiet?: boolean }) {
  const t = m.t;
  const tags: [string, string][] = [
    p.tracked ? ['TRACKED', t.good] : ['UNTRACKED', t.muted],
    ...(m.marked.size ? ([[`${m.marked.size} MARKED`, t.accent]] as [string, string][]) : []),
    [p.backend.toUpperCase(), t.text],
    [p.kind.toUpperCase(), t.text],
    ...(p.pin ? ([[`PIN ≤ ${p.pin}`, t.warn]] as [string, string][]) : []),
  ];
  return (
    <text>
      {tags.flatMap(([label, fg], i) => [
        i ? <span key={`g${i}`}> </span> : null,
        <strong key={label} fg={quiet ? t.muted : fg} bg={t.faint}>{` ${label} `}</strong>,
      ])}
    </text>
  );
}

export function Detail({ m, width }: { m: Model; width?: number }) {
  const t = m.t;
  const w = width ?? m.width - 6;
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
      <Tags m={m} p={p} />
    </box>
  );
}

// ---------- floating windows ----------

// The size of the large windows (update, doctor, help) and the number of lines
// their pager shows. The App uses the same numbers to clamp scrolling.
export const bigWindow = (width: number, height: number) => {
  const w = Math.min(108, width - 6);
  const h = Math.max(12, height - 6); // one free row under the top bar, as a margin
  return { w, h, rows: h - 5, inner: w - 2 - 4 - 2 };
};

// A floating window: a filled card in the centre with a drop shadow. The
// backdrop takes a click outside the window and closes it.
export function Floating(props: {
  onClose?: () => void;
  m: Model;
  a: Actions;
  title: string;
  w: number;
  h: number;
  children: ReactNode;
}) {
  const { m, a } = props;
  const t = m.t;
  const w = Math.min(props.w, m.width - 4);
  const h = Math.min(props.h, m.height - 3);
  const left = Math.max(0, Math.floor((m.width - w) / 2));
  const top = Math.max(0, Math.floor((m.height - h) / 2) - 1);
  return (
    <>
      <box
        position="absolute"
        backgroundColor="#00000099"
        left={0}
        top={0}
        width={m.width}
        height={m.height}
        zIndex={20}
        onMouseDown={() => (props.onClose ? props.onClose() : a.open(null))}
      />
      <box
        position="absolute"
        left={left + 2}
        top={top + 1}
        width={w}
        height={h}
        zIndex={21}
        backgroundColor={t.shadow}
      />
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
const INDENT = { out: 5, detail: 20, fix: 22, text: 3 } as const;
export function wrapText(text: string, width: number): string[] {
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
    if (l.k === 'out' || l.k === 'detail' || l.k === 'text')
      return wrapText(l.text, inner - INDENT[l.k]).map((text) => ({ ...l, text }));
    if (l.k === 'check') {
      const [first, ...more] = wrapText(l.text, inner - 19);
      return [{ ...l, text: first }, ...more.map((text): Line => ({ k: 'detail', text }))];
    }
    if (l.k === 'key') {
      const at = 3 + l.key.length + 2 + Math.max(1, 16 - l.key.length);
      const [first, ...more] = wrapText(l.text, inner - at);
      return [
        { ...l, text: first },
        ...more.map(
          (text): Line => ({ k: 'detail', text: `${' '.repeat(Math.max(0, at - 20))}${text}` }),
        ),
      ];
    }
    if (l.k === 'fix') {
      const [first, ...more] = wrapText(l.text, inner - INDENT.fix);
      return [
        { ...l, text: first },
        ...more.map((text): Line => ({ k: 'detail', text: `  ${text}` })),
      ];
    }
    return [l];
  });
}

const toneFg = (t: Theme, s: Tone) =>
  s === 'ok' ? t.good : s === 'warn' ? t.warn : s === 'bad' ? t.bad : t.accent;
const toneGlyph = (m: Model, s: Tone) =>
  s === 'ok' ? '✔' : s === 'warn' ? '!' : s === 'bad' ? '✖' : spin(m);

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
          <span fg={l.state === 'run' ? t.muted : l.state === 'ok' ? t.muted : t.text}>
            {l.text}
          </span>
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
      const fg =
        l.tone === 'good'
          ? t.good
          : l.tone === 'warn'
            ? t.warn
            : l.tone === 'bad'
              ? t.bad
              : l.tone === 'text'
                ? t.text
                : t.muted;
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
function Pager({
  m,
  a,
  title,
  lines: raw,
  status,
  action,
}: {
  m: Model;
  a: Actions;
  title: string;
  lines: Line[];
  status: (room: number) => ReactNode;
  action?: { node: ReactNode; width: number }; // a button in the status row, before the counter
}) {
  const t = m.t;
  const { w, h, rows, inner } = bigWindow(m.width, m.height);
  const lines = wrapLines(raw, inner);
  const counterOffset = Math.min(m.wOffset, Math.max(0, lines.length - rows));
  const at0 = (m.follow ? Math.max(0, lines.length - rows) : counterOffset) + 1;
  const at1 = Math.min(lines.length, at0 + rows - 1);
  // The place in the output, short on a narrow window so the status keeps room.
  const counter =
    lines.length <= rows
      ? ''
      : inner >= 90
        ? `Lines ${at0} → ${at1} / ${lines.length}${m.follow ? ', following' : ''}`
        : `${at0}→${at1} / ${lines.length}${m.follow ? ' ↓' : ''}`;
  const max = Math.max(0, lines.length - rows);
  const offset = m.follow ? max : Math.min(m.wOffset, max);
  const inView = lines.slice(offset, offset + rows);
  const last = Math.min(lines.length, offset + rows);
  return (
    <Floating m={m} a={a} title={title} w={w} h={h}>
      <box
        flexDirection="row"
        height={rows}
        onMouseScroll={(e) => a.wScroll(e.scroll?.direction === 'up' ? -3 : 3)}
      >
        <box flexDirection="column" flexGrow={1}>
          {inView.map((l, i) => (
            <WLine key={offset + i} m={m} l={l} width={inner} />
          ))}
        </box>
        <Track m={m} total={lines.length} visible={rows} offset={offset} />
      </box>
      <box height={1} />
      <box height={1} flexDirection="row" justifyContent="space-between">
        <box
          height={1}
          width={Math.max(0, inner - counter.length - 2 - (action ? action.width + 2 : 0))}
          overflow="hidden"
        >
          {status(Math.max(0, inner - counter.length - 2 - (action ? action.width + 2 : 0)))}
        </box>
        <box flexDirection="row" height={1} gap={2}>
          {action?.node}
          <text fg={t.muted}>{counter}</text>
        </box>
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
      title={u.done ? 'Update finished' : 'Updating 10 packages'}
      lines={u.lines}
      // Once the run ends, Copy puts its whole output on the clipboard.
      action={
        u.done
          ? {
              width: (m.copied ? 9 : 19) + (m.alt ? 4 : 0),
              node: (
                <Button
                  m={m}
                  label={m.copied ? '✔ Copied' : 'Copy to clipboard'}
                  k="y"
                  on={m.copied}
                  onClick={() => a.copy()}
                />
              ),
            }
          : undefined
      }
      status={(room) => (
        <text>
          {/* The summary is the output's last section, so the finished
              status row holds only Copy and the counter. */}
          {u.done ? null : (
            <>
              <span fg={t.accent}>{`${spin(m)} `}</span>
              <span fg={t.text}>{`${u.current + 1} / 11`}</span>
              <span fg={t.muted}>{fit(`   ${u.label}`, Math.max(0, room - 10))}</span>
            </>
          )}
        </text>
      )}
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
      status={() => (
        <text fg={d.done ? t.muted : t.accent}>
          {d.done ? `Checked ${d.total} things in 1.9 s` : `${spin(m)} Checking`}
        </text>
      )}
    />
  );
}

export function HelpWindow({ m, a }: { m: Model; a: Actions }) {
  return (
    <Pager
      m={m}
      a={a}
      title="Help"
      lines={helpLines()}
      status={() => <text fg={m.t.muted}>macup 1.0.0</text>}
    />
  );
}

export function AboutWindow({ m, a }: { m: Model; a: Actions }) {
  const w = Math.min(72, m.width - 6);
  const inner = w - 2 - 4;
  const descRows = Math.ceil(ABOUT.description.length / inner) + 1;
  return (
    <Floating m={m} a={a} title="About" w={w} h={3 + 1 + 1 + 1 + descRows + 3 + 3}>
      <AboutBody t={m.t} width={inner} />
    </Floating>
  );
}

// The Actions menu that enter opens: what applies to the marked rows, or to
// the row at the cursor. Each line names how many rows it touches.
export function ActionsWindow({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  const title = m.marked.size
    ? `Actions for: ${plural(m.marked.size, 'marked row')}`
    : `Actions for: ${m.rows[m.cursor]?.name ?? ''}`;
  const w = Math.min(m.width - 6, Math.max(52, title.length + 8));
  // The row's facts first, quiet: its tags and versions (the title already
  // names it), or for marked rows a short list of them. A rule parts them
  // from the menu.
  const list = m.picked.slice(0, 4);
  const more = m.picked.length - list.length;
  const head = m.marked.size ? list.length + (more > 0 ? 1 : 0) : 2;
  const one = m.rows[m.cursor];
  const rule = <text fg={t.faint}>{'─'.repeat(w - 6)}</text>;
  return (
    <Floating
      m={m}
      a={a}
      title={title}
      w={w}
      h={Math.max(1, m.actions.length) + 4 + (m.actions.some((x) => x.danger) ? 1 : 0) + head + 1}
    >
      {m.marked.size ? (
        <>
          {list.map((p) => {
            const s = glyph(t, p);
            return (
              <text key={pkgKey(p)}>
                <span fg={t.muted}>{`${s.g} `}</span>
                <span fg={t.muted}>{fit(p.name, 18)}</span>
                <span fg={t.muted}>{fit(p.backend, 10)}</span>
                <span fg={t.muted}>
                  {`${p.installed || 'Not installed'}${p.state === 'outdated' ? ` → ${p.latest}` : ''}`}
                </span>
              </text>
            );
          })}
          {more > 0 ? <text fg={t.muted}>{`  And ${more} more.`}</text> : null}
        </>
      ) : one ? (
        <>
          <Tags m={m} p={one} quiet />
          <text fg={t.muted}>
            {`${one.installed || 'Not installed'}${one.state === 'outdated' ? ` → ${one.latest}` : ''}${one.pin ? `   pinned to ${one.pin}` : ''}`}
          </text>
        </>
      ) : null}
      {rule}
      {m.actions.length ? (
        m.actions.map((x, i) => {
          const at = i === m.menuAt;
          const bg = at ? t.cursor : undefined;
          const fg = x.danger ? t.bad : at ? t.text : t.muted;
          return (
            <box key={x.id} flexDirection="column" onMouseDown={() => a.runAction(x.id)}>
              {x.danger && i > 0 ? <text fg={t.faint}>{'─'.repeat(w - 6)}</text> : null}
              <text bg={bg}>
                <span fg={x.danger ? t.bad : t.accent}>{at ? '▌ ' : '  '}</span>
                {keyed(m, `${x.label}${x.danger ? '…' : ''}`, x.key, fg, bg)}
              </text>
            </box>
          );
        })
      ) : (
        <text fg={t.muted}>Nothing applies to these rows.</text>
      )}
    </Floating>
  );
}

// The theme's name, in the middle of the screen for a moment after c or C,
// over whatever is open. It says the theme is saved: the Dashboard writes it
// to the applist's ui block, as `ui.theme`, so the next run opens with it.
export function ThemeFlash({ m }: { m: Model }) {
  const t = m.t;
  const note = 'Saved as your theme';
  const w = Math.max(t.name.length, note.length) + 8;
  const h = 4;
  return (
    <box
      position="absolute"
      left={Math.floor((m.width - w) / 2)}
      top={Math.floor((m.height - h) / 2)}
      width={w}
      height={h}
      zIndex={50}
      border
      borderStyle="rounded"
      borderColor={t.accent}
      backgroundColor={t.panel}
      flexDirection="column"
      alignItems="center"
    >
      <text>
        <strong fg={t.accent}>{t.name}</strong>
      </text>
      <text fg={t.muted}>{note}</text>
    </box>
  );
}

// The confirm dialog for Update all: what it will change, then two buttons.
// enter or y confirms, esc or n cancels, ←→ move between the buttons, and a
// click on either button answers.
export function ConfirmWindow({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  const list = m.confirmList;
  const shown = list.slice(0, 8);
  const scope = TABS[m.tab].id === 'all' ? 'every plugin' : TABS[m.tab].label;
  const gone = m.confirmKind === 'uninstall';
  const tracked = list.filter((p) => p.tracked).length;
  const w = Math.min(64, m.width - 6);
  const btn = (label: string, i: number, k: string, onClick: () => void) => {
    const at = m.confirmAt === i;
    const fg = at ? t.onAccent : t.text;
    const bg = at ? (gone && i === 0 ? t.bad : t.accent) : t.faint;
    return (
      <box height={1} onMouseDown={onClick} flexShrink={0}>
        <text>
          <strong fg={fg} bg={bg}>
            {'  '}
          </strong>
          {keyed(m, label, k, fg, bg, true)}
          <strong fg={fg} bg={bg}>
            {'  '}
          </strong>
        </text>
      </box>
    );
  };
  return (
    <Floating
      m={m}
      a={a}
      title={gone ? 'Uninstall' : 'Update all'}
      w={w}
      h={shown.length + (list.length > shown.length ? 1 : 0) + 8 + (gone && tracked ? 2 : 0)}
    >
      <text fg={t.text}>
        {gone
          ? `Uninstall ${plural(list.length, 'package')} from this Mac?`
          : `Update ${plural(list.length, 'outdated package')} in ${scope}?`}
      </text>
      <text> </text>
      {shown.map((p) => (
        <text key={pkgKey(p)}>
          <span fg={gone ? t.bad : t.warn}>{gone ? '✖ ' : '↓ '}</span>
          <span fg={t.text}>{fit(p.name, 22)}</span>
          <span fg={t.muted}>{fit(p.backend, 10)}</span>
          {gone ? (
            <span fg={t.muted}>{p.installed}</span>
          ) : (
            <>
              <span fg={t.muted}>{`${p.installed}  →  `}</span>
              <span fg={t.text}>{p.latest}</span>
            </>
          )}
        </text>
      ))}
      {list.length > shown.length ? (
        <text fg={t.muted}>{`  And ${list.length - shown.length} more.`}</text>
      ) : null}
      {gone && tracked ? (
        <>
          <text> </text>
          <text fg={t.muted}>
            {fit(
              tracked < list.length
                ? `${tracked} of them stay tracked in the applist.`
                : list.length === 1
                  ? 'It stays tracked in the applist.'
                  : 'They stay tracked in the applist.',
              w - 6,
            )}
          </text>
        </>
      ) : null}
      <text> </text>
      <box flexDirection="row" gap={2} justifyContent="flex-end">
        {btn(`${gone ? 'Uninstall' : 'Update'} ${plural(list.length, 'package')}`, 0, 'y', () =>
          a.answer(true),
        )}
        {btn('Cancel', 1, 'n', () => a.answer(false))}
      </box>
    </Floating>
  );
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

// The loading card: one line per backend on the left, and the brand on the
// right, a small apple with the wordmark under it.
export function LoadingCard({ m, a }: { m: Model; a: Actions }) {
  const t = m.t;
  const done = BACKENDS.filter((b) => m.loaded[b.id] !== undefined).length;
  // The largest apple whose card fits on the screen, with room for the
  // shadow and the bottom bar. No apple when even the smallest does not fit.
  const sizeOf = (ap: (typeof APPLES)[number]) => ({
    w: 4 + 2 + 39 + 4 + Math.max(WORDMARK_WIDTH + 1 + ABOUT.version.length + 3, ap.width) + 4,
    h: Math.max(BACKENDS.length + 8, ap.height + 1 + 3 + 5),
  });
  const apple = APPLES.find((ap) => {
    const z = sizeOf(ap);
    return z.w <= m.width - 4 && z.h <= m.height - 4;
  });
  const brand = apple !== undefined;
  const size = apple ? sizeOf(apple) : { w: 52, h: BACKENDS.length + 6 };
  return (
    <Floating m={m} a={a} title="Checking for updates" w={size.w} h={size.h}>
      <box flexDirection="row" justifyContent="space-between">
        <box flexDirection="column" marginTop={brand ? 1 : 0} paddingLeft={brand ? 2 : 0}>
          <text fg={t.muted}>{`Checked ${done} / ${BACKENDS.length} plugins`}</text>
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
                  {r === undefined
                    ? 'Checking'
                    : r === 'failed'
                      ? 'The list probe failed'
                      : `${(r / 1000).toFixed(1)} s`}
                </span>
              </text>
            );
          })}
        </box>
        {brand ? (
          <box
            flexDirection="column"
            alignItems="center"
            width={Math.max(WORDMARK_WIDTH + 1 + ABOUT.version.length + 3, apple.width) + 4}
            marginTop={1}
          >
            <Apple rows={apple.rows} />
            <text> </text>
            <box flexDirection="row" gap={1}>
              <Wordmark />
              <box flexDirection="column" justifyContent="center">
                <text>
                  <strong fg={t.onAccent} bg={t.good}>{` v${ABOUT.version} `}</strong>
                </text>
              </box>
            </box>
          </box>
        ) : null}
      </box>
    </Floating>
  );
}

export function Floats({ m, a }: { m: Model; a: Actions }) {
  if (m.float === 'doctor') return <DoctorWindow m={m} a={a} />;
  if (m.float === 'system') return <SystemWindow m={m} a={a} />;
  if (m.float === 'loading') return <LoadingCard m={m} a={a} />;
  if (m.float === 'update') return <UpdateWindow m={m} a={a} />;
  if (m.float === 'help') return <HelpWindow m={m} a={a} />;
  if (m.float === 'about') return <AboutWindow m={m} a={a} />;
  if (m.float === 'actions') return <ActionsWindow m={m} a={a} />;
  if (m.float === 'confirm') return <ConfirmWindow m={m} a={a} />;
  return null;
}

// The lines of the open window, so the App can clamp its scrolling.
export function windowLength(
  m: Pick<Model, 'float' | 'doctorTicks' | 'updateTicks' | 'width' | 'height'>,
): number {
  const inner = bigWindow(m.width, m.height).inner;
  if (m.float === 'update') return wrapLines(updateLines(m.updateTicks).lines, inner).length;
  if (m.float === 'doctor') return wrapLines(doctorLines(m.doctorTicks).lines, inner).length;
  if (m.float === 'help') return wrapLines(helpLines(), inner).length;
  return 0;
}

// A top-bar button that opens a floating window. A click opens it.
export function Button({
  m,
  label,
  k,
  on,
  disabled,
  fill,
  fillText,
  onClick,
}: {
  m: Model;
  label: string;
  k?: string;
  on?: boolean;
  disabled?: boolean;
  fill?: string; // a filled button in its own colour
  fillText?: string; // the text colour on that fill
  onClick: () => void;
}) {
  const t = m.t;
  // A disabled button keeps its place but reads faint and takes no click.
  const fg = disabled ? t.border : on ? t.onAccent : fill ? (fillText ?? t.onAccent) : t.text;
  const bg = disabled ? t.faint : on ? t.accent : (fill ?? t.faint);
  return (
    <box height={1} onMouseDown={disabled ? undefined : onClick} flexShrink={0}>
      <text>
        <span fg={fg} bg={bg}>
          {' '}
        </span>
        {keyed(m, label, k, fg, bg, Boolean(fill) && !disabled)}
        <span fg={fg} bg={bg}>
          {' '}
        </span>
      </text>
    </box>
  );
}

// The prototype's own bar, not part of the design: magenta so it reads apart.
export function Switcher({
  variant,
  name,
  theme,
  note,
}: { variant: string; name: string; theme: string; note: string }) {
  return (
    <box height={1} flexDirection="row" justifyContent="center">
      <text>
        <strong fg="#ffffff" bg="#8a2be2">
          {' PROTOTYPE '}
        </strong>
        <span fg="#ffffff" bg="#5b1d99">{`  [ ]  ${variant} ${name}  `}</span>
        <span fg="#ffffff" bg="#4a1880">{`  c C  ${theme}, ${note}  `}</span>
        <span fg="#ffffff" bg="#3a1366">
          {'  L  Loading card  '}
        </span>
      </text>
    </box>
  );
}
