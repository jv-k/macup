// PROTOTYPE, throw away. Variant A: two panes. The bundle list is on the left
// and the resolved packages of the bundle at the cursor are on the right,
// grouped by bundle target. The primary object is the bundle.

import { useKeyboard } from '@opentui/react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { TARGETS, TARGET_LABEL, ancestors } from './bundles';
import type { VariantProps } from './parts';
import { BundleState, fit, pkgState, versionOf, views } from './parts';

export const nameA = 'List and packages';
export const keysA: [string, string][] = [
  ['↑↓', 'move'],
  ['←→', 'pane'],
  ['i', 'install'],
  ['u', 'update'],
  ['x', 'back-out'],
];

export function VariantA({ m, a, w, h }: VariantProps) {
  const t = m.theme;
  const all = views(m);
  const [row, setRow] = useState(3);
  const [pane, setPane] = useState<'list' | 'pkgs'>('list');
  const [prow, setProw] = useState(0);
  const v = all[Math.min(row, all.length - 1)];

  useKeyboard((key) => {
    if (m.modal) return;
    const s = key.sequence;
    if (key.name === 'right' || s === 'l' || key.name === 'return') return setPane('pkgs');
    if (key.name === 'left' || s === 'h' || key.name === 'escape') return setPane('list');
    const d = key.name === 'down' || s === 'j' ? 1 : key.name === 'up' || s === 'k' ? -1 : 0;
    if (d && pane === 'list') {
      setProw(0);
      return setRow((r) => Math.max(0, Math.min(all.length - 1, r + d)));
    }
    if (d) return setProw((r) => Math.max(0, Math.min(v.rows.length - 1, r + d)));
    if (s === 'i') return a.install(v.def);
    if (s === 'u') return a.update(v.def);
    if (s === 'x') return a.uninstall(v.def);
  });

  const leftW = Math.max(30, Math.min(44, Math.floor(w * 0.36)));
  const rightW = w - leftW - 3;
  const chain = ancestors(v.def);

  // The right pane as flat lines, so that the cursor line can stay in view.
  const lines: ReactNode[] = [];
  let cursorLine = 0;
  lines.push(
    <text key="h1">
      <strong fg={t.text}>{v.def.name}</strong>
      <span fg={t.muted}>{`  ${v.def.description}`}</span>
    </text>,
    <text key="h2">
      <span fg={t.muted}>{fit(`${v.def.source}: ${v.def.where}`, rightW)}</span>
    </text>,
    <text key="h3">
      <span fg={t.muted}>{'extends '}</span>
      <span fg={chain.length ? t.info : t.muted}>{chain.length ? chain.join(' → ') : 'nothing'}</span>
      <span fg={t.muted}>{`   ${v.rows.length} packages`}</span>
    </text>,
  );
  if (v.shadowed) lines.push(<text key="sh" fg={t.warn}>{fit(`! shadowed by ${v.def.shadowedBy}`, rightW)}</text>);
  if (v.moved)
    lines.push(
      <text key="mv" fg={t.warn}>
        {fit(`! moved: +${v.moved.added.join(', +')}  −${v.moved.removed.join(', −')}`, rightW)}
      </text>,
    );
  if (v.surplus.length) lines.push(<text key="su" fg={t.muted}>{fit(`  ↳ surplus: ${v.surplus.join(', ')}`, rightW)}</text>);
  const nameW = Math.max(14, Math.min(26, rightW - 54));
  let i = 0;
  for (const target of TARGETS) {
    const rows = v.rows.filter((r) => r.target === target);
    if (!rows.length) continue;
    lines.push(<text key={`g-${target}`}> </text>);
    lines.push(
      <text key={`t-${target}`}>
        <span fg={t.section}>{TARGET_LABEL[target]}</span>
        <span fg={t.muted}>{`  ${rows.filter((r) => r.installed).length}/${rows.length}`}</span>
      </text>,
    );
    for (const r of rows) {
      const at = pane === 'pkgs' && i === prow;
      if (at) cursorLine = lines.length;
      const st = pkgState(m, r, v.adopted);
      lines.push(
        <text key={r.key}>
          <span fg={t.select}>{at ? '❯ ' : '  '}</span>
          <span fg={at ? t.select : t.text}>{fit(r.name, nameW)}</span>
          <span fg={r.state === 'outdated' ? t.good : t.muted}>{fit(versionOf(r), 20)}</span>
          <span fg={t[st.tone]}>{fit(st.text, 16)}</span>
          <span fg={t.info}>{fit(r.pin ? `≤ ${r.pin}` : '', 7)}</span>
          <span fg={t.muted}>{fit(r.from === v.def.name ? '' : `from ${r.from}`, Math.max(0, rightW - nameW - 45))}</span>
        </text>,
      );
      i++;
    }
  }
  const start = Math.max(0, Math.min(lines.length - h, cursorLine - h + 2));

  return (
    <box flexDirection="row" width={w} height={h}>
      <box flexDirection="column" width={leftW} height={h}>
        {all.map((b, n) => {
          const at = n === row;
          return (
            <text key={b.def.id}>
              <span fg={t.select}>{at ? (pane === 'list' ? '❯ ' : '› ') : '  '}</span>
              {at && pane === 'list' ? (
                <strong fg={t.select}>{fit(b.def.name, 15)}</strong>
              ) : (
                <span fg={b.shadowed ? t.muted : t.text}>{fit(b.def.name, 15)}</span>
              )}
              <BundleState m={m} v={b} width={leftW - 18} />
            </text>
          );
        })}
      </box>
      <box flexDirection="column" width={rightW + 2} height={h} border={['left']} borderColor={pane === 'pkgs' ? t.select : t.muted} paddingLeft={1}>
        {lines.slice(start, start + h)}
      </box>
    </box>
  );
}
