// PROTOTYPE, throw away. Three layouts that disagree about structure:
//   A  Cards and top tabs: the brief as written, a tab bar on top and stacked cards.
//   B  Sidebar: the backends move to a list card on the left, like k9s and lazygit.
//   C  Overview and split: summary tiles on top, the table and a full detail card side by side.

import type { Pkg } from './data';
import type { Actions, Model } from './parts';
import { infoFor } from './info';
import { Button, Card, Detail, Hints, Segmented, TABS, Table, countFor, failedFor, fit, outdatedFor, tabWindow } from './parts';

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
      <Button m={m} label="Doctor" onClick={() => a.open('doctor')} />
      <Button m={m} label="System" onClick={() => a.open('system')} />
      <Button m={m} label="Help" onClick={() => a.open('help')} />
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
    return tab.label.length + 2 + ((!compact || i === m.tab) && out ? String(out).length + 2 : 0) + (failedFor(all, i) ? 2 : 0) + 1;
  });
  const [start, end] = tabWindow(widths, m.tab, m.width - 2 - 7 - 27);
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
      <Hints m={m} />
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
                  <span fg={on ? t.text : t.muted}>{` ${fit(tab.label, 12)}`}</span>
                  <span fg={bad ? t.bad : out ? t.warn : t.faint}>{fit(bad ? '✖' : out ? `↑${out}` : '', 4)}</span>
                  <span fg={t.muted}>{String(n).padStart(4)}</span>
                </text>
              </box>
            );
          })}
          <box height={1} />
          <text fg={t.faint}>{'─'.repeat(side - 4)}</text>
          <text fg={t.muted}>BUNDLES</text>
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
      <Hints m={m} />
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
  const cw = tabWindow(TABS.map((tab) => tab.label.length + 3), m.tab, m.width - 2 - 7 - 27);
  return (
    <box flexDirection="column" width={m.width} height={m.height - 1} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" height={1} justifyContent="space-between">
        <box flexDirection="row">
          <Brand m={m} />
          <Overflow m={m} n={cw[0]} dir="‹" onClick={() => a.setTab(cw[0] - 1)} />
          {TABS.map((tab, i) => i < cw[0] || i >= cw[1] ? null : (
            <box key={tab.id} height={1} onMouseDown={() => a.setTab(i)}>
              <text>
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
            </box>
          ) : null}
        </Card>
      </box>
      <Hints m={m} />
    </box>
  );
}

// ---------- D: the owner's pick ----------
// A's cards, C's underlined tab bar, and an optional Info sidebar on the right
// that runs the backend's info command for the selected row.

function InfoPane({ m, w }: { m: Model; w: number }) {
  const t = m.t;
  const p = m.rows[m.cursor];
  if (!p) return <text fg={t.muted}>Nothing is selected.</text>;
  const info = infoFor(p);
  const loading = m.infoTicks < 6;
  return (
    <box flexDirection="column">
      <text>
        <span fg={t.border}>{'$ '}</span>
        <span fg={t.muted}>{fit(info.command, w - 2)}</span>
      </text>
      <text> </text>
      {loading ? (
        <text>
          <span fg={t.accent}>{`${'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[m.tick % 10]} `}</span>
          <span fg={t.muted}>Running</span>
        </text>
      ) : (
        info.lines.map((l, i) => (
          <text key={i} fg={l.startsWith('==>') ? t.accent : i === 0 ? t.text : t.muted}>
            {fit(l, w)}
          </text>
        ))
      )}
    </box>
  );
}

export function VariantD({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const t = m.t;
  const tableH = m.height - 13;
  const side = Math.min(48, Math.max(36, Math.floor(m.width * 0.34)));
  const mainW = m.width - 2 - (m.info ? side + 1 : 0);
  const cw = tabWindow(TABS.map((tab, i) => tab.label.length + 3 + (outdatedFor(all, i) ? String(outdatedFor(all, i)).length + 2 : 0)), m.tab, m.width - 2 - 7 - 31);
  return (
    <box flexDirection="column" width={m.width} height={m.height - 1} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" height={1} justifyContent="space-between">
        <box flexDirection="row">
          <Brand m={m} />
          <Overflow m={m} n={cw[0]} dir="‹" onClick={() => a.setTab(cw[0] - 1)} />
          {TABS.map((tab, i) => {
            if (i < cw[0] || i >= cw[1]) return null;
            const on = i === m.tab;
            const out = outdatedFor(all, i);
            const bad = failedFor(all, i);
            return (
              <box key={tab.id} height={1} onMouseDown={() => a.setTab(i)}>
                <text>
                  {on ? <u fg={t.accent}>{` ${tab.label} `}</u> : <span fg={t.muted}>{` ${tab.label} `}</span>}
                  {out ? <span fg={t.warn}>{`↑${out}`}</span> : null}
                  {bad ? <span fg={t.bad}>{'✖'}</span> : null}
                  <span>{' '}</span>
                </text>
              </box>
            );
          })}
          <Overflow m={m} n={TABS.length - cw[1]} dir="›" onClick={() => a.setTab(cw[1])} />
        </box>
        <box flexDirection="row" gap={1} height={1} flexShrink={0}>
          <box height={1} onMouseDown={() => a.toggleInfo()}>
            <text>
              <span fg={m.info ? t.onAccent : t.text} bg={m.info ? t.accent : t.faint}>{' Info '}</span>
            </text>
          </box>
          <Buttons m={m} a={a} />
        </box>
      </box>
      <box height={1} />
      <box flexDirection="row" flexGrow={1} gap={1}>
        <box flexDirection="column" width={mainW}>
          <Card m={m} title={TABS[m.tab].id === 'all' ? 'Packages in every backend' : `${TABS[m.tab].label} packages`} focus flexGrow={1}>
            <box flexDirection="row" height={1} justifyContent="space-between">
              <Segmented m={m} a={a} all={all} />
              <text fg={t.muted}>{`${m.cursor + 1} of ${m.rows.length}`}</text>
            </box>
            <box height={1} />
            <Table m={m} a={a} height={tableH} width={mainW - 4} showBackend={TABS[m.tab].id === 'all' && !m.info} />
          </Card>
          <Card m={m} title="Selected" height={4}>
            <Detail m={m} />
          </Card>
        </box>
        {m.info ? (
          <Card m={m} title={`Info  ${m.rows[m.cursor]?.name ?? ''}`} width={side}>
            <InfoPane m={m} w={side - 4} />
          </Card>
        ) : null}
      </box>
      <Hints m={m} />
    </box>
  );
}

export const VARIANTS = [
  { key: 'A', name: 'Cards and top tabs', C: VariantA, chrome: 14 },
  { key: 'B', name: 'Sidebar', C: VariantB, chrome: 13 },
  { key: 'C', name: 'Overview and split', C: VariantC, chrome: 16 },
  { key: 'D', name: 'Your pick: A, C tabs, Info sidebar', C: VariantD, chrome: 14 },
];
