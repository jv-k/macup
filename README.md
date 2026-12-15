# macup

macup installs bundles of apps and tools for your workflows, and keeps every package and app on your Mac up to date from one place. It is for developers who install with several package managers on one Mac: Homebrew, npm, pnpm, pip, Go, Cargo, the Mac App Store, Xcode and macOS updates sit behind one set of commands.

Read the documentation at [macup-docs.vercel.app](https://macup-docs.vercel.app).

<p align="center">
  <img src="https://raw.githubusercontent.com/jv-k/macup/main/img/dashboard.gif" alt="the macup dashboard: the Homebrew tab, with two outdated formulas marked and updated" width="640">
</p>

After the first-run wizard, `macup` with no arguments opens the dashboard: every package you track, across every plugin, with the verbs one key away. Its Settings window (`alt+,`) turns plugins off and on, and sets the theme, the pill style and notifications. [The dashboard](https://macup-docs.vercel.app/docs/dashboard) covers every key.

## What macup does

- **One view of the whole machine.** [`macup outdated`](https://macup-docs.vercel.app/docs/guides/checking-outdated) asks every plugin at once and shows the answer in one pane. A plugin that cannot answer is reported, so a broken check never looks like a clean result.
- **Nine plugins, one vocabulary.** Every plugin takes the same `list`, `install` and `update`, and `macup all update` runs them together. A failure in one plugin does not stop the others.
- **Your setup in one file.** The [applist](https://macup-docs.vercel.app/docs/guides/configuration) records what you track. `macup init` writes it from what is already installed. Commit it, and a new Mac is `macup all install` away.
- **Bundles.** A [bundle](https://macup-docs.vercel.app/docs/guides/bundles) is a named set of packages across plugins. `macup bundle install <name>` installs one, and the first-run wizard offers starter bundles.
- **Updates you control.** [Pins and skips](https://macup-docs.vercel.app/docs/concepts/selective-updates) hold one package back without blocking the rest of the run. `--dry-run` prints every command and runs none of them.
- **Every applist change can be undone.** macup backs up the applist before each change. `macup undo` shows a diff and reverts the latest change, and `macup restore` puts back an earlier backup.
- **Built for scripts.** `outdated`, `diff`, `doctor` and each plugin's `list`, `install` and `update` take `--json` and write only JSON to stdout. `macup check` exits 1 when anything is outdated, so it can gate a cron job or a CI step. See [Scripting](https://macup-docs.vercel.app/docs/guides/scripting).
- **It tells you when to act.** `eval "$(macup init zsh)"` prints one line in a new shell when something is outdated, and nothing when the Mac is current. `macup schedule install` checks every day through launchd and sends a notification. `macup doctor` checks the environment, the applist and its backups, the plugins, the tracked packages, the bundles, the shell integration and the cache, then says what to fix.

## What macup changes on your Mac

macup changes packages only when you run an `install`, `update` or `bundle uninstall` command, or `undo --run`, or start one of them in the dashboard or the first-run wizard. Other commands that write, such as `track`, `init`, `schedule install` and `install-completions`, change only the applist or add the launchd job or the completion file they name. `macup all update` updates every outdated package, tracked or not, and installs macOS updates. It shows the plan and asks before it starts. The `appstore`, `xcode` and `system` plugins install and update as root, so macup asks for your password once before they start. Backups restore the applist, not package versions. `macup undo --run` puts back the packages of the last update run, for npm, pnpm and pip only. The [Safety model](https://macup-docs.vercel.app/docs/concepts/safety-model) says what each guard protects.

## Install

macup needs macOS 13.0 (Ventura) or later. Install macup with Homebrew. Homebrew installs one binary that needs no Node, with tab completion for zsh, bash and fish:

```bash
brew install jv-k/tap/macup
```

On a Mac that has Node, you can install it with npm. npm installs the same binary, and Node starts it:

```bash
npm i -g macup
```

[Installation](https://macup-docs.vercel.app/docs/getting-started/installation) gives the other ways: pnpm, bun, npx and the release binary. Each plugin needs its own command on your PATH, such as `brew` or `mas`. With any install other than Homebrew, `macup install-completions` adds tab completion, and [Shell completions](https://macup-docs.vercel.app/docs/guides/shell-completions) gives the `$fpath` step for zsh. `macup self-update` updates macup through the package manager that installed it.

To set up a whole Mac, from a Mac in use, a clean Mac or your dotfiles, follow [Set up macup](https://macup-docs.vercel.app/docs/getting-started/set-up).

## Quick start

```bash
macup                         # the setup wizard on the first run, which tracks what is installed, then the dashboard
macup init --dry-run          # the same scan on the command line, as a preview that writes nothing
macup outdated                # what is outdated, across every plugin
macup brew update --dry-run   # the commands that update your tracked formulas (add --cask for casks)
macup all update              # update every outdated package, tracked or not, and install macOS updates
macup brew track ripgrep      # track a package in the applist, without installing it
```

`macup setup` opens the wizard again. `--dry-run` previews a change, `--debug` traces every command, and `--log <file>` records each run as JSON lines. [Set up macup](https://macup-docs.vercel.app/docs/getting-started/set-up) walks through your first update, pins and skips, and `macup undo --run`.

<p align="center">
  <img src="https://raw.githubusercontent.com/jv-k/macup/main/img/demo.gif" alt="macup demo: plugins, brew track, npm pin, config" width="640">
</p>

## Plugins

macup has nine plugins: `brew`, `npm`, `pnpm`, `pip`, `go`, `cargo`, `appstore`, `xcode` and `system`. `macup all` runs `list`, `install` and `update` across them at once. It leaves out a plugin you turn off, or set to Not in all in the dashboard's Settings. `macup plugins` shows which plugins can run on your Mac, and says how to install a missing command. The [Plugins reference](https://macup-docs.vercel.app/docs/reference/plugins) gives each plugin's commands and flags.

<p align="center">
  <img src="https://raw.githubusercontent.com/jv-k/macup/main/img/screenshot.png" alt="macup --help" width="640">
</p>

## Contributing

[CONTRIBUTING.md](https://github.com/jv-k/macup/blob/main/CONTRIBUTING.md) covers the development setup, the checks to run before a pull request, and how to add a plugin.

## License

MIT. See [LICENSE.md](https://github.com/jv-k/macup/blob/main/LICENSE.md).
