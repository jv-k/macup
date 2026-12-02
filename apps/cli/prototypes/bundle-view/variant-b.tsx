// PROTOTYPE, throw away. Variant B: one tree. A bundle opens to show its
// parents as nested bundles, and each package sits below the bundle that
// supplies it. The primary object is the inheritance.

import { useKeyboard } from '@opentui/react';
import { useState } from 'react';
import type { Def, Row, View } from './bundles';
import { TARGET_LABEL, byName, view } from './bundles';
import type { VariantProps } from './parts';
import { BundleState, fit, pkgState, sourceOf, versionOf, views } from './parts';

export const nameB = 'Inheritance tree';
export const keysB: [string, string][] = [
  ['↑↓', 'move'],
  ['enter', 'open or close'],
  ['i', 'install'],
  ['u', 'update'],
  ['x', 'back-out'],
];

type Node =
  | { kind: 'bundle'; path: string; depth: number; top: View; def: Def; own: Row[]; repeat: boolean; rail: string }
  | { kind: 'pkg'; path: string; depth: number; top: View; row: Row; rail: string };

function nodesFor(top: View, open: Set<string>): Node[] {
  const out: Node[] = [];
  const listed = new Set<string>();
  // `branch` draws the node's own line; `rail` is the prefix of its children.
  const walk = (def: Def, path: string, depth: number, branch: string, rail: string) => {
    const repeat = depth > 0 && listed.has(def.id);
    listed.add(def.id);
    const own = top.rows.filter((r) => r.from === def.name);
    out.push({ kind: 'bundle', path, depth, top, def, own, repeat, rail: branch });
    if (repeat || !open.has(path)) return;
    const kids = def.extends.length + own.length;
    let n = 0;
    const lines = () => {
      const last = ++n === kids;
      return [`${rail}${last ? '└─ ' : '├─ '}`, `${rail}${last ? '   ' : '│  '}`];
    };
    for (const parent of def.extends) {
      const [b, deeper] = lines();
      walk(byName(parent), `${path}/${parent}`, depth + 1, b, deeper);
    }
    for (const row of own) {
      const [b] = lines();
      out.push({ kind: 'pkg', path: `${path}#${row.key}`, depth: depth + 1, top, row, rail: b });
    }
  };
  walk(top.def, top.def.id, 0, '', '');
  return out;
}

export function VariantB({ m, a, w, h }: VariantProps) {
  const t = m.theme;
  const all = views(m);
  const [open, setOpen] = useState<Set<string>>(new Set(['frontend-dev', 'frontend-dev/dev-tools']));
  const [row, setRow] = useState(3);
  const nodes = all.flatMap((v) => nodesFor(v, open));
  const r = Math.min(row, nodes.length - 1);
  const cur = nodes[r];

  useKeyboard((key) => {
    if (m.modal) return;
    const s = key.sequence;
    if (key.name === 'down' || s === 'j') return setRow(Math.min(nodes.length - 1, r + 1));
    if (key.name === 'up' || s === 'k') return setRow(Math.max(0, r - 1));
    const toggle = key.name === 'return' || key.name === 'space' || key.name === 'right' || key.name === 'left' || s === 'l' || s === 'h';
    if (toggle && cur.kind === 'bundle' && !cur.repeat)
      return setOpen((o) => {
        const n = new Set(o);
        n.has(cur.path) ? n.delete(cur.path) : n.add(cur.path);
        return n;
      });
    if (s === 'i') return a.install(cur.top.def);
    if (s === 'u') return a.update(cur.top.def);
    if (s === 'x') return a.uninstall(cur.top.def);
  });

  const detailH = 3;
  const room = Math.max(1, h - detailH - 1);
  const start = Math.max(0, Math.min(nodes.length - room, r - room + 2));
  const nameW = Math.max(18, Math.min(30, w - 72));

  return (
    <box flexDirection="column" width={w} height={h}>
      <box flexDirection="column" height={room}>
        {nodes.slice(start, start + room).map((n, i) => {
          const at = start + i === r;
          const lead = <span fg={t.select}>{at ? '❯ ' : '  '}</span>;
          const rail = <span fg={t.muted}>{n.rail}</span>;
          if (n.kind === 'pkg') {
            const st = pkgState(m, n.row, n.top.adopted);
            const used = n.rail.length + 2;
            return (
              <text key={n.path}>
                {lead}
                {rail}
                <span fg={at ? t.select : t.text}>{fit(n.row.name, nameW + 12 - used)}</span>
                <span fg={t.muted}>{fit(TARGET_LABEL[n.row.target], 15)}</span>
                <span fg={n.row.state === 'outdated' ? t.good : t.muted}>{fit(versionOf(n.row), 20)}</span>
                <span fg={t.info}>{fit(n.row.pin ? `≤ ${n.row.pin}` : '', 7)}</span>
                <span fg={t[st.tone]}>{fit(st.text, 16)}</span>
              </text>
            );
          }
          const isTop = n.depth === 0;
          const v = isTop ? n.top : view(m.world, n.def);
          const arrow = n.repeat ? '·' : open.has(n.path) ? '▾' : '▸';
          const label = `${arrow} ${isTop ? '' : 'extends '}${n.def.name}`;
          const used = n.rail.length + 2;
          return (
            <text key={n.path}>
              {lead}
              {rail}
              {isTop ? (
                <strong fg={at ? t.select : v.shadowed ? t.muted : t.text}>{fit(label, nameW + 12 - used)}</strong>
              ) : (
                <span fg={at ? t.select : t.info}>{fit(label, nameW + 12 - used)}</span>
              )}
              {n.repeat ? (
                <span fg={t.muted}>{'listed above: its packages are counted one time'}</span>
              ) : isTop ? (
                <>
                  <span fg={t.muted}>{fit(sourceOf(n.def), 15)}</span>
                  <span fg={t.muted}>{fit(`${v.rows.length} packages`, 20)}</span>
                  <span>{fit('', 7)}</span>
                  <BundleState m={m} v={v} width={24} />
                </>
              ) : (
                <span fg={t.muted}>{`supplies ${n.own.length} of ${n.top.rows.length}`}</span>
              )}
            </text>
          );
        })}
      </box>
      <box height={detailH + 1} border={['top']} borderColor={t.muted} flexDirection="column">
        {cur.kind === 'pkg' ? (
          <>
            <text>
              <strong fg={t.text}>{cur.row.name}</strong>
              <span fg={t.muted}>{`  ${TARGET_LABEL[cur.row.target]}, in ${cur.top.def.name}, supplied by ${cur.row.from}`}</span>
            </text>
            <text fg={t.muted}>
              {fit(
                `${cur.row.byMacup ? `macup installed it for ${cur.top.def.name}` : 'macup did not install it'}${
                  cur.row.claims.length ? `, also claimed by ${cur.row.claims.join(', ')}` : ', no other claim'
                }${cur.row.pin ? `, pinned ≤ ${cur.row.pin}` : ''}`,
                w,
              )}
            </text>
          </>
        ) : (
          <>
            <text>
              <strong fg={t.text}>{cur.def.name}</strong>
              <span fg={t.muted}>{`  ${cur.def.description}`}</span>
            </text>
            <text fg={t.muted}>{fit(`${cur.def.source}: ${cur.def.where}`, w)}</text>
            {cur.depth === 0 && cur.top.shadowed ? (
              <text fg={t.warn}>{fit(`! shadowed by ${cur.def.shadowedBy}`, w)}</text>
            ) : cur.depth === 0 && cur.top.moved ? (
              <text fg={t.warn}>
                {fit(
                  `! moved: +${cur.top.moved.added.join(', +')}  −${cur.top.moved.removed.join(', −')}${
                    cur.top.surplus.length ? `   surplus: ${cur.top.surplus.join(', ')}` : ''
                  }`,
                  w,
                )}
              </text>
            ) : null}
          </>
        )}
      </box>
    </box>
  );
}
