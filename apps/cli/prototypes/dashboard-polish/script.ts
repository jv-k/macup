// PROTOTYPE, throw away. The canned output of the long windows: an update run,
// a doctor run and the help. Each builder returns window lines for a point in
// time, so the windows fill as if the work were running. Nothing runs.

export type Tone = 'ok' | 'warn' | 'bad' | 'run';

export type Line =
  | { k: 'blank' }
  | { k: 'head'; n?: string; title: string; right?: string }
  | { k: 'out'; text: string }
  | { k: 'res'; state: Tone; text: string }
  | { k: 'check'; state: Tone; name: string; text: string }
  | { k: 'detail'; text: string }
  | { k: 'fix'; text: string }
  | { k: 'text'; text: string; tone?: 'muted' | 'text' | 'good' | 'warn' | 'bad' }
  | { k: 'key'; key: string; text: string };

// A window's lines as plain text, for the clipboard: no colour, the same
// glyphs, and the rules as plain headings.
const TONE_GLYPH: Record<Tone, string> = { ok: '✔', warn: '!', bad: '✖', run: '…' };
export function lineText(l: Line): string {
  switch (l.k) {
    case 'blank':
      return '';
    case 'head':
      return `${l.n ? `${l.n}  ` : ''}${l.title}${l.right ? `  (${l.right})` : ''}`;
    case 'out':
      return `    ${l.text}`;
    case 'res':
      return `  ${TONE_GLYPH[l.state]} ${l.text}`;
    case 'check':
      return `  ${TONE_GLYPH[l.state]} ${l.name.padEnd(14)}${l.text}`;
    case 'detail':
      return `      ${l.text}`;
    case 'fix':
      return `      ↳ ${l.text}`;
    case 'text':
      return l.text;
    case 'key':
      return `  ${l.key.padEnd(12)}${l.text}`;
  }
}

// ---------- update ----------

interface Step {
  title: string;
  where: string;
  out: string[];
  res: { state: Tone; text: string };
}

const brew = (name: string, from: string, to: string, files: string, size: string): Step => ({
  title: `Upgrade ${name}  ${from} → ${to}`,
  where: 'brew formula',
  out: [
    `==> Fetching ${name}`,
    `==> Downloading https://ghcr.io/v2/homebrew/core/${name}/manifests/${to}`,
    '######################################################################## 100.0%',
    `==> Upgrading ${name} ${from} -> ${to}`,
    `==> Pouring ${name}--${to}.arm64_sequoia.bottle.tar.gz`,
    `/opt/homebrew/Cellar/${name}/${to}: ${files} files, ${size}`,
    `==> Running \`brew cleanup ${name}\`...`,
    `Removing: /opt/homebrew/Cellar/${name}/${from}... (${files} files, ${size})`,
  ],
  res: { state: 'ok', text: `Upgraded to ${to}` },
});

const STEPS: Step[] = [
  {
    title: 'Refresh Homebrew',
    where: 'brew',
    out: [
      '==> Updating Homebrew...',
      'Updated 2 taps (homebrew/core and homebrew/cask).',
      '==> New Formulae',
      'mise-en-place   tree-sitter-cli   zizmor',
      '==> Outdated Formulae',
      'fd   git   starship   tmux',
    ],
    res: { state: 'ok', text: 'Refreshed 2 taps' },
  },
  brew('git', '2.40.0', '2.43.0', '1,671', '53.9MB'),
  brew('fd', '9.0.0', '10.1.0', '14', '3.1MB'),
  brew('tmux', '3.4', '3.5a', '11', '1.2MB'),
  brew('starship', '1.20.1', '1.21.1', '9', '8.4MB'),
  {
    title: 'Upgrade firefox  120.0 → 121.0',
    where: 'brew cask',
    out: ['Firefox is open. An update now could close it while you work.'],
    res: { state: 'warn', text: 'Deferred until you quit Firefox' },
  },
  {
    title: 'Upgrade ghostty  1.0.1 → 1.1.0',
    where: 'brew cask',
    out: [
      '==> Downloading https://release.files.ghostty.org/1.1.0/Ghostty.dmg',
      '######################################################################## 100.0%',
      '==> Upgrading ghostty',
      "==> Backing App 'Ghostty.app' up to '/opt/homebrew/Caskroom/ghostty/1.0.1/Ghostty.app'",
      "==> Moving App 'Ghostty.app' to '/Applications/Ghostty.app'",
      '==> Purging files for version 1.0.1 of Cask ghostty',
    ],
    res: { state: 'ok', text: 'Upgraded to 1.1.0' },
  },
  {
    title: 'Upgrade eslint  9.39.2 → 10.2.0',
    where: 'npm global',
    out: [
      'npm install --global eslint@10.2.0',
      '',
      'changed 92 packages in 6s',
      '',
      '31 packages are looking for funding',
      '  run `npm fund` for details',
    ],
    res: { state: 'ok', text: 'Upgraded to 10.2.0' },
  },
  {
    title: 'Upgrade typescript  5.3.3 → 5.4.0',
    where: 'npm global',
    out: ['The applist pins typescript to 5.3. Version 5.4.0 is outside the pin.'],
    res: { state: 'warn', text: 'Withheld by the pin' },
  },
  {
    title: 'Upgrade turbo',
    where: 'pnpm global',
    out: [
      'pnpm add --global turbo@latest',
      ' ERR_PNPM_NO_GLOBAL_BIN_DIR  Unable to find the global bin directory',
      '',
      'Run "pnpm setup" to create it automatically, or set the global-bin-dir setting,',
      'or the PNPM_HOME env variable. The global bin directory should be in the PATH.',
    ],
    res: { state: 'bad', text: 'Failed with exit 1' },
  },
  {
    title: 'Install macOS Sequoia 15.4',
    where: 'system',
    out: [
      'macup asked for your password before the run started.',
      'Software Update Tool',
      '',
      'Finding available software',
      'Downloading macOS Sequoia 15.4',
      'Downloaded: macOS Sequoia 15.4',
      'Installing: 20.0%',
      'Installing: 60.0%',
      'Installing: 100.0%',
      'Done with macOS Sequoia 15.4',
      'You have installed one or more updates that require that you restart your computer.',
    ],
    res: { state: 'ok', text: 'Installed. Restart to finish.' },
  },
];

export const UPDATE_TOTAL = STEPS.length;

export function updateLines(ticks: number): {
  lines: Line[];
  done: boolean;
  current: number;
  label: string;
} {
  const lines: Line[] = [];
  let t = 0;
  let current = 0;
  for (const [i, s] of STEPS.entries()) {
    if (ticks < t) break;
    current = i;
    if (i) lines.push({ k: 'blank' });
    lines.push({ k: 'head', n: `${i + 1} / ${STEPS.length}`, title: s.title, right: s.where });
    lines.push({ k: 'blank' });
    t += 2;
    let shown = 0;
    for (const o of s.out) {
      if (ticks < t) break;
      lines.push({ k: 'out', text: o });
      shown++;
      t += 2;
    }
    if (shown < s.out.length || ticks < t + 3) {
      lines.push({ k: 'blank' });
      lines.push({ k: 'res', state: 'run', text: 'Running' });
      return { lines, done: false, current, label: s.title };
    }
    t += 3;
    lines.push({ k: 'blank' });
    lines.push({ k: 'res', state: s.res.state, text: s.res.text });
  }
  const n = (st: Tone) => STEPS.filter((s) => s.res.state === st).length;
  lines.push({ k: 'blank' });
  lines.push({ k: 'head', title: 'Summary', right: `${STEPS.length} actions` });
  lines.push({ k: 'blank' });
  lines.push({ k: 'res', state: 'ok', text: `${n('ok')} finished` });
  lines.push({ k: 'res', state: 'warn', text: '1 deferred: firefox, until you quit it' });
  lines.push({ k: 'res', state: 'warn', text: '1 withheld: typescript, by its pin to 5.3' });
  lines.push({ k: 'res', state: 'bad', text: '1 failed: turbo. Run pnpm setup, then try again.' });
  lines.push({ k: 'blank' });
  lines.push({ k: 'text', text: 'Restart your Mac to finish the macOS update.', tone: 'warn' });
  return { lines, done: true, current: STEPS.length, label: 'Finished' };
}

// ---------- doctor ----------

interface Check {
  group: string;
  state: Tone;
  name: string;
  text: string;
  details?: string[];
  fix?: string;
}

const CHECKS: Check[] = [
  { group: 'Environment', state: 'ok', name: 'macOS', text: '15.1 (24B83) on Apple M4 Pro' },
  { group: 'Environment', state: 'ok', name: 'Shell', text: '/bin/zsh 5.9' },
  {
    group: 'Environment',
    state: 'warn',
    name: 'PATH',
    text: 'Homebrew is not first on PATH',
    details: ['/usr/bin comes before /opt/homebrew/bin, so the system git and curl win.'],
    fix: 'Put /opt/homebrew/bin before /usr/bin in ~/.zprofile',
  },
  {
    group: 'Environment',
    state: 'ok',
    name: 'Xcode CLT',
    text: '15.3, at /Library/Developer/CommandLineTools',
  },
  {
    group: 'Environment',
    state: 'ok',
    name: 'Network',
    text: 'formulae.brew.sh and registry.npmjs.org answer',
  },
  { group: 'Environment', state: 'ok', name: 'Disk', text: '412 GB free of 994 GB' },
  { group: 'Applist', state: 'ok', name: 'File', text: '~/.config/macup/applist.yaml parses' },
  {
    group: 'Applist',
    state: 'warn',
    name: 'Unknown key',
    text: 'The key brew.taps is not part of the schema',
    details: ['macup ignores it. A typo can hide a package you meant to track.'],
    fix: 'Remove brew.taps, or move each tap into its formula name',
  },
  {
    group: 'Applist',
    state: 'warn',
    name: 'Duplicate',
    text: 'ripgrep is tracked twice',
    details: ['brew.formulas lists ripgrep and BurntSushi/ripgrep/ripgrep. Both name one package.'],
    fix: 'Run macup brew untrack BurntSushi/ripgrep/ripgrep',
  },
  { group: 'Plugins', state: 'ok', name: 'brew', text: '4.4.6, 48 installed, 13 tracked' },
  { group: 'Plugins', state: 'ok', name: 'npm', text: '10.9.0, 6 installed, 4 tracked' },
  {
    group: 'Plugins',
    state: 'bad',
    name: 'pnpm',
    text: 'The list probe failed with exit 1',
    details: [
      'pnpm list --global --json',
      'ERR_PNPM_NO_GLOBAL_BIN_DIR  Unable to find the global bin directory',
    ],
    fix: 'Run pnpm setup, then open a new shell',
  },
  { group: 'Plugins', state: 'ok', name: 'pip', text: '24.3, 2 installed, 1 tracked' },
  { group: 'Plugins', state: 'ok', name: 'cargo', text: '1.83.0, 2 installed, 2 tracked' },
  {
    group: 'Plugins',
    state: 'ok',
    name: 'appstore',
    text: 'mas 1.8.6, signed in to the App Store',
  },
  { group: 'Plugins', state: 'ok', name: 'go', text: 'go 1.23.4, GOBIN is on PATH' },
  {
    group: 'Plugins',
    state: 'ok',
    name: 'xcode',
    text: 'Xcode 15.2 and the Command Line Tools found',
  },
  {
    group: 'Plugins',
    state: 'ok',
    name: 'system',
    text: 'softwareupdate answers, 1 update pending',
  },
  { group: 'Bundles', state: 'ok', name: 'base', text: 'Adopted, 12 packages, in step' },
  { group: 'Bundles', state: 'ok', name: 'cli', text: 'Adopted, 6 packages, in step' },
  {
    group: 'Bundles',
    state: 'warn',
    name: 'web',
    text: 'Dangling. The source is gone. macup uses the last-known set.',
    details: ['https://example.com/bundles/web.yaml answered 404 on 2026-12-03.'],
    fix: 'Run macup bundle update web, or back it out with macup bundle uninstall web',
  },
  { group: 'Cache', state: 'ok', name: 'Bundles', text: '3 entries, 48 KB' },
  { group: 'Cache', state: 'ok', name: 'Log', text: '~/Library/Logs/macup/macup.jsonl, 2.1 MB' },
];

export function doctorLines(ticks: number): { lines: Line[]; done: boolean; total: number } {
  const shown = Math.min(CHECKS.length, Math.floor(ticks / 2));
  const done = shown === CHECKS.length;
  const seen = CHECKS.slice(0, shown);
  const n = (st: Tone) => seen.filter((c) => c.state === st).length;
  const lines: Line[] = [];
  lines.push(
    done
      ? {
          k: 'text',
          text: `${n('ok')} passed, ${n('warn')} warnings, ${n('bad')} error`,
          tone: n('bad') ? 'bad' : 'warn',
        }
      : { k: 'res', state: 'run', text: `Running check ${shown + 1} of ${CHECKS.length}` },
  );
  const groups = [...new Set(CHECKS.map((c) => c.group))];
  for (const g of groups) {
    const mine = CHECKS.filter((c) => c.group === g);
    const visible = mine.filter((c) => seen.includes(c));
    if (!visible.length && !mine.some((c) => CHECKS.indexOf(c) === shown)) continue;
    lines.push({ k: 'blank' });
    lines.push({ k: 'head', title: g, right: `${mine.length} checks` });
    lines.push({ k: 'blank' });
    for (const c of mine) {
      const i = CHECKS.indexOf(c);
      if (i > shown) break;
      if (i === shown) {
        if (!done) lines.push({ k: 'check', state: 'run', name: c.name, text: 'Checking' });
        break;
      }
      lines.push({ k: 'check', state: c.state, name: c.name, text: c.text });
      for (const d of c.details ?? []) lines.push({ k: 'detail', text: d });
      if (c.fix) lines.push({ k: 'fix', text: c.fix });
      if (c.details || c.fix) lines.push({ k: 'blank' });
    }
    if (lines[lines.length - 1].k === 'blank') lines.pop();
  }
  return { lines, done, total: CHECKS.length };
}

// ---------- help ----------

const HELP: [string, [string, string][]][] = [
  [
    'Move around',
    [
      ['tab', 'Next plugin tab'],
      ['shift+tab', 'Previous plugin tab'],
      ['1 to 9', 'Open a plugin tab directly'],
      ['↑ ↓  j k', 'Move the cursor one row'],
      ['PgUp PgDn', 'Move the cursor one page'],
      ['a', 'Switch between Tracked and All installed'],
      ['/', 'Filter the rows by name'],
    ],
  ],
  [
    'Act on packages',
    [
      ['space', 'Mark the row, then move to the next row'],
      ['enter', 'Show the actions for the marked rows, or for the row at the cursor'],
      ['u', 'Update the marked rows, or the row at the cursor'],
      ['U', 'Update everything that is outdated in this tab, after you confirm'],
      ['y n', 'Answer a confirm dialog: yes or no'],
      ['enter r', 'Reinstall: remove and install the same version again'],
      [
        'enter d',
        'Uninstall from this Mac, after you confirm. A tracked package stays in the applist',
      ],
      ['i', 'Install the row at the cursor'],
      ['t', 'Track or untrack the row'],
      ['s', "Search the plugin's source for a new package"],
      ['r', 'Check every plugin again'],
    ],
  ],
  [
    'Windows',
    [
      ['D', 'Check the setup and show how to fix it'],
      ['I', "Show or hide the plugin's info for the row"],
      ['S', 'Show the facts about this Mac'],
      ['A', 'Show the version, the author and the homepage'],
      ['o', 'Show the output of the last run'],
      ['?', 'Show this help'],
      ['esc', 'Close the window on top, clear the filter or clear the marks'],
    ],
  ],
  [
    'Look',
    [
      ['c', 'Next theme. macup saves it as your theme in the applist'],
      ['C', 'Previous theme'],
    ],
  ],
  [
    'Inside a window',
    [
      ['↑ ↓  j k', 'Scroll one line'],
      ['PgUp PgDn', 'Scroll one page'],
      ['g', 'Go to the top'],
      ['G', 'Go to the end and follow new output'],
      ['r', 'Run doctor again'],
      ['y', 'Copy the finished update to the clipboard'],
      ['s', 'In About: open macup on GitHub, to star it'],
    ],
  ],
  [
    'The mouse',
    [
      ['click', 'Open a tab, move the cursor, switch the section, press a button'],
      ['wheel', 'Scroll the card or window under the pointer'],
      ['click outside', 'Close the window on top'],
    ],
  ],
  ['Leave', [['q', 'Quit and print what changed to the scrollback']]],
];

// What macup is and does, at the top of the help.
const ABOUT_TEXT = [
  'macup installs bundles of apps and tools for your workflows, and keeps every package and app on your Mac up to date from one place. Each source has a plugin: Homebrew, npm, pnpm, pip, Go, Cargo, the App Store, Xcode and macOS updates.',
  'You list the packages that you care about in one file, the applist. macup calls them tracked. It asks each plugin for the installed and the latest versions, shows what is out of date, and updates what you choose. A pin sets the highest version that macup can install for a package. A skip list leaves a package alone. A bundle is a named set of packages that you can install on a new Mac in one step.',
  'This Dashboard shows the same packages as the command line and runs the same installs and updates. Every action here also works as a command, for example macup brew update or macup doctor.',
];

export function helpLines(): Line[] {
  const lines: Line[] = [{ k: 'head', title: 'About macup' }, { k: 'blank' }];
  ABOUT_TEXT.forEach((p, i) => {
    if (i) lines.push({ k: 'blank' });
    lines.push({ k: 'text', text: p, tone: 'text' });
  });
  for (const [title, keys] of HELP) {
    lines.push({ k: 'blank' });
    lines.push({ k: 'head', title });
    lines.push({ k: 'blank' });
    for (const [key, text] of keys) lines.push({ k: 'key', key, text });
  }
  return lines;
}
