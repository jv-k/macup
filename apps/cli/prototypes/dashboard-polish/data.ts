// PROTOTYPE, throw away. Fixture data: backends, packages, doctor checks and
// system facts. Nothing here runs a backend.

export type State = 'current' | 'outdated' | 'failed' | 'missing';

export interface Pkg {
  name: string;
  backend: string;
  kind: string;
  installed: string;
  latest: string;
  pin: string;
  state: State;
  tracked: boolean;
}

export interface Backend {
  id: string;
  label: string;
  loadMs: number;
  fails?: boolean;
}

export const BACKENDS: Backend[] = [
  { id: 'brew', label: 'Brew', loadMs: 2600 },
  { id: 'npm', label: 'npm', loadMs: 1100 },
  { id: 'pnpm', label: 'pnpm', loadMs: 900, fails: true },
  { id: 'pip', label: 'pip', loadMs: 1500 },
  { id: 'go', label: 'Go', loadMs: 1300 },
  { id: 'cargo', label: 'Cargo', loadMs: 1800 },
  { id: 'appstore', label: 'App Store', loadMs: 2100 },
  { id: 'xcode', label: 'Xcode', loadMs: 700 },
  { id: 'system', label: 'System', loadMs: 3000 },
];

const row = (
  name: string,
  backend: string,
  kind: string,
  installed: string,
  latest: string,
  state: State,
  tracked: boolean,
  pin = '',
): Pkg => ({ name, backend, kind, installed, latest, pin, state, tracked });

export const PACKAGES: Pkg[] = [
  row('git', 'brew', 'formula', '2.40.0', '2.43.0', 'outdated', true),
  row('ripgrep', 'brew', 'formula', '14.0.0', '14.0.0', 'current', true),
  row('fd', 'brew', 'formula', '9.0.0', '10.1.0', 'outdated', true),
  row('jq', 'brew', 'formula', '1.6', '1.7.1', 'outdated', false),
  row('curl', 'brew', 'formula', '8.0.0', '8.0.0', 'current', false),
  row('gh', 'brew', 'formula', '2.62.0', '2.62.0', 'current', true),
  row('bat', 'brew', 'formula', '0.24.0', '0.24.0', 'current', true),
  row('eza', 'brew', 'formula', '0.18.2', '0.20.1', 'outdated', false),
  row('neovim', 'brew', 'formula', '0.10.2', '0.10.2', 'current', true, '0.10'),
  row('tmux', 'brew', 'formula', '3.4', '3.5a', 'outdated', true),
  row('wget', 'brew', 'formula', '1.24.5', '1.24.5', 'current', false),
  row('zoxide', 'brew', 'formula', '0.9.4', '0.9.6', 'outdated', false),
  row('starship', 'brew', 'formula', '1.20.1', '1.21.1', 'outdated', true),
  row('firefox', 'brew', 'cask', '120.0', '121.0', 'outdated', true),
  row('visual-studio-code', 'brew', 'cask', '1.85.0', '1.85.0', 'current', true),
  row('raycast', 'brew', 'cask', '1.86.0', '1.86.0', 'current', false),
  row('ghostty', 'brew', 'cask', '1.0.1', '1.1.0', 'outdated', true),
  row('docker', 'brew', 'cask', '4.36.0', '4.36.0', 'current', false),
  row('typescript', 'npm', 'global', '5.3.3', '5.4.0', 'outdated', true, '5.3'),
  row('nodemon', 'npm', 'global', '3.0.1', '3.0.1', 'current', false),
  row('eslint', 'npm', 'global', '9.39.2', '10.2.0', 'outdated', true),
  row('prettier', 'npm', 'global', '3.3.3', '3.3.3', 'current', true),
  row('turbo', 'pnpm', 'global', '', '', 'failed', true),
  row('httpie', 'pip', 'package', '3.2.2', '3.2.4', 'outdated', true),
  row('black', 'pip', 'package', '24.4.2', '24.4.2', 'current', false),
  row('cargo-edit', 'cargo', 'crate', '0.12.3', '0.13.0', 'outdated', true),
  row('tokei', 'cargo', 'crate', '12.1.2', '12.1.2', 'current', true),
  row('1Password 7', 'appstore', 'app', '7.9.11', '7.9.11', 'current', true),
  row('Things 3', 'appstore', 'app', '3.20.1', '3.21', 'outdated', true),
  row('Xcode', 'xcode', 'app', '15.2', '15.4', 'outdated', true),
  row('Command Line Tools', 'xcode', 'clt', '15.3', '15.3', 'current', true),
  row('gopls', 'go', 'binary', '0.16.2', '0.17.1', 'outdated', true),
  row('golangci-lint', 'go', 'binary', '1.62.2', '1.62.2', 'current', true),
  row('macOS Sequoia 15.4', 'system', 'update', '', '15.4', 'outdated', true),
];

export interface Check {
  group: 'Environment' | 'Plugins' | 'Bundles';
  state: 'ok' | 'warn' | 'error';
  name: string;
  message: string;
  fix?: string;
}

export const DOCTOR: Check[] = [
  { group: 'Environment', state: 'ok', name: 'node', message: 'v22.11.0' },
  {
    group: 'Environment',
    state: 'warn',
    name: 'PATH',
    message: 'Homebrew is not first on PATH',
    fix: 'Put /opt/homebrew/bin before /usr/bin',
  },
  {
    group: 'Environment',
    state: 'ok',
    name: 'Applist',
    message: '~/.config/macup/applist.yaml is valid',
  },
  { group: 'Plugins', state: 'ok', name: 'brew', message: '4.4.6, 48 installed' },
  { group: 'Plugins', state: 'ok', name: 'npm', message: '10.9.0, 6 installed' },
  {
    group: 'Plugins',
    state: 'error',
    name: 'pnpm',
    message: 'The list probe failed with exit 1',
    fix: 'Run pnpm setup, then open a new shell',
  },
  { group: 'Plugins', state: 'ok', name: 'mas', message: '1.8.6, signed in' },
  { group: 'Bundles', state: 'ok', name: 'base', message: 'Adopted, 12 packages, in step' },
  {
    group: 'Bundles',
    state: 'warn',
    name: 'web',
    message: 'Dangling: the source is gone, the last-known set is in use',
    fix: 'Run macup bundle update web',
  },
];

export const SYSTEM: [string, string][] = [
  ['macOS', 'macOS 15.1 (24B83)'],
  ['Model', 'Mac16,11'],
  ['Chip', 'Apple M4 Pro (arm64)'],
  ['Memory', '24 GB'],
  ['Disk', '412 GB free of 994 GB'],
  ['Shell', '/bin/zsh'],
  ['Terminal', 'Ghostty 1.1.0, 120x40'],
  ['macup', '1.0.0'],
  ['Backends', 'brew 4.4.6, npm 10.9.0, pip 24.3'],
];
