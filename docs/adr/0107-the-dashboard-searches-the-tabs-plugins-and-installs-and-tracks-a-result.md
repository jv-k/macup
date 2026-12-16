# ADR 0107: The Dashboard searches the tab's plugins, and installs and tracks a result

> Status: accepted · Date: 2026-12-16 · Deciders: John Valai

## Context

The owner wants to stop running `brew search` and `npm search` to find something new: one search in macup should find a package in any package manager, and install it.

The Dashboard already has a search and track overlay (ADR 0064, `apps/cli/src/dashboard/search.ts`). `alt+s` opens it. It searches one target at a time: on the ALL tab, and on a plugin with subtypes such as Homebrew, it first asks where to search. A result can only be tracked, and `macup all install` installs it later. Only `brew` and `npm` implement the plugin's optional `search()` (`apps/cli/src/plugins/types.ts`). A tab that cannot search says so on the activity line, and no control shows it.

The package managers differ in what they can search. Each check below was a read-only search for `ripgrep` or `slack` on 2026-12-16 (`docs/qa/search-install/findings.md`):

- `brew search`, `npm search --json`, `pnpm search`, `cargo search` and `mas search --json` each answer in about one second.
- `mas search --json` gives each app's ID, which an App Store entry needs to install on a new Mac (ADR 0090).
- npm and pnpm search the same registry, so they find the same packages.
- `pip search` no longer works: PyPI shut down the API it used. `go` has no search command, and pkg.go.dev has no public search API.
- `macup <plugin> install <name>` installs a package but does not track it.

## Decision

The search stays in the Dashboard, and the tab decides which plugins answer.

1. On a plugin's tab, the search asks that plugin. On the ALL tab, every plugin that can search answers at once, and the results are grouped by plugin. A slow or failing plugin shows its own line and does not hold back the others. The overlay asks no "where" question.
2. A plugin with subtypes follows the tab's Display card: All searches every subtype and labels each result with its subtype, and Formulas or Casks searches only that subtype.
3. Choosing a result opens a small window with two actions: Install and track, and Track only. Install and track runs the plugin's install for that name in the run window, as the Dashboard's other installs do, and on success tracks it under the subtype's applist key. Track only does what the overlay does today.
4. The App Store, cargo and pnpm plugins implement `search()`. The App Store result carries the app ID, so tracking writes `{ name, id }`.
5. On the ALL tab, a package that npm and pnpm both find shows under each. The group a result is chosen from decides the installer.
6. The Dashboard shows a Search control. On a tab where no plugin can search (pip, go, xcode, system), the control is greyed out and `alt+s` says why.

The command line gets no search command.

## Alternatives

- A `macup search <term>` command as well. The owner chose the Dashboard only: a search is a browsing task, and the Dashboard already shows results with the Info sidebar beside them.
- Keep the "where to search" picker on the ALL tab and for subtypes. It loses because it makes the reader know where a package lives, which is the question the search answers.
- Install only, or track only, as the one action. Install alone leaves the applist out of date, so a new Mac misses the package. Track alone needs a second step to install. The popup offers both, with install first.
- Show a package from the npm registry once on the ALL tab. It loses because the Dashboard would have to guess the installer, or ask in the popup. Two groups make the installer visible.
- Link pip and go results to pypi.org and pkg.go.dev, or look up an exact name. A link leaves the Dashboard, and an exact-name lookup finds only names the reader already knows. Greying the control out says plainly that these plugins cannot search.

## Consequences

- The ALL tab's search costs one network call for each plugin that can search, in parallel, so a search takes as long as the slowest plugin, or its timeout.
- The overlay loses its "pick" step. `search.ts` gains a fan-out over the tab's plugins and a results list grouped by plugin and subtype.
- Install and track joins two existing operations. A failed install tracks nothing, so the applist never claims a package the Mac does not have because of this action.
- An App Store install elevates (ADR 0101), so Install and track for an app asks for the password as any App Store install does.
- Three plugins gain `search()`, each with a parser and fixture tests. `mas search --json` must be recorded from mas 7 before the parser is written, as `mas info` was (#730).
- pip and go stay without search unless their registries offer a search API again.
- The search docs (`dashboard/packages.mdx`, Search and track) are rewritten when this ships.
- The work is #778 (search for the App Store, cargo and pnpm plugins), then #779 (the Dashboard). The owner chose to build both before the first release.
