// PROTOTYPE, throw away. The macup dashboard in layout C (tabs per backend), the layout that won
// over A (sidebar) and B (overview tiles), on fixture data, in the claude-gauge look.
// Question it answers: which layout should the dashboard use?
//
// Run: pnpm proto:dashboard   (or: bun index.tsx --variant=B --theme=nord)
//
// No backend runs. Probes and updates are timers that stream canned output.
// An update of macOS shows the elevation flow: the renderer suspends, a
// prompt appears on the normal screen, and the dashboard resumes.
// q quits and prints the session's changes to scrollback.

import { createInterface } from 'node:readline';
import { createCliRenderer } from '@opentui/core';
import { createRoot, useKeyboard, useRenderer, useTerminalDimensions } from '@opentui/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BackendId, Pkg, Probe, Run } from './data';
import { BACKENDS, PACKAGES, streamFor } from './data';
import { ANSI, THEMES } from './theme';
import type { Actions, Line, Model } from './ui';
import { Switcher } from './ui';
import { VariantC, nameC } from './variant-c';

const VARIANTS = [
  { C: VariantC, name: nameC, letter: 'C' },
];

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const startVariant = 0;
const startTheme = Math.max(0, THEMES.findIndex((t) => t.name === (arg('theme') ?? 'monokai')));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const QUESTION = (s: string) => `\x1b[35m\ue0b6\x1b[7;1;35m${s.toUpperCase()}\x1b[0m\x1b[35m\ue0b4\x1b[0m`;

export function App({ variant0 = startVariant, theme0 = startTheme }: { variant0?: number; theme0?: number }) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [variant, setVariant] = useState(variant0);
  const [themeIdx, setThemeIdx] = useState(theme0);
  const [pkgs, setPkgs] = useState<Pkg[]>(PACKAGES);
  const [probe, setProbe] = useState<Record<BackendId, Probe>>(
    Object.fromEntries(BACKENDS.map((b) => [b.id, 'idle'])) as Record<BackendId, Probe>,
  );
  const [run, setRun] = useState<Record<string, Run>>({});
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [activity, setActivity] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const [activityTall, setActivityTall] = useState(false);
  const [tick, setTick] = useState(0);

  const pkgsRef = useRef(pkgs);
  pkgsRef.current = pkgs;
  const probeRef = useRef(probe);
  probeRef.current = probe;
  const busyRef = useRef(false);
  const report = useRef<string[]>([]);

  const log = useCallback((line: Line) => setActivity((a) => [...a, line].slice(-400)), []);

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 100);
    return () => clearInterval(id);
  }, []);

  const recheck = useCallback(() => {
    const avail = BACKENDS.filter((b) => b.available);
    log({ kind: 'info', text: `Checking ${avail.length} backends for updates` });
    setProbe(Object.fromEntries(BACKENDS.map((b) => [b.id, b.available ? 'checking' : 'unavailable'])) as Record<BackendId, Probe>);
    for (const b of BACKENDS) {
      if (!b.available) {
        log({ kind: 'warn', text: `${b.id}: not on PATH, skipped` });
        continue;
      }
      setTimeout(() => {
        setProbe((p) => ({ ...p, [b.id]: 'done' }));
        const mine = pkgsRef.current.filter((p) => p.backend === b.id);
        const out = mine.filter((p) => p.currency === 'outdated' && !p.skipped).length;
        log(
          out
            ? { kind: 'ok', text: `${b.id}: ${out} outdated of ${mine.length}` }
            : { kind: 'ok', text: `${b.id}: all ${mine.length} current` },
        );
      }, b.probeMs * (0.8 + Math.random() * 0.4));
    }
  }, [log]);

  useEffect(() => {
    recheck();
  }, [recheck]);

  // ADR 0040 in the dashboard: suspend, let sudo own the terminal, resume.
  const elevate = useCallback(
    async (p: Pkg): Promise<boolean> => {
      await renderer.suspend();
      process.stdout.write(
        `\n${QUESTION('confirm')} ${p.name} ${p.latest} needs root.\n` +
          `  macup would run ${ANSI.value('sudo -v')} here, and sudo would ask for your password.\n` +
          `  ${ANSI.dim('Prototype: no sudo runs. Enter approves, n then Enter declines.')} ${ANSI.dim('[Y/n]')} `,
      );
      const answer = await new Promise<string>((resolve) => {
        const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
        rl.question('', (a) => {
          rl.close();
          resolve(a);
        });
      });
      await renderer.resume();
      return !/^n/i.test(answer.trim());
    },
    [renderer],
  );

  const update = useCallback(
    async (keys: string[]) => {
      if (busyRef.current) {
        log({ kind: 'warn', text: 'A run is already in progress' });
        return;
      }
      const chosen = pkgsRef.current.filter((p) => keys.includes(p.key));
      const targets = chosen.filter(
        (p) => p.currency === 'outdated' && !p.skipped && probeRef.current[p.backend] === 'done',
      );
      if (!targets.length) {
        log({ kind: 'info', text: 'Nothing to update in the selection' });
        const why = chosen.find((p) => p.skipped)
          ? 'it is on the skip list'
          : chosen.find((p) => probeRef.current[p.backend] === 'checking')
            ? 'its backend is still being checked'
            : 'it is already current';
        log({ kind: 'trace', text: why });
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setActivityTall(true);
      setRun((r) => ({ ...r, ...Object.fromEntries(targets.map((p) => [p.key, 'queued' as Run])) }));
      let ok = 0;
      let failed = 0;
      for (const [i, p] of targets.entries()) {
        setRun((r) => ({ ...r, [p.key]: 'running' }));
        log({ kind: 'counter', text: `${i + 1}/${targets.length}`, name: p.name });
        if (p.elevates) {
          const approved = await elevate(p);
          if (!approved) {
            log({ kind: 'warn', text: `${p.name}: elevation declined, not updated` });
            report.current.push(ANSI.warn(`${p.name} not updated: elevation declined`));
            setRun((r) => ({ ...r, [p.key]: 'failed' }));
            failed++;
            continue;
          }
          log({ kind: 'trace', text: 'sudo -v approved (prototype)' });
        }
        for (const line of streamFor(p)) {
          await sleep(160 + Math.random() * 280);
          log({ kind: 'stream', text: line });
        }
        if (p.failsWith) {
          log({ kind: 'error', text: `${p.name} failed` });
          log({ kind: 'trace', text: p.failsWith });
          report.current.push(ANSI.error(`${p.name} failed`), ANSI.trace(p.failsWith));
          setRun((r) => ({ ...r, [p.key]: 'failed' }));
          failed++;
        } else {
          log({ kind: 'ok', text: `${p.name} ${p.installed} → ${p.latest}` });
          report.current.push(ANSI.ok(`${p.name} ${ANSI.dim(p.installed)} → ${ANSI.value(p.latest)}`));
          setPkgs((all) => all.map((x) => (x.key === p.key ? { ...x, installed: x.latest, currency: 'current' } : x)));
          setRun((r) => ({ ...r, [p.key]: 'done' }));
          ok++;
        }
      }
      log(failed ? { kind: 'warn', text: `Done: ${ok} updated, ${failed} not` } : { kind: 'ok', text: `Done: ${ok} updated` });
      setMarked(new Set());
      busyRef.current = false;
      setBusy(false);
    },
    [elevate, log],
  );

  const actions: Actions = {
    update: (keys) => void update(keys),
    toggleMark: (key) =>
      setMarked((s) => {
        const n = new Set(s);
        n.has(key) ? n.delete(key) : n.add(key);
        return n;
      }),
    untrack: (key) => {
      const p = pkgsRef.current.find((x) => x.key === key);
      if (!p) return;
      setPkgs((all) => all.filter((x) => x.key !== key));
      log({ kind: 'info', text: `Untracked ${p.name} (${p.backend})` });
      log({ kind: 'trace', text: 'applist.yaml would be written here (prototype: not written)' });
      report.current.push(ANSI.info(`untracked ${p.name} (${p.backend})`));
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
    if (filtering) {
      if (key.name === 'return' || key.name === 'enter') return setFiltering(false);
      if (key.name === 'escape') {
        setFilter('');
        return setFiltering(false);
      }
      if (key.name === 'backspace') return setFilter((f) => f.slice(0, -1));
      if (s && s.length === 1 && s >= ' ') setFilter((f) => f + s);
      return;
    }
    if (s === '/') return setFiltering(true);
    if (key.name === 'escape' && filter) return setFilter('');
    if (s === 'T') return setThemeIdx((i) => (i + 1) % THEMES.length);
    if (s === 'q') return quit();
    if (s === 'r' && !busyRef.current) return recheck();
    if (s === 'a') return setActivityTall((x) => !x);
  });

  const m: Model = {
    pkgs,
    probe,
    run,
    marked,
    activity,
    theme: THEMES[themeIdx],
    tick,
    filter,
    filtering,
    busy,
    activityTall,
    width,
    height,
  };
  const { C, name, letter } = VARIANTS[variant];
  // Rows each variant must leave for the header, the keys line and the switcher.
  const chrome = 3;
  return (
    <box flexDirection="column" width="100%" height="100%">
      <box flexGrow={1} flexDirection="column" border borderStyle="rounded" borderColor={m.theme.muted}>
        <C key={variant} m={{ ...m, width: width - 2, height: height - 3 }} a={actions} chrome={chrome - 1} />
      </box>
      <Switcher m={m} letter={letter} label={name} />
    </box>
  );
}

if (import.meta.main) {
  const renderer = await createCliRenderer({ exitOnCtrlC: false });
  createRoot(renderer).render(<App />);
}
