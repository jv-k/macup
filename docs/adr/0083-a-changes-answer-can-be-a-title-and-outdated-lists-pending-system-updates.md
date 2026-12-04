# ADR 0083: A changes answer can be a title, and `outdated` lists pending system updates

> Status: accepted · Date: 2026-12-04 · Deciders: John Valai

## Context

`macup outdated` kept only rows that were installed and outdated. The system plugin lists each
pending `softwareupdate` entry as `installed: false`, because the update is not on the machine yet,
so pending system updates never reached `outdated` (#299). The owner decided on 2026-12-03 that
they appear there, and that `--changes` shows the `softwareupdate` title for them (#401).

ADR 0076 gave `PackageChanges` one field, `url`. Apple publishes no page per update that
`softwareupdate` names, so the system plugin has no link to give. The only description it has is
the `Title:` line that `softwareupdate -l` prints under each label.

## Decision

**`outdated` lists every row its backend reports as outdated, installed or not.** No other
built-in reports an outdated row that is not installed, so the change reaches system alone.
`macup check` reads the same report, so a pending system update now fails `check` too.

**A changes answer is a `url`, a `title`, or both.** `PackageChanges.url` becomes optional and
gains a sibling, `title`. The text report shows the link, or the title where there is no link.
`--json` adds `changesTitle` beside `changesUrl`. The system plugin answers the title from a
second `softwareupdate -l`, which runs only under `--changes`, as ADR 0076 requires of every
lookup.

## Alternatives

- **Report a pending update as `installed: true`.** It would reach `outdated` with no host
  change, but it says something false, and `list` and the dashboard read the same field.
- **Keep `url` required and put the title in it.** Every consumer would read a sentence as a URL.
- **Parse the title in `list()` and carry it on `PackageStatus`.** It saves the second
  `softwareupdate -l`, but it adds a field every backend's status carries for one backend's
  `--changes` row.

## Consequences

- A system update's `--changes` row reads `<label>  ? → ?  <title>`. The versions stay unknown,
  because the listing reports none.
- `outdated --changes` with pending system updates runs `softwareupdate -l` twice, which is slow
  on a real machine. Without the flag it runs once.
- A plugin author can answer a title where there is no page. `apps/cli/plugins/README.md` says so.
