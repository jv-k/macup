// PROTOTYPE, throw away. The command-line surface of the bundle view: the
// append-only output of `macup bundle list`, `bundle show` and `bundle diff`,
// on the same fixture as the dashboard variants.
//
// Run: pnpm proto:bundles:cli                  (all commands, both diff variants)
//      bun cli.ts list
//      bun cli.ts show frontend-dev
//      bun cli.ts diff dev-tools --variant=B
//
// `show` is static: it reads no machine state (PRD 5.8.3). `diff` is probed.
// `diff` has two variants: A is one table, in the shape of the mutation
// report (ADR 0057). B groups by bundle target, as `macup list` does.

import { ANSI } from '../dashboard-layouts/theme';
import type { Row, View } from './bundles';
import { DEFS, TARGETS, TARGET_LABEL, UNAVAILABLE, ancestors, pluginOf, startWorld, stateOf, view } from './bundles';

const world = startWorld();
const out: string[] = [];
const p = (s = '') => out.push(s);
const c = (code: string) => (s: string) => `\x1b[${code}m${s}\x1b[0m`;
const dim = c('2');
const bold = c('1');
const green = c('32');
const yellow = c('33');
const red = c('31');
const cyan = c('36');
const blue = c('34');
const pad = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - s.length));
const tone = { muted: dim, warn: yellow, good: green, accent: yellow };

const find = (name: string): View => {
  const def = DEFS.find((d) => d.name === name && !d.shadowedBy) ?? DEFS[0];
  return view(world, def);
};
const shown = (r: Row) => (r.target === 'brew.casks' ? `${r.name} (cask)` : r.name);

function identity(v: View) {
  const chain = ancestors(v.def);
  p();
  p(`  ${ANSI.pill(v.def.name)}  ${v.def.description}`);
  p(`  ${dim(`${v.def.source}: ${v.def.where}`)}`);
  p(`  ${dim('extends')} ${chain.length ? blue(chain.join(' → ')) : dim('nothing')}`);
}

function list() {
  const all = DEFS.map((d) => view(world, d));
  const nameW = Math.max(...all.map((v) => v.def.name.length)) + 2;
  p();
  p(`  ${ANSI.pill('bundles')}`);
  p(dim(`    ${pad('bundle', nameW)}${pad('source', 8)}${pad('extends', 19)}${pad('packages', 10)}state`));
  for (const v of all) {
    const s = stateOf(v);
    const outdated = v.adopted && v.count.outdated ? `  ${yellow(`↑${v.count.outdated}`)}` : '';
    p(
      `    ${v.shadowed ? dim(pad(v.def.name, nameW)) : pad(v.def.name, nameW)}${dim(pad(v.def.source, 8))}${
        v.def.extends.length ? blue(pad(v.def.extends.join(', '), 19)) : dim(pad('–', 19))
      }${dim(pad(String(v.rows.length), 10))}${tone[s.tone](`${s.glyph} ${s.text}`)}${outdated}`,
    );
    if (v.shadowed) p(ANSI.trace(`shadowed by ${v.def.shadowedBy}`));
    if (v.moved) p(ANSI.trace(`+${v.moved.added.join(', +')}  −${v.moved.removed.join(', −')}`));
  }
  p();
  const adopted = all.filter((v) => v.adopted).length;
  p(`  ${bold(`${all.length} bundles`)}, ${adopted} adopted, ${all.filter((v) => v.shadowed).length} shadowed`);
}

function show(name: string) {
  const v = find(name);
  identity(v);
  p();
  const plugW = Math.max(...v.rows.map((r) => pluginOf(r.target).length));
  const nameW = Math.max(...v.rows.map((r) => shown(r).length));
  for (const r of v.rows)
    p(
      `    ${dim(pad(pluginOf(r.target), plugW))}  ${pad(shown(r), nameW)}  ${blue(pad(r.pin ? `≤ ${r.pin}` : '', 7))}  ${dim(
        r.from === v.def.name ? '' : `from ${r.from}`,
      )}`.trimEnd(),
    );
  p();
  const targets = new Set(v.rows.map((r) => pluginOf(r.target))).size;
  p(`  ${bold(`${v.rows.length} packages`)} across ${targets} targets`);
  p(ANSI.info(v.adopted ? `${v.def.name} is adopted in applist.yaml (bundles:)` : `${v.def.name} is not adopted`));
}

const OUTCOME = {
  installed: { glyph: '✔', word: 'installed', paint: green },
  outdated: { glyph: '↑', word: 'outdated', paint: yellow },
  missing: { glyph: '✖', word: 'missing', paint: red },
  unavailable: { glyph: '?', word: 'unavailable', paint: yellow },
};
const version = (r: Row, width = 0) => {
  const plain = r.state === 'outdated' ? `${r.installed} → ${r.latest}` : (r.installed ?? '');
  const gap = ' '.repeat(Math.max(0, width - plain.length));
  return (r.state === 'outdated' ? `${dim(r.installed ?? '')} → ${green(r.latest)}` : dim(plain)) + gap;
};

function tail(v: View) {
  p();
  p(
    `  ${[
      green(`${v.count.installed} installed`),
      yellow(`${v.count.outdated} outdated`),
      red(`${v.count.missing} missing`),
      yellow(`${v.count.unavailable} unavailable`),
    ].join(', ')}`,
  );
  if (v.moved) p(ANSI.warn(`${v.def.name} moved: +${v.moved.added.join(', +')}  −${v.moved.removed.join(', −')}`));
  if (v.surplus.length) p(ANSI.trace(`surplus: ${v.surplus.join(', ')} (macup installed it; back-out removes it)`));
  p(
    v.realized
      ? ANSI.ok(`${v.def.name} is fully realized`)
      : ANSI.warn(`${v.def.name} is not fully realized: run \`macup bundle install ${v.def.name}\``),
  );
}

function diffA(name: string) {
  const v = find(name);
  identity(v);
  p();
  const plugW = Math.max(...v.rows.map((r) => pluginOf(r.target).length));
  const nameW = Math.max(...v.rows.map((r) => shown(r).length));
  for (const r of v.rows) {
    const o = OUTCOME[r.state];
    const note = r.state === 'unavailable' ? (UNAVAILABLE[r.target] ?? '') : r.from === v.def.name ? '' : `from ${r.from}`;
    p(
      `  ${o.paint(o.glyph)} ${dim(pad(pluginOf(r.target), plugW))}  ${pad(shown(r), nameW)}  ${o.paint(pad(o.word, 11))}  ${version(r, 18)}${
        note ? `  ${dim(note)}` : ''
      }`.trimEnd(),
    );
  }
  tail(v);
}

function diffB(name: string) {
  const v = find(name);
  identity(v);
  for (const t of TARGETS) {
    const rows = v.rows.filter((r) => r.target === t);
    if (!rows.length) continue;
    const have = rows.filter((r) => r.installed).length;
    p();
    p(`  ${cyan(bold(TARGET_LABEL[t].toUpperCase()))} ${dim(`${have}/${rows.length}`)}${UNAVAILABLE[t] ? `  ${yellow(UNAVAILABLE[t])}` : ''}`);
    const nameW = Math.max(...rows.map((r) => r.name.length));
    for (const r of rows) {
      const o = OUTCOME[r.state];
      p(
        `    ${o.paint(o.glyph)} ${pad(r.name, nameW)}  ${r.installed ? version(r, 18) : o.paint(pad(o.word, 18))}${
          r.from === v.def.name ? '' : `  ${dim(`from ${r.from}`)}`
        }`.trimEnd(),
      );
    }
  }
  tail(v);
}

const cmd = (s: string) => p(`\n\x1b[30;43m PROTOTYPE \x1b[0m ${bold(`$ macup bundle ${s}`)}`);
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const variant = (process.argv.find((a) => a.startsWith('--variant='))?.split('=')[1] ?? 'A').toUpperCase();
const [verb, name = 'frontend-dev'] = args;

if (verb === 'list') list();
else if (verb === 'show') show(name);
else if (verb === 'diff') (variant === 'B' ? diffB : diffA)(name);
else {
  cmd('list');
  list();
  cmd('show frontend-dev');
  show('frontend-dev');
  cmd('diff dev-tools        (variant A: one table)');
  diffA('dev-tools');
  cmd('diff dev-tools        (variant B: grouped by bundle target)');
  diffB('dev-tools');
  cmd('diff team-baseline    (variant A, a moved bundle)');
  diffA('team-baseline');
}
console.log(`${out.join('\n')}\n`);
