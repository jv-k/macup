// PROTOTYPE, throw away. Layout C: a tab per backend across the top, one
// full-width table, a detail strip for the package at the cursor, and the
// activity as a one-line ticker that opens into a drawer.

import { useKeyboard } from '@opentui/react';
import { useEffect, useState } from 'react';
import type { BackendId } from './data';
import { BACKENDS } from './data';
import type { Actions, Model } from './ui';
import {
  ActivityLine,
  ActivityPane,
  ColumnHeads,
  DoctorLines,
  FilterOrKeys,
  Header,
  PkgRow,
  colsFor,
  doctorCounts,
  matches,
  outdatedIn,
  pill,
  spin,
  stateOf,
} from './ui';

type Tab = 'all' | BackendId | 'doctor';
const TABS: Tab[] = ['all', ...BACKENDS.map((b) => b.id), 'doctor'];

export const nameC = 'Tabs per backend';

export function VariantC({ m, a, chrome }: { m: Model; a: Actions; chrome: number }) {
  const t = m.theme;
  const [tab, setTab] = useState(0);
  const [row, setRow] = useState(0);
  const sel = TABS[tab];
  const list = sel === 'doctor' ? [] : m.pkgs.filter((p) => (sel === 'all' || p.backend === sel) && matches(p, m.filter));
  const allOutdated = m.pkgs.filter((p) => p.currency === 'outdated' && !p.skipped);
  const r = Math.min(row, Math.max(0, list.length - 1));
  const current = list[r];

  // Follow the package being updated: scroll to it, on the ALL tab when the
  // open tab does not hold it.
  const running = Object.keys(m.run).find((k) => m.run[k] === 'running');
  const runningAt = list.findIndex((p) => p.key === running);
  useEffect(() => {
    if (!running) return;
    if (runningAt >= 0) setRow(runningAt);
    else if (tab !== 0) setTab(0);
  }, [running, runningAt, tab]);

  useKeyboard((key) => {
    if (m.filtering) return;
    const s = key.sequence;
    const next = key.name === 'right' || s === 'l' || (key.name === 'tab' && !key.shift);
    const prev = key.name === 'left' || s === 'h' || (key.name === 'tab' && key.shift);
    if (next || prev) {
      setRow(0);
      return setTab((i) => (i + (next ? 1 : -1) + TABS.length) % TABS.length);
    }
    if (key.name === 'down' || s === 'j') return setRow(Math.min(list.length - 1, r + 1));
    if (key.name === 'up' || s === 'k') return setRow(Math.max(0, r - 1));
    if (sel === 'doctor') return;
    if (key.name === 'space' && current) return a.toggleMark(current.key);
    if (s === 'u') {
      if (m.marked.size) return a.update([...m.marked]);
      if (current) return a.update([current.key]);
    }
    if (s === 'U') return a.update((sel === 'all' ? allOutdated : outdatedIn(m, sel)).map((p) => p.key));
    if (s === 't' && current) return a.untrack(current.key);
  });

  const { warn, error } = doctorCounts();
  const drawer = m.activityTall;
  const activityH = drawer ? Math.floor(m.height / 2) : 1;
  const detailH = sel === 'doctor' ? 0 : 3;
  const bodyH = m.height - chrome - 2 - detailH - activityH;
  const cols = colsFor(m.width - 4, { subtype: sel === 'brew', backend: sel === 'all' });
  const room = Math.max(1, bodyH - 3);
  const start = Math.max(0, r - room + 1);
  const last = m.activity[m.activity.length - 1];

  return (
    <box flexDirection="column" width="100%" height="100%">
      <Header m={m} />
      <box height={1} />
      <box height={1} flexDirection="row" paddingLeft={1}>
        <text>
          {TABS.map((id, i) => {
            const on = i === tab;
            let badge = '';
            if (id === 'doctor') badge = ` !${warn} ✖${error}`;
            else if (id === 'all') badge = allOutdated.length ? ` ↑${allOutdated.length}` : ' ✔';
            else {
              const probe = m.probe[id];
              const n = outdatedIn(m, id).length;
              badge = probe === 'checking' ? ` ${spin(m)}` : probe === 'unavailable' ? ' n/a' : n ? ` ↑${n}` : ' ✔';
            }
            return on ? (
              <span key={id}>
                {pill(t, `${id}${badge}`, 'select')}
                <span fg={t.muted}>{'  '}</span>
              </span>
            ) : (
              <span key={id} fg={id !== 'doctor' && id !== 'all' && m.probe[id] === 'unavailable' ? t.muted : t.text}>
                {` ${id.toUpperCase()}`}
                <span fg={badge.includes('↑') ? t.accent : badge.includes('✖') ? t.bad : t.muted}>{badge}</span>
                {'  '}
              </span>
            );
          })}
        </text>
      </box>
      <box height={bodyH} border={['top']} borderColor={t.select} flexDirection="column" paddingLeft={1} paddingTop={0}>
        {sel === 'doctor' ? (
          <DoctorLines m={m} width={m.width - 4} />
        ) : sel !== 'all' && m.probe[sel] === 'unavailable' ? (
          <text fg={t.warn}>{'! pip is not on PATH, so macup skips this backend. See the doctor tab.'}</text>
        ) : (
          <>
            <ColumnHeads m={m} cols={cols} />
            {list.slice(start, start + room).map((p, i) => (
              <PkgRow key={p.key} m={m} p={p} cols={cols} cursor={start + i === r} />
            ))}
            {list.length === 0 ? <text fg={t.muted}>{'  no package matches the filter'}</text> : null}
          </>
        )}
      </box>
      {detailH ? (
        <box height={detailH} border={['top']} borderColor={t.muted} paddingLeft={1} flexDirection="column">
          {current ? (
            <>
              <text>
                <strong fg={t.text}>{current.name}</strong>
                <span fg={t.muted}>{`  ${current.installed}`}</span>
                {current.currency === 'outdated' ? <span fg={t.good}>{` → ${current.latest}`}</span> : null}
                <span fg={t.muted}>{'   '}</span>
                <span fg={stateOf(m, current).fg}>{stateOf(m, current).text}</span>
              </text>
              <text fg={t.muted}>
                {`${current.backend}${current.subtype ? ` ${current.subtype}` : ''}, tracked in applist.yaml${
                  current.pin ? `, pinned ≤ ${current.pin}` : ''
                }${current.skipped ? ', skipped by skip list' : ''}${current.elevates ? ', needs root (sudo)' : ''}`}
              </text>
            </>
          ) : (
            <text fg={t.muted}>{'nothing selected'}</text>
          )}
        </box>
      ) : null}
      {drawer ? (
        <ActivityPane m={m} height={activityH} width={m.width} title="activity (a closes)" />
      ) : (
        <box height={1} paddingLeft={1}>
          {last ? <ActivityLine m={m} line={last} width={m.width - 4} /> : <text> </text>}
        </box>
      )}
      <FilterOrKeys
        m={m}
        items={[
          ['tab', 'backend'],
          ['↑↓', 'move'],
          ['space', 'mark'],
          ['u', 'update'],
          ['U', 'update tab'],
          ['t', 'untrack'],
          ['/', 'filter'],
          ['r', 'recheck'],
          ['a', 'activity'],
          ['PgUp/PgDn', 'scroll'],
        ]}
      />
    </box>
  );
}
