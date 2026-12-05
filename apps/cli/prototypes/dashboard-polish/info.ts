// PROTOTYPE, throw away. Canned output of each backend's own info command, for
// the Info sidebar. macup has no info verb yet. The sidebar shows what one
// would print for the selected row.

import type { Pkg } from './data';

export interface Info {
  command: string;
  lines: string[];
}

export function infoFor(p: Pkg): Info {
  const v = p.installed || 'not installed';
  switch (p.backend) {
    case 'brew':
      return p.kind === 'cask'
        ? {
            command: `brew info --cask ${p.name}`,
            lines: [
              `==> ${p.name}: ${p.latest || v}`,
              `https://formulae.brew.sh/cask/${p.name}`,
              `Installed`,
              `/opt/homebrew/Caskroom/${p.name}/${v} (512.3MB)`,
              `From: homebrew/homebrew-cask`,
              `==> Name`,
              p.name,
              `==> Artifacts`,
              `${p.name}.app (App)`,
              `==> Analytics`,
              `install: 41,207 (30 days)`,
            ],
          }
        : {
            command: `brew info ${p.name}`,
            lines: [
              `==> ${p.name}: stable ${p.latest || v} (bottled)`,
              `https://formulae.brew.sh/formula/${p.name}`,
              `Installed`,
              `/opt/homebrew/Cellar/${p.name}/${v} (1,671 files, 53.9MB) *`,
              `  Poured from bottle on 2026-03-02`,
              `From: homebrew/homebrew-core`,
              `License: MIT`,
              `==> Dependencies`,
              `Required: gettext ✔, pcre2 ✔`,
              `==> Caveats`,
              `Shell completions are installed to`,
              `  /opt/homebrew/share/zsh/site-functions`,
              `==> Analytics`,
              `install: 152,331 (30 days)`,
            ],
          };
    case 'npm':
    case 'pnpm':
      return {
        command: `npm view ${p.name}`,
        lines: [
          `${p.name}@${p.latest || v} | MIT | deps: 4 | versions: 286`,
          `https://www.npmjs.com/package/${p.name}`,
          ``,
          `dist-tags:`,
          `latest: ${p.latest || v}`,
          `next: ${p.latest || v}-rc.1`,
          ``,
          `installed globally: ${v}`,
          `published 3 weeks ago`,
        ],
      };
    case 'pip':
      return {
        command: `pip show ${p.name}`,
        lines: [`Name: ${p.name}`, `Version: ${v}`, `Summary: A command line HTTP client`, `License: BSD`, `Location: ~/.local/lib/python3.12`, `Requires: requests, rich`, `Required-by:`],
      };
    case 'cargo':
      return {
        command: `cargo install --list`,
        lines: [`${p.name} v${v}:`, `    ${p.name}`, ``, `crates.io: ${p.latest || v}`],
      };
    case 'appstore':
      return {
        command: `mas info ${p.name}`,
        lines: [`${p.name} ${p.latest || v} [9.99 GBP]`, `By: Cultured Code GmbH & Co. KG`, `Released: 2026-11-18`, `Minimum OS: 13.0`, `Size: 32.4 MB`, `From: https://apps.apple.com/app/id904280696`],
      };
    default:
      return {
        command: `softwareupdate --list`,
        lines: [`Finding available software`, `* Label: ${p.name}`, `  Title: ${p.name}, Version: ${p.latest || v}, Recommended: YES`],
      };
  }
}
