// PROTOTYPE, throw away. Fixture bundles and a fixture machine for the bundle
// view. No file is read and no backend runs. The resolve order follows
// ADR 0046: depth first, parents first, the first occurrence wins.

export type Target = 'brew.formulas' | 'brew.casks' | 'npm' | 'pnpm' | 'pip' | 'appstore';
export const TARGETS: Target[] = ['brew.formulas', 'brew.casks', 'npm', 'pnpm', 'pip', 'appstore'];
export const TARGET_LABEL: Record<Target, string> = {
  'brew.formulas': 'brew formulas',
  'brew.casks': 'brew casks',
  npm: 'npm',
  pnpm: 'pnpm',
  pip: 'pip',
  appstore: 'appstore',
};
export const pluginOf = (t: Target) => t.split('.')[0];
export const UNAVAILABLE: Partial<Record<Target, string>> = { pip: 'pip is not on PATH' };

export interface Def {
  id: string;
  name: string;
  description: string;
  source: 'inline' | 'file' | 'remote';
  where: string;
  extends: string[];
  own: Partial<Record<Target, string[]>>;
  pins?: Record<string, string>;
  /** A nearer definition has the same bare name, so this one loses name resolution. */
  shadowedBy?: string;
  /** The keys this bundle resolved to when a verb last accepted it. */
  lastKnown?: string[];
}

const k = (t: Target, name: string) => `${t}:${name}`;

export const DEFS: Def[] = [
  {
    id: 'base',
    name: 'base',
    description: 'Tools for each machine',
    source: 'file',
    where: '~/.config/macup/bundles/base.yaml',
    extends: [],
    own: { 'brew.formulas': ['git', 'ripgrep', 'jq'], 'brew.casks': ['raycast'] },
  },
  {
    id: 'base@remote',
    name: 'base',
    description: 'Team base tools',
    source: 'remote',
    where: 'jv-k/bundles/base (cached)',
    extends: [],
    own: { 'brew.formulas': ['git', 'curl', 'wget'] },
    shadowedBy: '~/.config/macup/bundles/base.yaml',
  },
  {
    id: 'dev-tools',
    name: 'dev-tools',
    description: 'Command-line tools for development',
    source: 'file',
    where: '~/.config/macup/bundles/dev-tools.yaml',
    extends: ['base'],
    own: { 'brew.formulas': ['gh', 'fd', 'node'], pip: ['httpie'], appstore: ['Xcode'] },
    pins: { [k('brew.formulas', 'node')]: '22' },
  },
  {
    id: 'frontend-dev',
    name: 'frontend-dev',
    description: 'Frontend development environment',
    source: 'file',
    where: '~/.config/macup/bundles/frontend-dev.yaml',
    extends: ['base', 'dev-tools'],
    own: {
      'brew.formulas': ['node', 'pnpm'],
      'brew.casks': ['visual-studio-code', 'figma'],
      npm: ['typescript', 'prettier', 'eslint'],
      pnpm: ['vite'],
      appstore: ['1Password for Safari'],
    },
    pins: { [k('npm', 'typescript')]: '5.7' },
  },
  {
    id: 'personal',
    name: 'personal',
    description: 'Editor, terminal and apps',
    source: 'inline',
    where: 'applist.yaml (bundles:)',
    extends: [],
    own: {
      'brew.formulas': ['neovim', 'fzf', 'bat'],
      'brew.casks': ['ghostty', '1password'],
      appstore: ['Things 3'],
    },
  },
  {
    id: 'team-baseline',
    name: 'team-baseline',
    description: 'Baseline for the platform team',
    source: 'remote',
    where: 'jv-k/bundles/team-baseline (cached 2 days ago)',
    extends: [],
    own: {
      'brew.formulas': ['git', 'shellcheck', 'uv', 'actionlint'],
      'brew.casks': ['orbstack'],
      npm: ['vercel'],
    },
    lastKnown: [
      k('brew.formulas', 'git'),
      k('brew.formulas', 'shellcheck'),
      k('brew.formulas', 'hadolint'),
      k('brew.casks', 'orbstack'),
      k('npm', 'vercel'),
    ],
  },
];

export interface Machine {
  [key: string]: { installed?: string; latest: string };
}

const mach = (t: Target, rows: [string, string | undefined, string][]): Machine =>
  Object.fromEntries(rows.map(([name, installed, latest]) => [k(t, name), { installed, latest }]));

export const MACHINE: Machine = {
  ...mach('brew.formulas', [
    ['git', '2.47.0', '2.48.1'],
    ['ripgrep', '14.1.1', '14.1.1'],
    ['jq', '1.7.1', '1.7.1'],
    ['gh', '2.65.0', '2.65.0'],
    ['fd', undefined, '10.2.0'],
    ['node', '22.11.0', '22.12.0'],
    ['pnpm', undefined, '9.15.0'],
    ['neovim', '0.10.2', '0.10.2'],
    ['fzf', '0.56.3', '0.57.0'],
    ['bat', '0.24.0', '0.24.0'],
    ['shellcheck', '0.10.0', '0.10.0'],
    ['uv', '0.5.4', '0.5.11'],
    ['actionlint', undefined, '1.7.4'],
    ['hadolint', '2.12.0', '2.12.0'],
    ['curl', undefined, '8.11.0'],
    ['wget', undefined, '1.25.0'],
  ]),
  ...mach('brew.casks', [
    ['raycast', '1.88.0', '1.88.0'],
    ['visual-studio-code', '1.96.0', '1.96.0'],
    ['figma', undefined, '124.7.4'],
    ['ghostty', '1.0.0', '1.0.0'],
    ['1password', '8.10.54', '8.10.54'],
    ['orbstack', '1.8.2', '1.9.0'],
  ]),
  ...mach('npm', [
    ['typescript', '5.7.2', '5.7.2'],
    ['prettier', undefined, '3.4.2'],
    ['eslint', undefined, '9.16.0'],
    ['vercel', '39.2.2', '39.2.2'],
  ]),
  ...mach('pnpm', [['vite', undefined, '6.0.3']]),
  ...mach('pip', [['httpie', undefined, '3.2.4']]),
  ...mach('appstore', [
    ['Xcode', '16.2', '16.2'],
    ['1Password for Safari', undefined, '2.27.1'],
    ['Things 3', '3.21.6', '3.21.6'],
  ]),
};

/** Bundle ids in the applist's `bundles:` list. */
export const ADOPTED = ['base', 'dev-tools', 'personal', 'team-baseline'];
/** Packages the applist tracks by name, outside of a bundle. */
export const DIRECT = [k('brew.formulas', 'git'), k('brew.formulas', 'node'), k('npm', 'typescript')];
/** state.yaml: what macup installed for each bundle. */
export const PROVENANCE: Record<string, string[]> = {
  base: [k('brew.formulas', 'ripgrep'), k('brew.casks', 'raycast')],
  'dev-tools': [k('brew.formulas', 'gh'), k('brew.formulas', 'node')],
  personal: [k('brew.formulas', 'neovim'), k('brew.casks', 'ghostty')],
  'team-baseline': [
    k('brew.formulas', 'shellcheck'),
    k('brew.formulas', 'hadolint'),
    k('brew.casks', 'orbstack'),
    k('npm', 'vercel'),
  ],
};
/** One install in the fixture fails, to show a bundle that is not fully realized. */
export const FAILS: Record<string, string> = {
  [k('brew.casks', 'figma')]: 'Error: figma: SHA256 mismatch on the download',
};

export interface World {
  defs: Def[];
  machine: Machine;
  adopted: Set<string>;
  provenance: Record<string, string[]>;
  accepted: Set<string>;
}

export const startWorld = (): World => ({
  defs: DEFS,
  machine: structuredClone(MACHINE),
  adopted: new Set(ADOPTED),
  provenance: structuredClone(PROVENANCE),
  accepted: new Set(),
});

export const byName = (name: string) => DEFS.find((d) => d.name === name && !d.shadowedBy)!;

export interface Resolved {
  key: string;
  target: Target;
  name: string;
  /** The bundle whose list first named the package. */
  from: string;
}

export function resolve(def: Def): Resolved[] {
  const out: Resolved[] = [];
  const seen = new Set<string>();
  const walk = (d: Def) => {
    for (const parent of d.extends) walk(byName(parent));
    for (const t of TARGETS)
      for (const name of d.own[t] ?? []) {
        const key = k(t, name);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, target: t, name, from: d.name });
      }
  };
  walk(def);
  return out;
}

/** Parents in resolve order, each one time: the flattened `extends` chain. */
export function ancestors(def: Def, seen: string[] = []): string[] {
  for (const parent of def.extends) {
    ancestors(byName(parent), seen);
    if (!seen.includes(parent)) seen.push(parent);
  }
  return seen;
}

export function pinsOf(def: Def): Record<string, string> {
  let pins: Record<string, string> = {};
  for (const parent of def.extends) pins = { ...pins, ...pinsOf(byName(parent)) };
  return { ...pins, ...def.pins };
}

export type PkgState = 'installed' | 'outdated' | 'missing' | 'unavailable';

export interface Row extends Resolved {
  state: PkgState;
  installed?: string;
  latest: string;
  pin?: string;
  byMacup: boolean;
  /** Other tracked intent that claims the package: adopted bundles and the applist. */
  claims: string[];
}

export interface View {
  def: Def;
  rows: Row[];
  adopted: boolean;
  shadowed: boolean;
  count: Record<PkgState, number>;
  realized: boolean;
  moved?: { added: string[]; removed: string[] };
  surplus: string[];
}

const nameOf = (key: string) => key.slice(key.indexOf(':') + 1);

export function claimsOn(w: World, key: string, except: string): string[] {
  const out: string[] = [];
  for (const d of w.defs) {
    if (d.id === except || d.shadowedBy || !w.adopted.has(d.id)) continue;
    if (resolve(d).some((r) => r.key === key)) out.push(d.name);
  }
  if (DIRECT.includes(key)) out.push('applist');
  return out;
}

export function view(w: World, def: Def): View {
  const pins = pinsOf(def);
  const rows: Row[] = resolve(def).map((r) => {
    const m = w.machine[r.key];
    const state: PkgState = UNAVAILABLE[r.target]
      ? 'unavailable'
      : !m.installed
        ? 'missing'
        : m.installed !== m.latest
          ? 'outdated'
          : 'installed';
    return {
      ...r,
      state,
      installed: m.installed,
      latest: m.latest,
      pin: pins[r.key],
      byMacup: (w.provenance[def.id] ?? []).includes(r.key),
      claims: claimsOn(w, r.key, def.id),
    };
  });
  const count = { installed: 0, outdated: 0, missing: 0, unavailable: 0 };
  for (const r of rows) count[r.state]++;
  let moved: View['moved'];
  let surplus: string[] = [];
  if (def.lastKnown && !w.accepted.has(def.id)) {
    const now = rows.map((r) => r.key);
    const added = now.filter((x) => !def.lastKnown!.includes(x)).map(nameOf);
    const gone = def.lastKnown.filter((x) => !now.includes(x));
    if (added.length || gone.length) moved = { added, removed: gone.map(nameOf) };
  }
  if (def.lastKnown) {
    const now = rows.map((r) => r.key);
    surplus = def.lastKnown
      .filter((x) => !now.includes(x))
      .filter((x) => (w.provenance[def.id] ?? []).includes(x) && w.machine[x]?.installed && !claimsOn(w, x, def.id).length)
      .map(nameOf);
  }
  return {
    def,
    rows,
    adopted: w.adopted.has(def.id),
    shadowed: Boolean(def.shadowedBy),
    count,
    realized: count.missing === 0 && count.unavailable === 0,
    moved,
    surplus,
  };
}

// The preview before a verb runs: the mutation report before the fact (ADR 0057).
export interface PlanRow {
  key: string;
  plugin: string;
  name: string;
  word: string;
  tone: 'section' | 'muted' | 'warn' | 'bad' | 'good';
  glyph: string;
  note: string;
  act: boolean;
}

export interface Plan {
  verb: 'install' | 'uninstall';
  def: Def;
  rows: PlanRow[];
  summary: string;
  effect: string;
}

const shown = (r: Row) => (r.target === 'brew.casks' ? `${r.name} (cask)` : r.name);

export function planInstall(w: World, def: Def): Plan {
  const v = view(w, def);
  const rows: PlanRow[] = v.rows.map((r) => {
    const base = { key: r.key, plugin: pluginOf(r.target), name: shown(r), note: r.from === def.name ? '' : `from ${r.from}` };
    if (r.state === 'unavailable')
      return { ...base, word: 'unavailable', tone: 'warn', glyph: '?', act: false, note: UNAVAILABLE[r.target] ?? '' };
    if (r.state === 'missing') return { ...base, word: 'planned', tone: 'section', glyph: '→', act: true };
    return { ...base, word: 'already present', tone: 'muted', glyph: '•', act: false };
  });
  const n = (word: string) => rows.filter((r) => r.word === word).length;
  return {
    verb: 'install',
    def,
    rows,
    summary: `${n('planned')} planned, ${n('already present')} already present, ${n('unavailable')} unavailable`,
    effect: v.adopted
      ? `${def.name} is already in applist.yaml (bundles:)`
      : `Adopts ${def.name}: adds the name to applist.yaml (bundles:)`,
  };
}

export function planUninstall(w: World, def: Def): Plan {
  const v = view(w, def);
  const rows: PlanRow[] = v.rows.map((r) => {
    const base = { key: r.key, plugin: pluginOf(r.target), name: shown(r) };
    if (r.state === 'unavailable' || r.state === 'missing')
      return { ...base, word: 'not installed', tone: 'muted', glyph: '•', act: false, note: '' };
    if (r.claims.length)
      return { ...base, word: 'kept', tone: 'muted', glyph: '•', act: false, note: `claimed by ${r.claims.join(', ')}` };
    if (!r.byMacup)
      return { ...base, word: 'kept', tone: 'muted', glyph: '•', act: false, note: 'macup did not install it' };
    return { ...base, word: 'remove', tone: 'bad', glyph: '✖', act: true, note: `installed for ${def.name}` };
  });
  for (const name of v.surplus) {
    const key = def.lastKnown!.find((x) => nameOf(x) === name)!;
    rows.push({
      key,
      plugin: pluginOf(key.slice(0, key.indexOf(':')) as Target),
      name,
      word: 'remove',
      tone: 'bad',
      glyph: '✖',
      act: true,
      note: 'surplus: the definition no longer lists it',
    });
  }
  const n = (word: string) => rows.filter((r) => r.word === word).length;
  return {
    verb: 'uninstall',
    def,
    rows,
    summary: `${n('remove')} to remove, ${n('kept')} kept, ${n('not installed')} not installed`,
    effect: `Backs out ${def.name}: drops the name from applist.yaml (bundles:)`,
  };
}

/** The short state of a bundle, for a list row. */
export function stateOf(v: View): { glyph: string; text: string; tone: 'muted' | 'warn' | 'good' | 'accent' } {
  if (v.shadowed) return { glyph: '⊘', text: 'shadowed', tone: 'muted' };
  if (!v.adopted) return { glyph: '○', text: 'not adopted', tone: 'muted' };
  if (v.moved) return { glyph: '≠', text: `moved +${v.moved.added.length} −${v.moved.removed.length}`, tone: 'warn' };
  if (!v.realized) return { glyph: '◐', text: `${v.count.installed + v.count.outdated}/${v.rows.length} installed`, tone: 'accent' };
  return { glyph: '✔', text: 'fully realized', tone: 'good' };
}
