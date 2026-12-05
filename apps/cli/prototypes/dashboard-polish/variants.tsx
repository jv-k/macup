// PROTOTYPE, throw away. Three layouts that disagree about structure:
//   A  Cards and top tabs: the brief as written, a tab bar on top and stacked cards.
//   B  Sidebar: the backends move to a list card on the left, like k9s and lazygit.
//   C  Overview and split: summary tiles on top, the table and a full detail card side by side.

import type { Pkg } from './data';
import type { Actions, Model } from './parts';
import { BUTTON, BrandName } from './brand';
import { infoFor } from './info';
import {
  Button,
  Card,
  Floating,
  keyed,
  wrapText,
  Detail,
  Hints,
  Segmented,
  TABS,
  Table,
  countFor,
  fit,
  outdatedFor,
  tabMark,
  tabWindow,
} from './parts';

function Buttons({ m, a }: { m: Model; a: Actions }) {
  return (
    <box flexDirection="row" gap={1} height={1} flexShrink={0}>
      <Button m={m} label="Doctor" k="D" onClick={() => a.open('doctor')} />
      <Button m={m} label="System" k="S" onClick={() => a.open('system')} />
      <Button m={m} label="Help" k="?" onClick={() => a.open('help')} />
      <Button m={m} label="About" k="A" on={m.float === 'about'} onClick={() => a.open('about')} />
    </box>
  );
}

// ---------- A: cards and top tabs ----------

function Overflow({
  m,
  n,
  dir,
  onClick,
}: { m: Model; n: number; dir: '‹' | '›'; onClick: () => void }) {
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
    const mark = tabMark(t, all, i);
    return (
      tab.label.length + 2 + ((!compact || i === m.tab) && mark ? mark.text.length + 1 : 0) + 1
    );
  });
  const [start, end] = tabWindow(widths, m.tab, m.width - 2 - 7 - 35);
  return (
    <box flexDirection="row" height={1} gap={1}>
      <Overflow m={m} n={start} dir="‹" onClick={() => a.setTab(start - 1)} />
      {TABS.map((tab, i) => {
        if (i < start || i >= end) return null;
        const on = i === m.tab;
        const mark = tabMark(t, all, i);
        return (
          <box key={tab.id} height={1} onMouseDown={() => a.setTab(i)}>
            <text>
              <strong
                fg={on ? (t.onFill ?? t.onAccent) : t.muted}
                bg={on ? (t.fill ?? t.accent) : undefined}
              >{` ${tab.label} `}</strong>
              {(!compact || on) && mark ? (
                <span
                  fg={on ? (t.onFill ?? t.onAccent) : mark.fg}
                  bg={on ? (t.fill ?? t.accent) : undefined}
                >{`${mark.text} `}</span>
              ) : null}
            </text>
          </box>
        );
      })}
      <Overflow m={m} n={TABS.length - end} dir="›" onClick={() => a.setTab(end)} />
    </box>
  );
}

export function VariantA({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const tableH = m.height - 12 - m.bar;
  return (
    <box
      flexDirection="column"
      width={m.width}
      height={m.height - m.bar}
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row" height={1} justifyContent="space-between">
        <box flexDirection="row">
          <BrandName t={m.t} />
          <TabBar m={m} a={a} all={all} />
        </box>
        <Buttons m={m} a={a} />
      </box>
      <box height={1} />
      <Card
        m={m}
        title={
          TABS[m.tab].id === 'all' ? 'Packages in every plugin' : `${TABS[m.tab].label} packages`
        }
        focus
        flexGrow={1}
      >
        <box flexDirection="row" height={1} justifyContent="space-between">
          <Segmented m={m} a={a} all={all} />
          <text fg={m.t.muted}>{`${m.cursor + 1} / ${m.rows.length}`}</text>
        </box>
        <box height={1} />
        <Table
          m={m}
          a={a}
          height={tableH}
          width={m.width - 6}
          showBackend={TABS[m.tab].id === 'all'}
        />
      </Card>
      <Card m={m} title="Selected" height={4}>
        <Detail m={m} />
      </Card>
      <Hints m={m} a={a} />
    </box>
  );
}

// ---------- B: sidebar ----------

export function VariantB({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const t = m.t;
  const side = 26;
  const tableH = m.height - 11 - m.bar;
  const outdated = all.filter((p) => p.tracked && p.state === 'outdated').length;
  return (
    <box
      flexDirection="column"
      width={m.width}
      height={m.height - m.bar}
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row" height={1} justifyContent="space-between">
        <text>
          <strong fg={t.accent}>macup</strong>
          <span fg={t.muted}>{'   '}</span>
          <span fg={t.warn}>{`↓ ${outdated} outdated`}</span>
          <span fg={t.muted}>{`   ${all.filter((p) => p.tracked).length} tracked`}</span>
        </text>
        <Buttons m={m} a={a} />
      </box>
      <box height={1} />
      <box flexDirection="row" flexGrow={1} gap={1}>
        <Card m={m} title="Plugins" width={side}>
          {TABS.map((tab, i) => {
            const on = i === m.tab;
            const n = countFor(all, i, 'tracked');
            const mark = tabMark(t, all, i);
            return (
              <box
                key={tab.id}
                height={1}
                backgroundColor={on ? t.cursor : undefined}
                onMouseDown={() => a.setTab(i)}
              >
                <text bg={on ? t.cursor : undefined}>
                  <span fg={on ? t.accent : t.faint}>{on ? '▌' : ' '}</span>
                  <span fg={on ? t.text : t.muted}>{` ${fit(tab.label, 12)}`}</span>
                  <span fg={mark ? mark.fg : t.faint}>{fit(mark ? mark.text : '', 4)}</span>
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
            <span fg={t.good}>{'✔ In step'}</span>
          </text>
          <text>
            <span fg={t.faint}>{'  '}</span>
            <span fg={t.muted}>{fit('web', 10)}</span>
            <span fg={t.warn}>{'! Dangling'}</span>
          </text>
        </Card>
        <box flexDirection="column" flexGrow={1}>
          <Card m={m} title={`${TABS[m.tab].label}`} focus flexGrow={1}>
            <Segmented m={m} a={a} all={all} />
            <box height={1} />
            <Table
              m={m}
              a={a}
              height={tableH}
              width={m.width - side - 7}
              showBackend={TABS[m.tab].id === 'all'}
            />
          </Card>
          <Card m={m} title="Selected" height={4}>
            <Detail m={m} />
          </Card>
        </box>
      </box>
      <Hints m={m} a={a} />
    </box>
  );
}

// ---------- C: overview and split ----------

function Tile({
  m,
  label,
  value,
  fg,
  onClick,
}: { m: Model; label: string; value: string; fg: string; onClick?: () => void }) {
  return (
    <box
      border
      borderStyle="rounded"
      borderColor={m.t.border}
      paddingLeft={1}
      paddingRight={1}
      flexGrow={1}
      height={4}
      flexDirection="column"
      onMouseDown={onClick}
    >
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
  const tableH = m.height - 14 - m.bar;
  const outdated = all.filter((x) => x.tracked && x.state === 'outdated').length;
  const cw = tabWindow(
    TABS.map((tab) => tab.label.length + 3),
    m.tab,
    m.width - 2 - 7 - 35,
  );
  return (
    <box
      flexDirection="column"
      width={m.width}
      height={m.height - m.bar}
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row" height={1} justifyContent="space-between">
        <box flexDirection="row">
          <BrandName t={m.t} />
          <Overflow m={m} n={cw[0]} dir="‹" onClick={() => a.setTab(cw[0] - 1)} />
          {TABS.map((tab, i) =>
            i < cw[0] || i >= cw[1] ? null : (
              <box key={tab.id} height={1} onMouseDown={() => a.setTab(i)}>
                <text>
                  {i === m.tab ? (
                    <u fg={t.accent}>{` ${tab.label} `}</u>
                  ) : (
                    <span fg={t.muted}>{` ${tab.label} `}</span>
                  )}
                  <span> </span>
                </text>
              </box>
            ),
          )}
          <Overflow m={m} n={TABS.length - cw[1]} dir="›" onClick={() => a.setTab(cw[1])} />
        </box>
        <Buttons m={m} a={a} />
      </box>
      <box height={1} />
      <box flexDirection="row" gap={1} height={4}>
        <Tile
          m={m}
          label="Outdated"
          value={`↓ ${outdated}`}
          fg={t.warn}
          onClick={() => a.setSection('tracked')}
        />
        <Tile m={m} label="Failed" value="✖ 1  pnpm" fg={t.bad} onClick={() => a.setTab(3)} />
        <Tile
          m={m}
          label="Tracked"
          value={`${all.filter((x) => x.tracked).length} of ${all.length} installed`}
          fg={t.text}
          onClick={() => a.setSection('all')}
        />
        <Tile
          m={m}
          label="Doctor"
          value="✖ 1 error, ! 4 warnings"
          fg={t.warn}
          onClick={() => a.open('doctor')}
        />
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
                <span fg={p.tracked ? t.good : t.muted}>
                  {p.tracked ? 'Yes, in the applist' : 'No'}
                </span>
              </text>
            </box>
          ) : null}
        </Card>
      </box>
      <Hints m={m} a={a} />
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
        // Long lines wrap, with the rest indented, so paths and URLs stay whole.
        info.lines.flatMap((l, i) =>
          (l ? wrapText(l, w) : ['']).map((part, j) => (
            <text
              key={`${i}.${j}`}
              fg={l.startsWith('==>') ? t.accent : i === 0 ? t.text : t.muted}
            >
              {j ? `  ${part}` : part}
            </text>
          )),
        )
      )}
    </box>
  );
}

export function VariantD({ m, a, all }: { m: Model; a: Actions; all: Pkg[] }) {
  const t = m.t;
  const tableH = m.height - 12 - m.bar;
  // The Info sidebar: about 40% of the width, from 43 to 58 columns.
  const side = Math.min(58, Math.max(43, Math.floor(m.width * 0.41)));
  // Under 110 columns the table needs the whole width, so Info floats instead.
  const docked = m.info && m.width >= 110;
  const mainW = m.width - 2 - (docked ? side + 1 : 0);
  // Under 100 columns the tabs need the room: the count drops its word and
  // the brand pill hides.
  const narrow = m.width < 100;
  const cw = tabWindow(
    TABS.map(
      (tab, i) =>
        tab.label.length + 3 + (tabMark(t, all, i)?.text.length ?? 0) + (m.alt && i < 9 ? 4 : 0),
    ),
    m.tab,
    // The plugin count, the brand pill and five buttons (39), each button 4
    // wider with its key cap while Alt is held.
    m.width - 2 - (narrow ? 4 : 12) - (narrow ? 0 : 10) - 39 - (m.alt ? 20 : 0),
  );
  return (
    <box
      flexDirection="column"
      width={m.width}
      height={m.height - m.bar}
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row" height={1} justifyContent="space-between">
        <box flexDirection="row">
          <text flexShrink={0}>
            <strong fg={t.text}>{String(TABS.length - 1)}</strong>
            <span fg={t.muted}>{narrow ? '' : ' PLUGINS '}</span>
            <span fg={t.border}>{' │'}</span>
          </text>
          <Overflow m={m} n={cw[0]} dir="‹" onClick={() => a.setTab(cw[0] - 1)} />
          {TABS.map((tab, i) => {
            if (i < cw[0] || i >= cw[1]) return null;
            const on = i === m.tab;
            const mark = tabMark(t, all, i);
            return (
              <box key={tab.id} height={1} onMouseDown={() => a.setTab(i)}>
                <text>
                  <span> </span>
                  {m.alt && i < 9 ? (
                    keyed(m, tab.label, String(i + 1), on ? t.accent : t.muted)
                  ) : on ? (
                    <u fg={t.accent}>{tab.label}</u>
                  ) : (
                    <span fg={t.muted}>{tab.label}</span>
                  )}
                  <span> </span>
                  {mark ? <span fg={mark.fg}>{mark.text}</span> : null}
                  <span> </span>
                </text>
              </box>
            );
          })}
          <Overflow m={m} n={TABS.length - cw[1]} dir="›" onClick={() => a.setTab(cw[1])} />
        </box>
        <box flexDirection="row" gap={1} height={1} flexShrink={0}>
          {narrow ? null : <BrandName t={m.t} />}
          <Button m={m} label="Info" k="I" on={m.info} onClick={() => a.toggleInfo()} />
          <Buttons m={m} a={a} />
        </box>
      </box>
      <box height={1} />
      <box flexDirection="row" flexGrow={1} gap={1}>
        <box flexDirection="column" width={mainW}>
          <Card
            m={m}
            title={
              TABS[m.tab].id === 'all'
                ? 'Packages in every plugin'
                : `${TABS[m.tab].label} packages`
            }
            focus
            flexGrow={1}
          >
            <box flexDirection="row" height={1} justifyContent="space-between">
              <Segmented m={m} a={a} all={all} />
              <box flexDirection="row" height={1} gap={1}>
                <Button
                  m={m}
                  label={m.marked.size ? `Update ${m.updatable} marked` : 'Update'}
                  k="u"
                  fill={BUTTON.update}
                  fillText={BUTTON.text}
                  disabled={!m.updatable}
                  onClick={() => a.update()}
                />
                <Button
                  m={m}
                  label={`Update all ${m.allOutdated.length}`}
                  k="U"
                  fill={BUTTON.updateAll}
                  fillText={BUTTON.text}
                  disabled={!m.allOutdated.length}
                  onClick={() => a.askUpdateAll()}
                />
                {mainW - 4 >= 72 ? (
                  <text fg={t.muted}>{`  ${m.cursor + 1} / ${m.rows.length}`}</text>
                ) : null}
              </box>
            </box>
            <box height={1} />
            <Table
              m={m}
              a={a}
              height={tableH}
              width={mainW - 4}
              showBackend={TABS[m.tab].id === 'all' && mainW - 4 >= 80}
            />
          </Card>
          <Card m={m} title="Selected" height={4}>
            <Detail m={m} width={mainW - 4} />
          </Card>
        </box>
        {docked ? (
          <Card m={m} title={`Info  ${m.rows[m.cursor]?.name ?? ''}`} width={side}>
            <InfoPane m={m} w={side - 4} />
          </Card>
        ) : null}
      </box>
      <Hints m={m} a={a} />
      {m.info && !docked && !m.float ? (
        <Floating
          m={m}
          a={a}
          title={`Info  ${m.rows[m.cursor]?.name ?? ''}`}
          w={Math.min(60, m.width - 6)}
          h={Math.min(22, m.height - 4)}
          onClose={() => a.toggleInfo()}
        >
          <InfoPane m={m} w={Math.min(60, m.width - 6) - 6} />
        </Floating>
      ) : null}
    </box>
  );
}

export const VARIANTS = [
  { key: 'A', name: 'Cards and top tabs', C: VariantA, chrome: 14 },
  { key: 'B', name: 'Sidebar', C: VariantB, chrome: 13 },
  { key: 'C', name: 'Overview and split', C: VariantC, chrome: 16 },
  { key: 'D', name: 'Your pick: A, C tabs, Info sidebar', C: VariantD, chrome: 14 },
];
