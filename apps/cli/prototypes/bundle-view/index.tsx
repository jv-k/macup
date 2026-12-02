// PROTOTYPE, throw away. Three variants of the BUNDLES tab of the macup
// dashboard, on fixture data, inside the tab layout that ADR 0064 chose.
// Question it answers: what should the bundle view look like?
// Verdict: variant C won (issue #29). A and B stay here as the record.
//
//   A  List and packages    two panes: bundles left, resolved packages right
//   B  Inheritance tree     one tree: a package sits below the bundle that supplies it
//   C  Table and drill-in   the dashboard's table shape, Enter opens a bundle
//
// Run: pnpm proto:bundles   (or: bun index.tsx --variant=B --theme=nord)
// The command-line surface is in cli.ts: pnpm proto:bundles:cli
//
// No backend runs and no file is written. Install and back-out open the
// preview of ADR 0057 first. v or 1/2/3 changes the variant. q quits and
// prints the session's changes to scrollback.

import { createCliRenderer } from '@opentui/core';
import { createRoot, useKeyboard, useRenderer, useTerminalDimensions } from '@opentui/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ANSI, THEMES } from '../dashboard-layouts/theme';
import type { Def, Plan, World } from './bundles';
import { FAILS, planInstall, planUninstall, startWorld, view } from './bundles';
import type { Actions, Line, Model } from './parts';
import { ActivityLine, Preview, keys, pill, spin, views } from './parts';
import { VariantA, keysA, nameA } from './variant-a';
import { VariantB, keysB, nameB } from './variant-b';
import { VariantC, keysC, nameC } from './variant-c';

const VARIANTS = [
  { V: VariantA, name: nameA, letter: 'A', keys: keysA },
  { V: VariantB, name: nameB, letter: 'B', keys: keysB },
  { V: VariantC, name: nameC, letter: 'C', keys: keysC },
];

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const startVariant = Math.max(0, 'ABC'.indexOf((arg('variant') ?? 'C').toUpperCase()));
const startTheme = Math.max(0, THEMES.findIndex((t) => t.name === (arg('theme') ?? 'monokai')));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nameOf = (key: string) => key.slice(key.indexOf(':') + 1);

// The other tabs of the dashboard, fixed, so that the variants sit in context.
const OTHER_TABS: [string, string][] = [
  ['all', '↑11'],
  ['brew', '↑8'],
  ['npm', '↑2'],
  ['pnpm', '↑1'],
  ['pip', 'n/a'],
  ['appstore', '↑1'],
  ['xcode', '✔'],
  ['system', '↑1'],
];

export function App({ variant0 = startVariant, theme0 = startTheme, plan0 }: { variant0?: number; theme0?: number; plan0?: 'install' | 'uninstall' }) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [variant, setVariant] = useState(variant0);
  const [themeIdx, setThemeIdx] = useState(theme0);
  const [world, setWorld] = useState<World>(startWorld);
  const [activity, setActivity] = useState<Line[]>([{ kind: 'info', text: '6 bundle definitions read, 4 adopted' }]);
  const [plan, setPlan] = useState<Plan | undefined>(() => {
    if (!plan0) return undefined;
    const w = startWorld();
    return plan0 === 'install' ? planInstall(w, w.defs[3]) : planUninstall(w, w.defs[2]);
  });
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState<string>();
  const [drawer, setDrawer] = useState(false);
  const [tick, setTick] = useState(0);

  const worldRef = useRef(world);
  worldRef.current = world;
  const busyRef = useRef(false);
  const report = useRef<string[]>([]);
  const log = useCallback((line: Line) => setActivity((a) => [...a, line].slice(-200)), []);
  const change = (f: (w: World) => void) =>
    setWorld((w) => {
      const n: World = {
        ...w,
        machine: structuredClone(w.machine),
        adopted: new Set(w.adopted),
        provenance: structuredClone(w.provenance),
        accepted: new Set(w.accepted),
      };
      f(n);
      return n;
    });

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 100);
    return () => clearInterval(id);
  }, []);

  const guard = (def: Def): boolean => {
    if (busyRef.current) {
      log({ kind: 'warn', text: 'A run is already in progress' });
      return false;
    }
    if (def.shadowedBy) {
      log({ kind: 'warn', text: `${def.name} (${def.source}) is shadowed: name it by its path or spec to act on it` });
      return false;
    }
    return true;
  };

  const begin = () => {
    busyRef.current = true;
    setBusy(true);
    setDrawer(true);
  };
  const end = () => {
    setRunning(undefined);
    busyRef.current = false;
    setBusy(false);
  };

  const runInstall = async (p: Plan) => {
    begin();
    const todo = p.rows.filter((r) => r.act);
    let ok = 0;
    let failed = 0;
    for (const [i, r] of todo.entries()) {
      setRunning(r.key);
      log({ kind: 'counter', text: `${i + 1}/${todo.length} Installing ${r.name}` });
      for (const line of [`==> Fetching ${nameOf(r.key)}`, `==> Installing ${nameOf(r.key)}`]) {
        await sleep(220);
        log({ kind: 'stream', text: line });
      }
      if (FAILS[r.key]) {
        log({ kind: 'error', text: `${r.name} failed` });
        log({ kind: 'trace', text: FAILS[r.key] });
        report.current.push(ANSI.error(`${r.name} failed`), ANSI.trace(FAILS[r.key]));
        failed++;
        continue;
      }
      change((w) => {
        w.machine[r.key].installed = w.machine[r.key].latest;
        w.provenance[p.def.id] = [...(w.provenance[p.def.id] ?? []), r.key];
      });
      log({ kind: 'ok', text: `${r.name} installed` });
      report.current.push(ANSI.ok(`${r.name} installed for ${p.def.name}`));
      ok++;
    }
    const wasAdopted = worldRef.current.adopted.has(p.def.id);
    change((w) => {
      w.adopted.add(p.def.id);
      w.accepted.add(p.def.id);
    });
    if (!wasAdopted) {
      log({ kind: 'info', text: `Adopted ${p.def.name} in applist.yaml (bundles:)` });
      report.current.push(ANSI.info(`adopted ${p.def.name}`));
    }
    const stranded = p.rows.filter((r) => r.word === 'unavailable').length;
    log(
      failed || stranded
        ? { kind: 'warn', text: `Done: ${ok} installed, ${failed} failed, ${stranded} unavailable. ${p.def.name} is not fully realized` }
        : { kind: 'ok', text: `Done: ${ok} installed. ${p.def.name} is fully realized` },
    );
    end();
  };

  const runUninstall = async (p: Plan) => {
    begin();
    const todo = p.rows.filter((r) => r.act);
    for (const [i, r] of todo.entries()) {
      setRunning(r.key);
      log({ kind: 'counter', text: `${i + 1}/${todo.length} Removing ${r.name}` });
      await sleep(260);
      log({ kind: 'stream', text: `Uninstalling ${nameOf(r.key)}` });
      await sleep(260);
      change((w) => {
        w.machine[r.key].installed = undefined;
      });
      log({ kind: 'ok', text: `${r.name} removed` });
      report.current.push(ANSI.ok(`${r.name} removed with ${p.def.name}`));
    }
    change((w) => {
      w.adopted.delete(p.def.id);
      delete w.provenance[p.def.id];
    });
    log({ kind: 'info', text: `Backed out ${p.def.name}: dropped from applist.yaml (bundles:)` });
    report.current.push(ANSI.info(`backed out ${p.def.name}`));
    end();
  };

  const actions: Actions = {
    install: (def) => {
      if (guard(def)) setPlan(planInstall(worldRef.current, def));
    },
    uninstall: (def) => {
      if (!guard(def)) return;
      if (!worldRef.current.adopted.has(def.id)) return log({ kind: 'info', text: `${def.name} is not adopted, so there is nothing to back out` });
      setPlan(planUninstall(worldRef.current, def));
    },
    update: (def) => {
      if (!guard(def)) return;
      const todo = view(worldRef.current, def).rows.filter((r) => r.state === 'outdated');
      if (!todo.length) return log({ kind: 'info', text: `Nothing to update in ${def.name}` });
      begin();
      void (async () => {
        for (const [i, r] of todo.entries()) {
          setRunning(r.key);
          log({ kind: 'counter', text: `${i + 1}/${todo.length} Updating ${r.name}` });
          await sleep(300);
          log({ kind: 'stream', text: `==> Upgrading ${r.name} ${r.installed} -> ${r.latest}` });
          await sleep(300);
          change((w) => {
            w.machine[r.key].installed = r.latest;
          });
          log({ kind: 'ok', text: `${r.name} ${r.installed} → ${r.latest}` });
          report.current.push(ANSI.ok(`${r.name} ${ANSI.dim(r.installed ?? '')} → ${ANSI.value(r.latest)}`));
        }
        change((w) => {
          w.accepted.add(def.id);
        });
        log({ kind: 'ok', text: `Done: ${todo.length} updated in ${def.name}` });
        end();
      })();
    },
  };

  const quit = useCallback(() => {
    const lines = report.current;
    renderer.destroy();
    setTimeout(() => {
      if (lines.length) process.stdout.write(`\n${ANSI.pill('done')}\n${lines.join('\n')}\n\n`);
      process.exit(0);
    }, 30);
  }, [renderer]);

  useKeyboard((key) => {
    const s = key.sequence;
    if (key.ctrl && key.name === 'c') return quit();
    if (plan) {
      if (key.name === 'escape' || s === 'n') {
        log({ kind: 'info', text: `Cancelled: ${plan.verb} ${plan.def.name}` });
        return setPlan(undefined);
      }
      if (key.name === 'return' || s === 'y') {
        const p = plan;
        setPlan(undefined);
        void (p.verb === 'install' ? runInstall(p) : runUninstall(p));
      }
      return;
    }
    if (s === 'v') return setVariant((i) => (i + 1) % VARIANTS.length);
    if (s === '1' || s === '2' || s === '3') return setVariant(Number(s) - 1);
    if (s === 'T') return setThemeIdx((i) => (i + 1) % THEMES.length);
    if (s === 'a') return setDrawer((x) => !x);
    if (s === 'q') return quit();
  });

  const t = THEMES[themeIdx];
  const m: Model = { world, theme: t, tick, busy, modal: Boolean(plan), running };
  const { V, name, letter, keys: variantKeys } = VARIANTS[variant];
  const all = views(m);
  const adopted = all.filter((v) => v.adopted);
  const attention = adopted.filter((v) => v.moved || !v.realized).length;
  const innerW = width - 4;
  const drawerH = drawer ? Math.max(4, Math.floor((height - 9) / 3)) : 1;
  const bodyH = Math.max(4, height - 8 - drawerH);
  const last = activity[activity.length - 1];

  return (
    <box flexDirection="column" width="100%" height="100%">
      <box flexGrow={1} flexDirection="column" border borderStyle="rounded" borderColor={t.muted}>
        <box height={1} paddingLeft={1}>
          <text>
            {pill(t, 'macup')}
            <span fg={t.muted}>{' 1.1.0  '}</span>
            <span fg={t.accent}>{'↑ 11 outdated'}</span>
            <span fg={t.muted}>{'   '}</span>
            <span fg={t.good}>{`30 tracked   ${adopted.length} bundles adopted`}</span>
            {busy ? <span fg={t.accent}>{`   ${spin(m)} running`}</span> : null}
          </text>
        </box>
        <box height={1} />
        <box height={1} paddingLeft={1}>
          <text>
            {OTHER_TABS.map(([id, badge]) => (
              <span key={id} fg={badge === 'n/a' ? t.muted : t.text}>
                {` ${id.toUpperCase()}`}
                <span fg={badge.includes('↑') ? t.accent : t.muted}>{` ${badge}`}</span>
                {'  '}
              </span>
            ))}
            {pill(t, `bundles ${attention ? `!${attention}` : '✔'}`, 'select')}
            <span fg={t.text}>{'   DOCTOR'}</span>
            <span fg={t.muted}>{' !2 ✖1'}</span>
          </text>
        </box>
        <box height={bodyH + 1} border={['top']} borderColor={t.select} paddingLeft={1} flexDirection="column">
          {plan ? <Preview m={m} plan={plan} w={innerW} h={bodyH} /> : null}
          <box visible={!plan} flexDirection="column">
            <V key={variant} m={m} a={actions} w={innerW} h={bodyH} />
          </box>
        </box>
        {drawer ? (
          <box height={drawerH} border borderStyle="rounded" borderColor={busy ? t.accent : t.muted} title=" activity (a closes) " flexDirection="column" paddingLeft={1}>
            {activity.slice(-(drawerH - 2)).map((line, i) => (
              <ActivityLine key={`${i}`} m={m} line={line} width={innerW - 4} />
            ))}
          </box>
        ) : (
          <box height={1} paddingLeft={1}>
            {last ? <ActivityLine m={m} line={last} width={innerW} /> : <text> </text>}
          </box>
        )}
        <box height={1} paddingLeft={1}>
          <text>
            {plan
              ? keys(t, [
                  ['enter', plan.verb === 'install' ? 'install' : 'back out'],
                  ['esc', 'cancel'],
                ])
              : keys(t, [['tab', 'backend'], ...variantKeys, ['a', 'activity']])}
          </text>
        </box>
      </box>
      <box height={1} backgroundColor="#ffd700" paddingLeft={1}>
        <text>
          <strong fg="#000000" bg="#ffd700">{' PROTOTYPE '}</strong>
          <span fg="#000000" bg="#ffd700">{`  bundle view ${letter}: ${name}   v or 1/2/3 variant   T theme: ${t.name}   q quit`}</span>
        </text>
      </box>
    </box>
  );
}

if (import.meta.main) {
  const renderer = await createCliRenderer({ exitOnCtrlC: false });
  createRoot(renderer).render(<App />);
}
