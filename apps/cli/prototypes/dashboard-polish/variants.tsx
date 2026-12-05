// PROTOTYPE, throw away. Three layouts that disagree about structure:
//   A  Cards and top tabs: the brief as written, a tab bar on top and stacked cards.
//   B  Sidebar: the backends move to a list card on the left, like k9s and lazygit.
//   C  Overview and split: summary tiles on top, the table and a full detail card side by side.

import type { Pkg } from './data';
import type { Actions, Model } from './parts';
import { Button, Card, Detail, Hints, Segmented, TABS, Table, countFor, failedFor, fit, outdatedFor, tabWindow } from './parts';

const HINTS: [string, string][] = [
  ['1-9', 'Backend'],
  ['↑↓', 'Move'],
  ['a', 'Section'],
  ['t', 'Track'],
  ['u', 'Update'],
  ['/', 'Filter'],
  ['D', 'Doctor'],
  ['I', 'System'],
  ['?', 'Help'],
  ['q', 'Quit'],
];

function Brand({ m }: { m: Model }) {
  return (
    <text flexShrink={0}>
      <strong fg={m.t.accent}>macup</strong>
      <span fg={m.t.muted}>{'  '}</span>
    </text>
  );
}

function Buttons({ m, a }: { m: Model; a: Actions }) {
  return (
    <box flexDirection="row" gap={1} height={1} flexShrink={0}>
      <Button m={m} label="Doctor" k="D" onClick={() => a.open('doctor')} />
      <Button m={m} label="System" k="I" onClick={() => a.open('system')} />
    </box>
  );
}

// ---------- A: cards and top tabs ----------

function Overflow({ m, n, dir, onClick }: { m: Model; n: number; dir: '‹' | '›'; onClick: () => void }) {
  if (!n) return null;
  return (
    <box height={1} onMouseDown={onClick} flexShrink={0}>
      <text>
        <strong fg={m.t.accent}>{dir === '‹' ? `‹${n} ` : ` ${n}›`}</strong>
      </text>
    </box>
  );
}

function TabBar({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const t = m.t;
  const compact = m.width < 130;
  const widths = TABS.map((tab, i) => {
    const out = outdatedFor(all, i);
    return 1 + String(i + 1).length + tab.label.length + 2 + ((!compact || i === m.tab) && out ? String(out).length + 2 : 0) + (failedFor(all, i) ? 2 : 0) + 1;
  });
  const [start, end] = tabWindow(widths, m.tab, m.width - 2 - 7 - 24);
  return (
    <box flexDirection="row" height={1} gap={1}>
      <Overflow m={m} n={start} dir="‹" onClick={() => a.setTab(start - 1)} />
      {TABS.map((tab, i) => {
        if (i < start || i >= end) return null;
        const on = i === m.tab;
        const out = outdatedFor(all, i);
        const bad = failedFor(all, i);
        return (
          <box key={tab.id} height={1} onMouseDown={() => a.setTab(i)}>
            <text>
              <span fg={on ? (t.onFill ?? t.onAccent) : t.faint} bg={on ? (t.fill ?? t.accent) : undefined}>{` ${i + 1}`}</span>
              <strong fg={on ? (t.onFill ?? t.onAccent) : t.muted} bg={on ? (t.fill ?? t.accent) : undefined}>{` ${tab.label} `}</strong>
              {!compact || on ? (
                out ? (
                  <span fg={on ? (t.onFill ?? t.onAccent) : t.warn} bg={on ? (t.fill ?? t.accent) : undefined}>{`↑${out} `}</span>
                ) : null
              ) : null}
              {bad ? <span fg={on ? (t.onFill ?? t.onAccent) : t.bad} bg={on ? (t.fill ?? t.accent) : undefined}>{'✖ '}</span> : null}
            </text>
          </box>
        );
      })}
      <Overflow m={m} n={TABS.length - end} dir="›" onClick={() => a.setTab(end)} />
    </box>
  );
}

export function VariantA({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const tableH = m.height - 13;
  return (
    <box flexDirection="column" width={m.width} height={m.height - 1} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" height={1} justifyContent="space-between">
        <box flexDirection="row">
          <Brand m={m} />
          <TabBar m={m} a={a} all={all} />
        </box>
        <Buttons m={m} a={a} />
      </box>
      <box height={1} />
      <Card m={m} title={TABS[m.tab].id === 'all' ? 'Packages in every backend' : `${TABS[m.tab].label} packages`} focus flexGrow={1}>
        <box flexDirection="row" height={1} justifyContent="space-between">
          <Segmented m={m} a={a} all={all} />
          <text fg={m.t.muted}>{`${m.cursor + 1} of ${m.rows.length}`}</text>
        </box>
        <box height={1} />
        <Table m={m} a={a} height={tableH} width={m.width - 6} showBackend={TABS[m.tab].id === 'all'} />
      </Card>
      <Card m={m} title="Selected" height={4}>
        <Detail m={m} />
      </Card>
      <box height={1} paddingLeft={1}>
        <Hints m={m} items={HINTS} />
      </box>
    </box>
  );
}

// ---------- B: sidebar ----------

export function VariantB({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const t = m.t;
  const side = 26;
  const tableH = m.height - 12;
  const outdated = all.filter((p) => p.tracked && p.state === 'outdated').length;
  return (
    <box flexDirection="column" width={m.width} height={m.height - 1} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" height={1} justifyContent="space-between">
        <text>
          <strong fg={t.accent}>macup</strong>
          <span fg={t.muted}>{'   '}</span>
          <span fg={t.warn}>{`↑ ${outdated} outdated`}</span>
          <span fg={t.muted}>{'   '}</span>
          <span fg={t.bad}>{'✖ 1 failed'}</span>
          <span fg={t.muted}>{`   ${all.filter((p) => p.tracked).length} tracked`}</span>
        </text>
        <Buttons m={m} a={a} />
      </box>
      <box height={1} />
      <box flexDirection="row" flexGrow={1} gap={1}>
        <Card m={m} title="Backends" width={side}>
          {TABS.map((tab, i) => {
            const on = i === m.tab;
            const n = countFor(all, i, 'tracked');
            const out = outdatedFor(all, i);
            const bad = failedFor(all, i);
            return (
              <box key={tab.id} height={1} backgroundColor={on ? t.cursor : undefined} onMouseDown={() => a.setTab(i)}>
                <text bg={on ? t.cursor : undefined}>
                  <span fg={on ? t.accent : t.faint}>{on ? '▌' : ' '}</span>
                  <span fg={t.faint}>{`${i + 1} `}</span>
                  <span fg={on ? t.text : t.muted}>{fit(tab.label, 11)}</span>
                  <span fg={bad ? t.bad : out ? t.warn : t.faint}>{fit(bad ? '✖' : out ? `↑${out}` : '', 4)}</span>
                  <span fg={t.muted}>{String(n).padStart(4)}</span>
                </text>
              </box>
            );
          })}
          <box height={1} />
          <text fg={t.faint}>{'─'.repeat(side - 4)}</text>
          <text fg={t.muted}>Bundles</text>
          <text>
            <span fg={t.faint}>{'  '}</span>
            <span fg={t.muted}>{fit('base', 10)}</span>
            <span fg={t.good}>{'✔ in step'}</span>
          </text>
          <text>
            <span fg={t.faint}>{'  '}</span>
            <span fg={t.muted}>{fit('web', 10)}</span>
            <span fg={t.warn}>{'! dangling'}</span>
          </text>
        </Card>
        <box flexDirection="column" flexGrow={1}>
          <Card m={m} title={`${TABS[m.tab].label}`} focus flexGrow={1}>
            <Segmented m={m} a={a} all={all} />
            <box height={1} />
            <Table m={m} a={a} height={tableH} width={m.width - side - 7} showBackend={TABS[m.tab].id === 'all'} />
          </Card>
          <Card m={m} title="Selected" height={4}>
            <Detail m={m} />
          </Card>
        </box>
      </box>
      <box height={1} paddingLeft={1}>
        <Hints m={m} items={HINTS} />
      </box>
    </box>
  );
}

// ---------- C: overview and split ----------

function Tile({ m, label, value, fg, onClick }: { m: Model; label: string; value: string; fg: string; onClick?: () => void }) {
  return (
    <box border borderStyle="rounded" borderColor={m.t.border} paddingLeft={1} paddingRight={1} flexGrow={1} height={4} flexDirection="column" onMouseDown={onClick}>
      <text fg={m.t.muted}>{label}</text>
      <text>
        <strong fg={fg}>{value}</strong>
      </text>
    </box>
  );
}

export function VariantC({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const t = m.t;
  const p = m.rows[m.cursor];
  const leftW = Math.floor((m.width - 3) * 0.62);
  const tableH = m.height - 15;
  const outdated = all.filter((x) => x.tracked && x.state === 'outdated').length;
  const cw = tabWindow(TABS.map((tab, i) => String(i + 1).length + tab.label.length + 4), m.tab, m.width - 2 - 7 - 24);
  return (
    <box flexDirection="column" width={m.width} height={m.height - 1} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" height={1} justifyContent="space-between">
        <box flexDirection="row">
          <Brand m={m} />
          <Overflow m={m} n={cw[0]} dir="‹" onClick={() => a.setTab(cw[0] - 1)} />
          {TABS.map((tab, i) => i < cw[0] || i >= cw[1] ? null : (
            <box key={tab.id} height={1} onMouseDown={() => a.setTab(i)}>
              <text>
                <span fg={t.faint}>{` ${i + 1}`}</span>
                {i === m.tab ? <u fg={t.accent}>{` ${tab.label} `}</u> : <span fg={t.muted}>{` ${tab.label} `}</span>}
                <span>{' '}</span>
              </text>
            </box>
          ))}
          <Overflow m={m} n={TABS.length - cw[1]} dir="›" onClick={() => a.setTab(cw[1])} />
        </box>
        <Buttons m={m} a={a} />
      </box>
      <box height={1} />
      <box flexDirection="row" gap={1} height={4}>
        <Tile m={m} label="Outdated" value={`↑ ${outdated}`} fg={t.warn} onClick={() => a.setSection('tracked')} />
        <Tile m={m} label="Failed" value="✖ 1  pnpm" fg={t.bad} onClick={() => a.setTab(3)} />
        <Tile m={m} label="Tracked" value={`${all.filter((x) => x.tracked).length} of ${all.length} installed`} fg={t.text} onClick={() => a.setSection('all')} />
        <Tile m={m} label="Doctor" value="! 2 warnings" fg={t.warn} onClick={() => a.open('doctor')} />
      </box>
      <box flexDirection="row" flexGrow={1} gap={1}>
        <Card m={m} title={TABS[m.tab].label} focus width={leftW}>
          <Segmented m={m} a={a} all={all} />
          <box height={1} />
          <Table m={m} a={a} height={tableH} width={leftW - 4} showBackend={false} />
        </Card>
        <Card m={m} title="Selected" flexGrow={1}>
          {p ? (
            <box flexDirection="column">
              <text>
                <strong fg={t.text}>{p.name}</strong>
              </text>
              <text fg={t.muted}>{`${p.backend} ${p.kind}`}</text>
              <text> </text>
              <text>
                <span fg={t.muted}>{fit('Installed', 11)}</span>
                <span fg={t.text}>{p.installed || '-'}</span>
              </text>
              <text>
                <span fg={t.muted}>{fit('Latest', 11)}</span>
                <span fg={p.state === 'outdated' ? t.warn : t.text}>{p.latest || '-'}</span>
              </text>
              <text>
                <span fg={t.muted}>{fit('Pin', 11)}</span>
                <span fg={t.info}>{p.pin || 'None'}</span>
              </text>
              <text>
                <span fg={t.muted}>{fit('Tracked', 11)}</span>
                <span fg={p.tracked ? t.good : t.muted}>{p.tracked ? 'Yes, in the applist' : 'No'}</span>
              </text>
              <text> </text>
              <text fg={t.muted}>Actions</text>
              <Hints m={m} items={p.tracked ? [['u', 'Update'], ['p', 'Pin'], ['x', 'Untrack']] : [['t', 'Track'], ['u', 'Update']]} />
            </box>
          ) : null}
        </Card>
      </box>
      <box height={1} paddingLeft={1}>
        <Hints m={m} items={HINTS} />
      </box>
    </box>
  );
}

export const VARIANTS = [
  { key: 'A', name: 'Cards and top tabs', C: VariantA, chrome: 14 },
  { key: 'B', name: 'Sidebar', C: VariantB, chrome: 13 },
  { key: 'C', name: 'Overview and split', C: VariantC, chrome: 16 },
];
