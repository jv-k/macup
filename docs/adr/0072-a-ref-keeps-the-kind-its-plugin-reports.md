# ADR 0070: A ref keeps the kind its plugin reports, and `kindForName` names it for an explicit install

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

The host built refs with the subtype table's kind (#138). For a plugin with no subtypes the table
falls back to the plugin id, on the claim that every such built-in's kind is its id. xcode breaks
that claim. It lists Xcode as `xcode-app` and the Command Line Tools as `xcode-clt` under the id
`xcode`, and branches on `ref.kind === 'xcode-clt'`.

Two paths handed it `kind: 'xcode'`. `update` overrode the kind of every listed ref with the table's
(#183). xcode's update then sent an outdated CLT to `mas upgrade` of Xcode. The report matches each
ref to its after snapshot by `kind/name`, so a still-outdated Xcode found no entry and read as
`updated`. `install` with explicit names built each ref from the table (#213), so
`macup xcode install "Command Line Tools"` ran `mas install` of Xcode.

An explicit install has no listing to take a kind from, and a dry run takes no snapshot
(ADR 0056). Which name is which kind is per-backend knowledge, which `CLAUDE.md` keeps inside the
plugin. The triage brief rules out subtypes or new flags on the xcode manifest.

## Decision

**A ref selected from a listing keeps the kind the listing reported.** `update` carries each listed
ref through as it is. The subtype table still chooses which listing to take (brew's `--cask`), but
it no longer sets a listed ref's kind.

**`Plugin.kindForName?(name)` is an optional operation, signalled by presence (ADR 0039).** For an
explicit name, the host asks it first and falls back to the subtype table on `undefined`. xcode
answers `xcode-app` for `Xcode` and `xcode-clt` for `Command Line Tools`, the names its `list()`
reports.

## Alternatives

- **Declare `app` and `clt` subtypes on the xcode manifest.** The table would then name both kinds,
  but every subtype gets a CLI flag and a `--subtype` value, and xcode has no applist key to give
  each. The brief rules it out.
- **Resolve the kind inside `xcode.install()`.** The plugin would branch on the name as well as the
  kind. The ref the host holds would still say `xcode`, so the report's `kind/name` lookup would
  still miss.
- **Take the kind from a listing for explicit names too.** A dry run takes no listing, and a backend
  only lists a name that is not yet installed when it happens to, as xcode does.
- **Return a whole `PackageRef` from the hook.** Only the kind is missing, and the `XCODE_ID`
  fallback in the plugin already supplies the App Store id.

## Consequences

Every built-in except xcode lists the kind the table produces, so the change shows only for xcode.
A future plugin that lists more kinds than its subtypes name implements `kindForName` and gets
correct explicit installs with no host edit. The table's id fallback stays for plugins that need no
hook, and its JSDoc no longer claims that every such plugin's kind is its id.
