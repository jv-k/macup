// PROTOTYPE, throw away. Variant C: one full-width table of bundles with a
// detail strip, as the dashboard's backend tabs have. Enter opens the bundle
// as a package table of the same shape, with a column for the supplying
// bundle. The primary object is the table the user already knows.

import { useKeyboard } from '@opentui/react';
import { useState } from 'react';
import { TARGET_LABEL, ancestors } from './bundles';
import type { VariantProps } from './parts';
import { BundleState, fit, pill, pkgState, sourceOf, views } from './parts';

export const nameC = 'Table and drill-in';
export const keysC: [string, string][] = [
  ['↑↓', 'move'],
  ['enter', 'open'],
  ['esc', 'back'],
  ['f', 'supplied by'],
  ['i', 'install'],
  ['u', 'update'],
  ['x', 'back-out'],
];

export function VariantC({ m, a, w, h }: VariantProps) {
  const t = m.theme;
  const all = views(m);
  const [row, setRow] = useState(3);
  const [inside, setInside] = useState(false);
  const [prow, setProw] = useState(0);
  const [origin, setOrigin] = useState(0);
  const v = all[Math.min(row, all.length - 1)];
  const chain = ancestors(v.def);
  const origins = ['all', ...chain, v.def.name];
  const from = origins[origin % origins.length];
  const rows = v.rows.filter((r) => from === 'all' || r.from === from);
  const pr = Math.min(prow, Math.max(0, rows.length - 1));

  useKeyboard((key) => {
    if (m.modal) return;
    const s = key.sequence;
    const d = key.name === 'down' || s === 'j' ? 1 : key.name === 'up' || s === 'k' ? -1 : 0;
    if (!inside) {
      if (d) return setRow((r) => Math.max(0, Math.min(all.length - 1, r + d)));
      if (key.name === 'return' || key.name === 'right') {
        setProw(0);
        setOrigin(0);
        return setInside(true);
      }
    } else {
      if (d) return setProw(Math.max(0, Math.min(rows.length - 1, pr + d)));
      if (key.name === 'escape' || key.name === 'left' || key.name === 'backspace') return setInside(false);
      if (s === 'f') {
        setProw(0);
        return setOrigin((o) => (o + 1) % origins.length);
      }
    }
    if (s === 'i') return a.install(v.def);
    if (s === 'u') return a.update(v.def);
    if (s === 'x') return a.uninstall(v.def);
  });

  const detailH = 3;
  const bodyH = h - detailH - 1;

  if (!inside) {
    const nameW = Math.max(16, Math.min(24, w - 96));
    return (
      <box flexDirection="column" width={w} height={h}>
        <box flexDirection="column" height={bodyH}>
          <text fg={t.muted}>
            {`  ${fit('bundle', nameW)}${fit('source', 9)}${fit('extends', 20)}${fit('packages', 10)}${fit('installed', 11)}${fit(
              'outdated',
              10,
            )}state`}
          </text>
          {all.map((b, n) => {
            const at = n === row;
            const have = b.count.installed + b.count.outdated;
            return (
              <text key={b.def.id}>
                <span fg={t.select}>{at ? '❯ ' : '  '}</span>
                {at ? (
                  <strong fg={t.select}>{fit(b.def.name, nameW)}</strong>
                ) : (
                  <span fg={b.shadowed ? t.muted : t.text}>{fit(b.def.name, nameW)}</span>
                )}
                <span fg={t.muted}>{fit(sourceOf(b.def), 9)}</span>
                <span fg={b.def.extends.length ? t.info : t.muted}>{fit(b.def.extends.join(', ') || '–', 20)}</span>
                <span fg={t.muted}>{fit(String(b.rows.length), 10)}</span>
                <span fg={have === b.rows.length ? t.good : t.text}>{fit(`${have}/${b.rows.length}`, 11)}</span>
                <span fg={b.count.outdated ? t.accent : t.muted}>{fit(b.count.outdated ? `↑${b.count.outdated}` : '–', 10)}</span>
                <BundleState m={m} v={b} width={24} bare />
              </text>
            );
          })}
        </box>
        <box height={detailH + 1} border={['top']} borderColor={t.muted} flexDirection="column">
          <text>
            <strong fg={t.text}>{v.def.name}</strong>
            <span fg={t.muted}>{`  ${v.def.description}`}</span>
          </text>
          <text fg={t.muted}>
            {fit(`${v.def.source}: ${v.def.where}${chain.length ? `, resolves through ${chain.join(' → ')}` : ''}`, w)}
          </text>
          {v.shadowed ? (
            <text fg={t.warn}>{fit(`! shadowed by ${v.def.shadowedBy}`, w)}</text>
          ) : v.moved ? (
            <text fg={t.warn}>
              {fit(
                `! moved: +${v.moved.added.join(', +')}  −${v.moved.removed.join(', −')}${
                  v.surplus.length ? `   surplus: ${v.surplus.join(', ')}` : ''
                }`,
                w,
              )}
            </text>
          ) : (
            <text fg={t.muted}>
              {`${v.count.missing} missing, ${v.count.unavailable} unavailable, ${v.count.outdated} outdated`}
            </text>
          )}
        </box>
      </box>
    );
  }

  const nameW = Math.max(16, Math.min(28, w - 84));
  const room = Math.max(1, bodyH - 3);
  const start = Math.max(0, Math.min(rows.length - room, pr - room + 2));
  const cur = rows[pr];
  return (
    <box flexDirection="column" width={w} height={h}>
      <box flexDirection="column" height={bodyH}>
        <text>
          <span fg={t.muted}>{'bundles › '}</span>
          <strong fg={t.text}>{v.def.name}</strong>
          <span fg={t.muted}>{'   supplied by '}</span>
          {origins.map((o, i) => (
            <span key={o}>
              {i === origin % origins.length ? pill(t, o, 'select') : <span fg={t.muted}>{` ${o.toUpperCase()} `}</span>}
              <span>{i === origins.length - 1 ? '' : ' '}</span>
            </span>
          ))}
        </text>
        <text> </text>
        <text fg={t.muted}>
          {`  ${fit('name', nameW)}${fit('target', 15)}${fit('installed', 11)}${fit('latest', 11)}${fit('pin', 7)}${fit(
            'supplied by',
            15,
          )}state`}
        </text>
        {rows.slice(start, start + room).map((r, i) => {
          const at = start + i === pr;
          const st = pkgState(m, r, v.adopted);
          return (
            <text key={r.key}>
              <span fg={t.select}>{at ? '❯ ' : '  '}</span>
              {at ? <strong fg={t.select}>{fit(r.name, nameW)}</strong> : <span fg={t.text}>{fit(r.name, nameW)}</span>}
              <span fg={t.muted}>{fit(TARGET_LABEL[r.target], 15)}</span>
              <span fg={t.muted}>{fit(r.installed ?? '–', 11)}</span>
              <span fg={r.state === 'outdated' ? t.good : t.muted}>{fit(r.state === 'unavailable' ? '?' : r.latest, 11)}</span>
              <span fg={t.info}>{fit(r.pin ? `≤ ${r.pin}` : '', 7)}</span>
              <span fg={r.from === v.def.name ? t.muted : t.info}>{fit(r.from, 15)}</span>
              <span fg={t[st.tone]}>{fit(st.text, 16)}</span>
            </text>
          );
        })}
      </box>
      <box height={detailH + 1} border={['top']} borderColor={t.muted} flexDirection="column">
        {cur ? (
          <>
            <text>
              <strong fg={t.text}>{cur.name}</strong>
              <span fg={t.muted}>{`  ${TARGET_LABEL[cur.target]}, supplied by ${cur.from}`}</span>
            </text>
            <text fg={t.muted}>
              {fit(
                `${cur.byMacup ? `macup installed it for ${v.def.name}` : 'macup did not install it'}${
                  cur.claims.length ? `, also claimed by ${cur.claims.join(', ')}` : ', no other claim'
                }`,
                w,
              )}
            </text>
            <text fg={t.muted}>{`${rows.length} of ${v.rows.length} packages shown`}</text>
          </>
        ) : (
          <text fg={t.muted}>{'no package'}</text>
        )}
      </box>
    </box>
  );
}
