// PROTOTYPE, throw away. Fixture state for the dashboard layouts: no real
// backend runs. Probes and updates are timers that stream canned lines.

export type BackendId = 'brew' | 'npm' | 'pnpm' | 'pip' | 'appstore' | 'xcode' | 'system';

export interface Backend {
  id: BackendId;
  label: string;
  available: boolean;
  probeMs: number;
}

export const BACKENDS: Backend[] = [
  { id: 'brew', label: 'Homebrew', available: true, probeMs: 2600 },
  { id: 'npm', label: 'npm globals', available: true, probeMs: 900 },
  { id: 'pnpm', label: 'pnpm globals', available: true, probeMs: 1300 },
  { id: 'pip', label: 'pip', available: false, probeMs: 300 },
  { id: 'appstore', label: 'App Store', available: true, probeMs: 3400 },
  { id: 'xcode', label: 'Xcode', available: true, probeMs: 700 },
  { id: 'system', label: 'macOS', available: true, probeMs: 4200 },
];

export type Currency = 'current' | 'outdated' | 'unknown';

export interface Pkg {
  key: string;
  backend: BackendId;
  subtype?: string;
  name: string;
  installed: string;
  latest: string;
  currency: Currency;
  pin?: string;
  skipped?: boolean;
  elevates?: boolean;
  failsWith?: string;
}

export type Probe = 'idle' | 'checking' | 'done' | 'unavailable';
export type Run = 'queued' | 'running' | 'done' | 'failed';

type Row = [string, string, string, Currency, Partial<Pkg>?];

const rows = (backend: BackendId, subtype: string | undefined, list: Row[]): Pkg[] =>
  list.map(([name, installed, latest, currency, extra]) => ({
    key: `${backend}:${subtype ?? ''}:${name}`,
    backend,
    subtype,
    name,
    installed,
    latest,
    currency,
    ...extra,
  }));

export const PACKAGES: Pkg[] = [
  ...rows('brew', 'formula', [
    ['git', '2.47.0', '2.48.1', 'outdated'],
    ['node', '23.1.0', '23.1.0', 'current'],
    ['ripgrep', '14.1.0', '14.1.1', 'outdated'],
    ['jq', '1.7.1', '1.7.1', 'current', { pin: '1.7' }],
    ['gh', '2.62.0', '2.63.2', 'outdated'],
    ['fd', '10.2.0', '10.2.0', 'current'],
    ['bat', '0.24.0', '0.24.0', 'current'],
    ['fzf', '0.56.3', '0.57.0', 'outdated'],
    ['neovim', '0.10.2', '0.10.2', 'current'],
    ['shellcheck', '0.10.0', '0.10.0', 'current'],
    ['uv', '0.5.4', '0.5.11', 'outdated'],
    ['python@3.13', '3.13.0', '3.13.1', 'outdated', { pin: '3.13' }],
    ['postgresql@16', '16.4', '16.6', 'outdated', { skipped: true }],
  ]),
  ...rows('brew', 'cask', [
    ['ghostty', '1.0.0', '1.0.0', 'current'],
    ['visual-studio-code', '1.95.3', '1.96.0', 'outdated'],
    ['raycast', '1.87.0', '1.87.0', 'current'],
    ['orbstack', '1.8.2', '1.9.0', 'outdated'],
    ['1password', '8.10.54', '?', 'unknown'],
  ]),
  ...rows('npm', undefined, [
    ['typescript', '5.7.2', '5.7.2', 'current'],
    ['vercel', '39.1.1', '39.2.2', 'outdated'],
    ['npm-check-updates', '17.1.11', '17.1.11', 'current'],
    ['@anthropic-ai/claude-code', '2.1.0', '2.2.0', 'outdated'],
  ]),
  ...rows('pnpm', undefined, [
    [
      'turbo',
      '2.3.0',
      '2.3.3',
      'outdated',
      { failsWith: 'ERR_PNPM_EACCES  EACCES: permission denied, mkdir /usr/local/lib/pnpm' },
    ],
    ['@biomejs/biome', '1.9.4', '1.9.4', 'current'],
  ]),
  ...rows('appstore', undefined, [
    ['Xcode', '16.1', '16.2', 'outdated'],
    ['Things 3', '3.21.6', '3.21.6', 'current'],
    ['Amphetamine', '5.3.2', '5.3.2', 'current'],
    ['Magnet', '2.14.0', '?', 'unknown'],
  ]),
  ...rows('xcode', undefined, [['Command Line Tools', '16.1', '16.1', 'current']]),
  ...rows('system', undefined, [
    ['macOS Sequoia', '15.1.1', '15.2', 'outdated', { elevates: true }],
  ]),
];

export interface DoctorCheck {
  level: 'ok' | 'warn' | 'error';
  text: string;
  detail?: string;
}

export const DOCTOR: { section: string; checks: DoctorCheck[] }[] = [
  {
    section: 'Backends',
    checks: [
      { level: 'ok', text: 'brew 4.4.9 on PATH' },
      { level: 'ok', text: 'npm 10.9.0 on PATH' },
      { level: 'ok', text: 'pnpm 9.15.0 on PATH' },
      { level: 'warn', text: 'pip is not on PATH', detail: 'pip backend skipped; install python3 to enable it' },
      { level: 'ok', text: 'mas 1.8.7 on PATH' },
    ],
  },
  {
    section: 'Applist',
    checks: [
      { level: 'ok', text: '~/.config/macup/applist.yaml is valid' },
      {
        level: 'warn',
        text: 'pin on jq cannot be evaluated',
        detail: 'brew reports 1.7.1_1, which is not semver; the pin is not enforced',
      },
      { level: 'ok', text: '30 packages tracked across 6 backends' },
    ],
  },
  {
    section: 'Data integrity',
    checks: [
      { level: 'ok', text: 'no tracked package is missing from its backend' },
      { level: 'error', text: '1 tracked cask is not installed', detail: 'orbstack: run `macup brew install orbstack`' },
    ],
  },
];

// Canned backend output for a simulated update.
export function streamFor(p: Pkg): string[] {
  switch (p.backend) {
    case 'brew':
      return [
        `==> Fetching downloads for: ${p.name}`,
        `==> Downloading https://ghcr.io/v2/homebrew/core/${p.name}/manifests/${p.latest}`,
        `==> Upgrading ${p.name}`,
        `  ${p.installed} -> ${p.latest}`,
        `==> Pouring ${p.name}--${p.latest}.arm64_sequoia.bottle.tar.gz`,
        `/opt/homebrew/Cellar/${p.name}/${p.latest}: 112 files, 4.1MB`,
      ];
    case 'npm':
      return [`npm install -g ${p.name}@${p.latest}`, '', 'changed 1 package in 2s'];
    case 'pnpm':
      return [`pnpm add -g ${p.name}@${p.latest}`, 'Progress: resolved 1, reused 0, downloaded 1'];
    case 'appstore':
      return [`==> Downloading ${p.name} (${p.latest})`, '==> Installing', `==> Installed ${p.name}`];
    case 'system':
      return [
        `Software Update Tool`,
        `Downloading ${p.name} ${p.latest}`,
        'Downloaded: 42.0%',
        'Downloaded: 100.0%',
        `Done with ${p.name} ${p.latest}`,
      ];
    default:
      return [`updating ${p.name}`];
  }
}
