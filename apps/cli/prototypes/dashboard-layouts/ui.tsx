// PROTOTYPE, throw away. Small pieces the three layouts share: the model they
// render, the claude-gauge text styles, a package row, the activity feed, the
// doctor report and the prototype's own switcher bar. Each layout owns its
// own arrangement; nothing here decides where things go.

import type { ScrollBoxRenderable } from '@opentui/core';
import { useKeyboard } from '@opentui/react';
import { useRef } from 'react';
import type { ReactNode } from 'react';
import type { BackendId, Pkg, Probe, Run } from './data';
import { BACKENDS, DOCTOR } from './data';
import type { Theme } from './theme';

export interface Line {
  kind: 'counter' | 'stream' | 'ok' | 'warn' | 'error' | 'info' | 'trace';
  text: string;
  name?: string;
}

export interface Model {
  pkgs: Pkg[];
  probe: Record<BackendId, Probe>;
  run: Record<string, Run>;
  marked: Set<string>;
  activity: Line[];
  theme: Theme;
  tick: number;
  filter: string;
  filtering: boolean;
  busy: boolean;
  activityTall: boolean;
  width: number;
  height: number;
}

export interface Actions {
  update(keys: string[]): void;
  toggleMark(key: string): void;
  untrack(key: string): void;
}

const FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
export const spin = (m: Model) => FRAMES[m.tick % FRAMES.length];

export const fit = (s: string, n: number): string => {
  if (n <= 0) return '';
  if (s.length > n) return `${s.slice(0, Math.max(0, n - 1))}…`;
  return s + ' '.repeat(n - s.length);
};

export const matches = (p: Pkg, filter: string) =>
  !filter || p.name.toLowerCase().includes(filter.toLowerCase());

export const backendOf = (id: BackendId) => BACKENDS.find((b) => b.id === id)!;

export const outdatedIn = (m: Model, id: BackendId) =>
  m.pkgs.filter((p) => p.backend === id && p.currency === 'outdated' && !p.skipped);

// VerBump pills: inverted, bold, in capitals, with rounded powerline caps
// (U+E0B6, U+E0B4), which need a font or terminal that draws them.
export const pill = (t: Theme, label: string, tone: keyof Pick<Theme, 'section' | 'question' | 'warn' | 'bad' | 'select' | 'muted'> = 'section') => (
  <span>
    <span fg={t[tone]}>{'\ue0b6'}</span>
    <strong fg="#000000" bg={t[tone]}>
      {label.toUpperCase()}
    </strong>
    <span fg={t[tone]}>{'\ue0b4'}</span>
  </span>
);

// Keys and what each does: key bold, action dim, a dim dot between pairs.
export function keys(t: Theme, items: [string, string][]): ReactNode[] {
  const out: ReactNode[] = [];
  items.forEach(([k, action], i) => {
    if (i > 0) out.push(<span key={`s${i}`} fg={t.muted}>{'   '}</span>);
    out.push(<strong key={`k${i}`} fg={t.text}>{k}</strong>);
    out.push(<span key={`a${i}`} fg={t.muted}>{` ${action}`}</span>);
  });
  return out;
}

export function Header({ m, title }: { m: Model; title?: string }) {
  const t = m.theme;
  const outdated = m.pkgs.filter((p) => p.currency === 'outdated' && !p.skipped).length;
  const checking = Object.values(m.probe).filter((p) => p === 'checking').length;
  const failed = Object.values(m.run).filter((r) => r === 'failed').length;
  return (
    <box height={1} flexDirection="row" paddingLeft={1}>
      <text>
        {pill(t, 'macup')}
        <span fg={t.muted}>{' 1.0.0  '}</span>
        {title ? <span fg={t.text}>{`${title}  `}</span> : null}
        <span fg={t.accent}>{`↑ ${outdated} outdated`}</span>
        <span fg={t.muted}>{'   '}</span>
        <span fg={t.good}>{`${m.pkgs.length} tracked`}</span>
        {checking > 0 ? <span fg={t.muted}>{`   ${spin(m)} checking ${checking}`}</span> : null}
        {failed > 0 ? <span fg={t.bad}>{`   ✖ ${failed} failed`}</span> : null}
        {m.busy ? <span fg={t.accent}>{`   ${spin(m)} running`}</span> : null}
      </text>
    </box>
  );
}

// The state cell: a run in progress wins, then the probe, then currency.
export function stateOf(m: Model, p: Pkg): { text: string; fg: string } {
  const t = m.theme;
  const run = m.run[p.key];
  if (run === 'running') return { text: `${spin(m)} updating`, fg: t.accent };
  if (run === 'queued') return { text: '◌ queued', fg: t.muted };
  if (run === 'failed') return { text: '✖ failed', fg: t.bad };
  if (run === 'done') return { text: '✔ updated', fg: t.good };
  const probe = m.probe[p.backend];
  if (probe === 'checking') return { text: `${spin(m)} checking`, fg: t.muted };
  if (p.skipped) return { text: '– skipped', fg: t.muted };
  if (p.currency === 'unknown') return { text: '? unknown', fg: t.muted };
  if (p.currency === 'outdated') return { text: '↑ outdated', fg: t.accent };
  return { text: '✔ current', fg: t.good };
}

export const latestOf = (m: Model, p: Pkg) =>
  m.probe[p.backend] === 'checking' ? '…' : p.latest;

export interface Cols {
  name: number;
  backend?: number;
  subtype?: number;
  installed: number;
  latest: number;
  pin: number;
  state: number;
}

export function colsFor(width: number, extra: { backend?: boolean; subtype?: boolean }): Cols {
  const fixed = 4 + 11 + 11 + 8 + 12 + (extra.backend ? 10 : 0) + (extra.subtype ? 9 : 0);
  return {
    name: Math.max(12, Math.min(34, width - fixed)),
    backend: extra.backend ? 10 : undefined,
    subtype: extra.subtype ? 9 : undefined,
    installed: 11,
    latest: 11,
    pin: 8,
    state: 12,
  };
}

export function ColumnHeads({ m, cols }: { m: Model; cols: Cols }) {
  const t = m.theme;
  return (
    <text>
      <span fg={t.muted}>
        {`    ${fit('name', cols.name)}${cols.backend ? fit('backend', cols.backend) : ''}${
          cols.subtype ? fit('kind', cols.subtype) : ''
        }${fit('installed', cols.installed)}${fit('latest', cols.latest)}${fit('pin', cols.pin)}${fit(
          'state',
          cols.state,
        )}`}
      </span>
    </text>
  );
}

export function PkgRow({ m, p, cols, cursor, active = true }: { m: Model; p: Pkg; cols: Cols; cursor: boolean; active?: boolean }) {
  const t = m.theme;
  const st = stateOf(m, p);
  const marked = m.marked.has(p.key);
  const nameFg = cursor && active ? t.select : p.skipped ? t.muted : t.text;
  const latest = latestOf(m, p);
  const latestFg = p.currency === 'outdated' && latest !== '…' ? t.good : t.muted;
  return (
    <text>
      <span fg={t.select}>{cursor && active ? '❯ ' : cursor ? '› ' : '  '}</span>
      <span fg={t.select}>{marked ? '● ' : '  '}</span>
      {cursor && active ? <strong fg={nameFg}>{fit(p.name, cols.name)}</strong> : <span fg={nameFg}>{fit(p.name, cols.name)}</span>}
      {cols.backend ? <span fg={t.muted}>{fit(p.backend, cols.backend)}</span> : null}
      {cols.subtype ? <span fg={t.muted}>{fit(p.subtype ?? '', cols.subtype)}</span> : null}
      <span fg={t.muted}>{fit(p.installed, cols.installed)}</span>
      <span fg={latestFg}>{fit(latest, cols.latest)}</span>
      <span fg={t.info}>{fit(p.pin ? `≤ ${p.pin}` : '', cols.pin)}</span>
      <span fg={st.fg}>{fit(st.text, cols.state)}</span>
    </text>
  );
}

// One activity line, styled as ui/log.ts and claude-gauge's styles.ts do.
export function ActivityLine({ m, line, width }: { m: Model; line: Line; width: number }) {
  const t = m.theme;
  const w = Math.max(10, width);
  switch (line.kind) {
    case 'counter':
      return (
        <text>
          <span fg={t.muted}>{`${line.text} `}</span>
          <span fg={t.text}>{'Updating '}</span>
          <span fg={t.good}>{fit(line.name ?? '', w - line.text.length - 10)}</span>
        </text>
      );
    case 'stream':
      return (
        <text>
          <span fg={t.muted}>{fit(`  ${line.text}`, w)}</span>
        </text>
      );
    case 'trace':
      return (
        <text>
          <span fg={t.muted}>{fit(`  ↳ ${line.text}`, w)}</span>
        </text>
      );
    default: {
      const [icon, fg] =
        line.kind === 'ok'
          ? ['✔', t.good]
          : line.kind === 'warn'
            ? ['!', t.warn]
            : line.kind === 'error'
              ? ['✖', t.bad]
              : ['ℹ', t.section];
      return (
        <text>
          <span fg={fg}>{`${icon} `}</span>
          <span fg={t.text}>{fit(line.text, w - 2)}</span>
        </text>
      );
    }
  }
}

export function ActivityPane({ m, height, width, title = 'activity' }: { m: Model; height: number; width: number; title?: string }) {
  const t = m.theme;
  // Follows the newest line until you scroll up; the mouse wheel and
  // PgUp/PgDn scroll, and the bottom re-attaches the follow.
  const ref = useRef<ScrollBoxRenderable>(null);
  const page = Math.max(1, height - 3);
  useKeyboard((key) => {
    if (m.filtering) return;
    if (key.name === 'pageup') ref.current?.scrollBy(-page);
    if (key.name === 'pagedown') ref.current?.scrollBy(page);
    if (key.name === 'end') ref.current?.scrollTo(Number.POSITIVE_INFINITY);
  });
  return (
    <box height={height} border borderStyle="rounded" borderColor={m.busy ? t.accent : t.muted} title={` ${title} `} titleAlignment="left" flexDirection="column" paddingLeft={1}>
      <scrollbox ref={ref} stickyScroll stickyStart="bottom" flexGrow={1}>
        {m.activity.map((line, i) => (
          <ActivityLine key={`${i}`} m={m} line={line} width={width - 6} />
        ))}
      </scrollbox>
    </box>
  );
}

export function DoctorLines({ m, width }: { m: Model; width: number }) {
  const t = m.theme;
  const out: ReactNode[] = [];
  for (const s of DOCTOR) {
    out.push(<text key={`h-${s.section}`}>{' '}</text>);
    out.push(<text key={`p-${s.section}`}>{pill(t, s.section)}</text>);
    for (const c of s.checks) {
      const [icon, fg] = c.level === 'ok' ? ['✔', t.good] : c.level === 'warn' ? ['!', t.warn] : ['✖', t.bad];
      out.push(
        <text key={`c-${c.text}`}>
          <span fg={fg}>{`${icon} `}</span>
          <span fg={t.text}>{fit(c.text, width - 2)}</span>
        </text>,
      );
      if (c.detail)
        out.push(
          <text key={`d-${c.text}`}>
            <span fg={t.muted}>{fit(`  ↳ ${c.detail}`, width)}</span>
          </text>,
        );
    }
  }
  return <>{out}</>;
}

export const doctorCounts = () => {
  let warn = 0;
  let error = 0;
  for (const s of DOCTOR)
    for (const c of s.checks) {
      if (c.level === 'warn') warn++;
      if (c.level === 'error') error++;
    }
  return { warn, error };
};

export function FilterOrKeys({ m, items }: { m: Model; items: [string, string][] }) {
  const t = m.theme;
  if (m.filtering)
    return (
      <box height={1} paddingLeft={1}>
        <text>
          {pill(t, 'filter', 'question')}
          <span fg={t.text}>{` ${m.filter}`}</span>
          <span fg={t.select}>{'▏'}</span>
          <span fg={t.muted}>{'   Enter keeps it, Esc clears it'}</span>
        </text>
      </box>
    );
  return (
    <box height={1} paddingLeft={1}>
      <text>
        {m.filter ? <span fg={t.select}>{`/${m.filter}  `}</span> : null}
        {keys(t, items)}
      </text>
    </box>
  );
}

// The prototype's own bar: loud on purpose, so it is not judged as design.
export function Switcher({ m, letter, label }: { m: Model; letter: string; label: string }) {
  return (
    <box height={1} backgroundColor="#ffd700" paddingLeft={1}>
      <text>
        <strong fg="#000000" bg="#ffd700">{' PROTOTYPE '}</strong>
        <span fg="#000000" bg="#ffd700">{`  layout ${letter}: ${label}   T theme: ${m.theme.name}   q quit`}</span>
      </text>
    </box>
  );
}
