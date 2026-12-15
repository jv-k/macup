/**
 * How to install each command a built-in plugin requires (#739). One table,
 * keyed by command, so every place that names a missing command reads the
 * same hint: a plugin's check, `macup plugins`, the wizard, the dashboard,
 * doctor and the not-on-PATH line of `diff`, `outdated` and `all`. A command
 * that ships with macOS has no hint.
 *
 * @module
 */

/** How to install one command: a page to install it from, or a command that installs it. */
export type InstallHint = { readonly from: string } | { readonly run: string };

/** The install hint for each command a built-in plugin requires, by command name. */
export const INSTALL_HINTS: Readonly<Record<string, InstallHint>> = {
  brew: { from: 'https://brew.sh' },
  npm: { run: 'brew install node' },
  pnpm: { run: 'brew install pnpm' },
  pip3: { run: 'brew install python' },
  go: { run: 'brew install go' },
  cargo: { from: 'https://rustup.rs' },
  mas: { run: 'brew install mas' },
};

const code = (text: string): string => `\`${text}\``;

/** Leaves a command unquoted, for output that quotes nothing: `macup plugins` and the dashboard. */
export const unquoted = (text: string): string => text;

/**
 * The way to install a command, after "install it": `from https://brew.sh`,
 * or `` with `brew install go` ``. `quote` marks the command, in backticks
 * unless the surrounding output uses none.
 */
export function installWay(hint: InstallHint, quote: (text: string) => string = code): string {
  return 'from' in hint ? `from ${hint.from}` : `with ${quote(hint.run)}`;
}

/** `text`, then `(install <way>)` when there is a hint: `` `go` was not found on PATH (install with `brew install go`) ``. */
export function withHint(
  text: string,
  hint: InstallHint | undefined,
  quote: (text: string) => string = code,
): string {
  return hint === undefined ? text : `${text} (install ${installWay(hint, quote)})`;
}

/** Each of `bins` as not on PATH, each with its hint from the table: `` `go` not on PATH (install with `brew install go`) ``. */
export function notOnPath(bins: readonly string[]): string {
  return bins.map((bin) => withHint(`${code(bin)} not on PATH`, INSTALL_HINTS[bin])).join(', ');
}
