// PROTOTYPE, throw away. Small pieces the three bundle views share: the model,
// the text styles of the dashboard prototype, and the cells for one package.
// Each variant owns its own arrangement of the BUNDLES tab body.

import type { ReactNode } from 'react';
import type { Theme } from '../dashboard-layouts/theme';
import type { Def, Plan, Row, View, World } from './bundles';
import { stateOf, view } from './bundles';

export interface Line {
  kind: 'counter' | 'stream' | 'ok' | 'warn' | 'error' | 'info' | 'trace';
  text: string;
}

export interface Model {
  world: World;
  theme: Theme;
  tick: number;
  busy: boolean;
  /** A preview is open, so the variant must not take keys. */
  modal: boolean;
  running?: string;
}

export interface Actions {
  install(def: Def): void;
  update(def: Def): void;
  uninstall(def: Def): void;
}

export interface VariantProps {
  m: Model;
  a: Actions;
  w: number;
  h: number;
}

export type Tone = 'good' | 'accent' | 'bad' | 'info' | 'muted' | 'text' | 'section' | 'question' | 'warn' | 'select';

const FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
export const spin = (m: Model) => FRAMES[m.tick % FRAMES.length];

export const fit = (s: string, n: number): string => {
  if (n <= 0) return '';
  if (s.length > n) return `${s.slice(0, Math.max(0, n - 1))}…`;
  return s + ' '.repeat(n - s.length);
};

export const pill = (t: Theme, label: string, tone: Tone = 'section') => (
  <span>
    <span fg={t[tone]}>{''}</span>
    <strong fg="#000000" bg={t[tone]}>
      {label.toUpperCase()}
    </strong>
    <span fg={t[tone]}>{''}</span>
  </span>
);

export function keys(t: Theme, items: [string, string][]): ReactNode[] {
  const out: ReactNode[] = [];
  items.forEach(([k, action], i) => {
    if (i > 0) out.push(<span key={`s${i}`} fg={t.muted}>{'   '}</span>);
    out.push(<strong key={`k${i}`} fg={t.text}>{k}</strong>);
    out.push(<span key={`a${i}`} fg={t.muted}>{` ${action}`}</span>);
  });
  return out;
}

export const views = (m: Model): View[] => m.world.defs.map((d) => view(m.world, d));

export const sourceOf = (d: Def) => (d.source === 'remote' ? 'remote' : d.source);

/** The state cell of one package in a bundle. */
export function pkgState(m: Model, r: Row, adopted: boolean): { text: string; tone: Tone } {
  if (m.running === r.key) return { text: `${spin(m)} working`, tone: 'accent' };
  if (r.state === 'unavailable') return { text: '? unavailable', tone: 'warn' };
  if (r.state === 'missing') return adopted ? { text: '✖ missing', tone: 'bad' } : { text: '○ not installed', tone: 'muted' };
  if (r.state === 'outdated') return { text: '↑ outdated', tone: 'accent' };
  return { text: '✔ installed', tone: 'good' };
}

export const versionOf = (r: Row) =>
  r.state === 'outdated' ? `${r.installed} → ${r.latest}` : (r.installed ?? (r.state === 'unavailable' ? '' : r.latest));

/** The state of a bundle as one coloured cell. */
export function BundleState({ m, v, width, bare }: { m: Model; v: View; width: number; bare?: boolean }) {
  const t = m.theme;
  const s = stateOf(v);
  const extra = !bare && v.adopted && v.count.outdated ? `  ↑${v.count.outdated}` : '';
  return (
    <>
      <span fg={t[s.tone]}>{fit(`${s.glyph} ${s.text}`, width - extra.length)}</span>
      <span fg={t.accent}>{extra}</span>
    </>
  );
}

export function ActivityLine({ m, line, width }: { m: Model; line: Line; width: number }) {
  const t = m.theme;
  const w = Math.max(10, width);
  if (line.kind === 'stream' || line.kind === 'trace')
    return (
      <text>
        <span fg={t.muted}>{fit(line.kind === 'trace' ? `  ↳ ${line.text}` : `  ${line.text}`, w)}</span>
      </text>
    );
  if (line.kind === 'counter')
    return (
      <text>
        <span fg={t.good}>{fit(line.text, w)}</span>
      </text>
    );
  const [icon, fg] =
    line.kind === 'ok' ? ['✔', t.good] : line.kind === 'warn' ? ['!', t.warn] : line.kind === 'error' ? ['✖', t.bad] : ['ℹ', t.section];
  return (
    <text>
      <span fg={fg}>{`${icon} `}</span>
      <span fg={t.text}>{fit(line.text, w - 2)}</span>
    </text>
  );
}

/** The preview before a verb runs. It takes the place of the tab body. */
export function Preview({ m, plan, w, h }: { m: Model; plan: Plan; w: number; h: number }) {
  const t = m.theme;
  const room = Math.max(1, h - 6);
  const rows = plan.rows.slice(0, room);
  const more = plan.rows.length - rows.length;
  const plug = Math.max(...plan.rows.map((r) => r.plugin.length));
  const name = Math.min(30, Math.max(...plan.rows.map((r) => r.name.length)));
  const word = Math.max(...plan.rows.map((r) => r.word.length));
  return (
    <box flexDirection="column" width={w} height={h}>
      <text>
        {pill(t, `${plan.verb === 'install' ? 'install' : 'back-out'} ${plan.def.name}`, plan.verb === 'install' ? 'question' : 'bad')}
        <span fg={t.muted}>{`  preview: nothing has run   ${plan.def.where}`}</span>
      </text>
      <text> </text>
      {rows.map((r) => (
        <text key={r.key}>
          <span fg={t[r.tone]}>{`  ${r.glyph} `}</span>
          <span fg={t.muted}>{fit(r.plugin, plug + 2)}</span>
          <span fg={r.act ? t.text : t.muted}>{fit(r.name, name + 2)}</span>
          <span fg={t[r.tone]}>{fit(r.word, word + 2)}</span>
          <span fg={t.muted}>{fit(r.note, Math.max(0, w - plug - name - word - 12))}</span>
        </text>
      ))}
      {more > 0 ? <text fg={t.muted}>{`    … ${more} more`}</text> : null}
      <text> </text>
      <text>
        <span fg={t.text}>{`  ${plan.summary}`}</span>
      </text>
      <text>
        <span fg={t.section}>{'ℹ '}</span>
        <span fg={t.text}>{plan.effect}</span>
        <span fg={t.muted}>{'  (prototype: no file is written)'}</span>
      </text>
    </box>
  );
}
