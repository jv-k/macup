# ADR 0094: A plugin may declare an info operation, and the info verb runs it

> Status: accepted · Date: 2026-12-06 · Deciders: John Valai

## Context

The owner's Dashboard design (#444, loop 2.5) adds an Info sidebar that shows what a backend says about the package at the cursor: `brew info`, `npm view`, `pip show` (#497). macup had no way to ask a backend that. The `Plugin` interface had verbs that list and change packages, and queries with no verb of their own (`search`, `changes`, `leaves`), each signalled by method presence (ADR 0039).

Every built-in backend but two has such a command. Homebrew has `brew info`, which takes `--cask` for a cask. npm and pnpm have `view`, pip has `show`, cargo has `info`, and mas has `info`, which takes an App Store id rather than a name. go has nothing keyed by an import path, so the owner chose `go version -m` on the binary `go install` put on disk. `xcode-select` and `softwareupdate` have no command that describes one package.

The sidebar is not the only reader. A person at a terminal wants the same answer without opening the Dashboard, and macup's rule is that the Dashboard and the command line run the same operations (ADR 0054).

## Decision

`Plugin` gains an optional `info(ctx, ref)` operation. It runs the backend's info command for one package as a query through `ExecRunner`, and answers `PackageInfo`: the command line as a person would type it, and what it printed on stdout as lines. A non-zero exit throws an error that names the command. The helper `runInfo` in `plugins/helpers.ts` runs the command, so each plugin names only its argv. (Amended below: the plugin works out the command, and the host runs it.)

`info` has a verb, so its signal is a capability flag, as `install` and `update` have, and not method presence. `PluginCapabilities.info` is optional, and absent means false, so a manifest with no info command needs no edit. The conformance suite holds every built-in's flag and method together.

`macup <plugin> info <name>` is a verb in the catalogue in `cli/surface.ts`, admitted by the capability, so help and completions show it only where the plugin declares it. Its Subtype default is `every`: with no subtype flag, the backend's own command finds the name in any subtype, as `brew info` finds a cask. `--json` prints `{ name, command, lines }`. The operation `packageInfo` in `plugins/operations.ts` runs `check()`, then `info`, for both the verb and the Dashboard.

Each built-in's command is its own. Homebrew runs `brew info` for a formula and `brew info --cask` for a cask. npm runs `npm view`, pnpm `pnpm view`, pip `pip3 show` and cargo `cargo info`. The App Store runs `mas info <id>`, and a name typed on the command line takes the id `mas list` gives it. go runs `go version -m` on the binary whose import path is the package. Xcode and System declare no info.

## Alternatives

- **Method presence as the signal, as `search` has.** It follows ADR 0039's rule for queries, but `pluginSurface` reads only the manifest, so the surface could not tell which plugins offer the verb without taking the plugin as well. A verb is what the capability set exists to render.
- **A required `info` flag in every manifest.** Every other capability is required. It would make thirty test manifests declare `info: false`, and the absence of a command is the case worth no line.
- **Return the command before it runs, so the sidebar shows it under its spinner.** go knows its command only after it lists the install directory, and the App Store only after `mas list` when the ref has no id. A second operation that names the command would run those reads twice. Rejected at first. The amendment below chooses it in a form that runs each read once.
- **A verb that renders the backend's output in macup's own format.** Each backend prints a different shape, and the owner asked for the backend's own words.

## Consequences

- A plugin author adds one method, its argv through `runInfo`, and `info: true` in the manifest. No edit to dispatch, help or completions. The amendment below makes the method answer the command, and the host runs it.
- The command line shows the command only when the result arrives, so the sidebar shows a spinner, not the command, while it runs. The amendment below replaces this: the sidebar shows the command, with the spinner under it.
- The output is the backend's, unparsed, so macup promises nothing about its shape, and a backend that changes its format changes what macup shows.
- `go version -m` needs the install directory listed first, so go's info costs two more queries than the other backends' do.
- `mas info` reads the App Store's lookup service, so the App Store's info fails offline.

## Amendment: the command shows before it runs (2026-12-06)

The owner overturned the rejection of "Return the command before it runs" on 2026-12-06. The Info sidebar shows its command line, a faint `$` and then the command, before the command runs, with the spinner under it while it runs, and then the output.

The operation splits in two, and no lookup runs twice:

- `Plugin.info` becomes `Plugin.infoCommand(ctx, ref)`. It answers an `InfoCommand`, the `cmd`, the `args` and any `env`, and does not run it. Any lookup the command needs runs here, once: go lists its install directory, and the App Store runs `mas list` when the ref has no id. It throws `ErrInfoFailed` when it cannot name the package. The `info` capability and the conformance rule that holds the flag and the method together are unchanged.
- The host runs the command. `resolveInfoCommand` in `plugins/operations.ts` runs `check()` and then the plugin's `infoCommand`. `runInfoCommand` runs the command as a query through `ExecRunner` and answers `PackageInfo`, with the failure rule `runInfo` had: `ErrInfoFailed` naming the command and the backend's bounded message, and the trailing blank lines dropped. `runInfo` is gone. `packageInfo` runs the two steps one after the other, so `macup <plugin> info` prints what it printed before.
- The Dashboard runs the two steps apart. While the command is worked out, the sidebar shows the spinner alone. Once it is known, the sidebar shows the command and the spinner under it. Then the output takes the spinner's place. A step that lands after the cursor left its row is dropped, and a command worked out for such a row does not run. Each row keeps its result for the session, as before.

Alternatives considered: work out the command a second time beside the run. Rejected because go and the App Store would run their lookup twice for each row. Show the command only once the output arrives, as before. Rejected because the owner wants the person to see what runs while it runs, and some info commands, such as `mas info` and `npm view`, go to the network and take long enough to notice.

Consequences: a plugin author answers the argv and runs nothing. The host owns how every info command runs, so the sidebar and the command line run the same command the same way. For go and the App Store with no id, the sidebar shows the spinner alone for as long as the lookup takes.
