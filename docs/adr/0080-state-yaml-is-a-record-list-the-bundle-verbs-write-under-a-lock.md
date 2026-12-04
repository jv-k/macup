# ADR 0080: `state.yaml` is a versioned record list that the bundle verbs write under a lock, and `doctor` reports bundle drift without repairing it

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

`$XDG_STATE_HOME/macup/state.yaml` holds observed per-machine fact, as against the declared intent
in `applist.yaml`. It is never committed, and it is different on every machine. Four rulings fixed
its payload without writing down its shape:

- Provenance (ADR 0038, ADR 0039): flat and global, genuine additions only, written by bundle
  adoption alone. The refcount is derived from the applist and the resolved sets, never stored.
- Residue (ADR 0039): what a back-out should have removed and could not.
- Last-known set (ADR 0062, ADR 0063): the resolution of each adopted bundle as of the last
  `bundle install` or `bundle update`, keyed by the portable identity that `bundles:` records. A
  dangling reference degrades to it, and a fresh resolution is compared with it to find a moved
  bundle.

ADR 0063 also named the six inputs of `doctor`'s bundle drift report: dangling references, shadowed
names, moved bundles, surplus packages, residue, and a disagreement between the applist and the
state file. It left open what `doctor` prints and whether it repairs.

Some facts about the code bear on the answer. No code reads or writes `state.yaml` yet. The applist
store (`apps/cli/src/config/store.ts`) edits through the YAML syntax tree to keep comments, takes a
backup before each write, and writes atomically with the exported `atomicWriteFile`. The run records
of ADR 0078 already live in the state directory as plain YAML, checked with zod and written
atomically. `doctor` reports a list of sections of `CheckResult` (level, label, detail, hint), its
`--json` output is the same `DoctorReport`, it exits 1 only on an error, and it never mutates. A
scheduled run (ADR 0079) can run `macup` while a person runs another command.

## Decision

**The file is one versioned document with three record lists.**

```yaml
version: 1
provenance:
  - {target: brew, kind: cask, name: iterm2, at: 2026-12-03T10:00:00Z}
  - {target: npm, name: typescript, at: 2026-12-03T10:00:00Z}
residue:
  - {target: appstore, name: Xcode, bundle: jv-k/bundles/base,
     reason: declined-elevation, at: 2026-12-03T11:00:00Z}
bundles:
  jv-k/bundles/base:
    source: {kind: cache, origin: jv-k/bundles/base}
    resolvedAt: 2026-12-03T10:00:00Z
    packages:
      - {target: brew, kind: formula, name: ripgrep}
    pins:
      - {target: brew, name: node, version: "22"}
```

Every package is a record with `target`, an optional `kind` (`formula` or `cask` for brew, as
ADR 0035 splits them) and `name`. A record list, not the applist's target-keyed shape, because a
file that macup alone writes gains nothing from looking like the applist, and a record can take a
new field without a migration.

**Provenance names no bundle.** It answers one question: did macup install this package? A
per-bundle tag would go wrong as soon as bundle A is backed out while bundle B still claims the
package, and a list of every claimant would be the stored refcount that ADR 0039 rejected. Surplus
is derived instead: a package is surplus for a bundle when it is in that bundle's last-known set,
not in its fresh resolution, has provenance, and nothing else claims it.

**Names are stored as the backend reports them, and compared by identity.** The name in a record
is the name the backend's `list()` reports after the install. Every comparison (refcount, surplus,
residue, moved) goes through the plugin's `packageIdentity` rule (ADR 0074), never through the text
of the name.

**A residue record carries the reason, and it clears itself.** It holds the package, the bundle
whose back-out left it, a reason (`refused`, `unavailable`, `declined-elevation` or `failed`) and a
time. It stops being residue when a run sees that the package is gone, or when the applist or an
adopted bundle claims the package again. Its provenance record stays while the residue exists, so a
later back-out can still remove the package.

**A last-known set holds packages, pins, its source and a time, and only packages decide moved.**
The pins are kept so that a dangling bundle is still maintained under its own pins. A change to a
pin alone is not movement, because the moved warning names additions and surplus, and a pin is
neither. `bundle uninstall` deletes the entry.

**`bundle uninstall` also accepts a bundle that is only in state.** When a person deletes a name
from `bundles:` by hand, its last-known set stays behind. `bundle uninstall <name>` backs that
bundle out from its last-known set under the usual refcount, provenance and confirmation rules
(ADR 0039), and then deletes the entry. One verb removes a bundle whichever way its name left the
applist.

**The writer is simple.** It parses the file, checks it with zod, and writes it with
`atomicWriteFile`. It keeps no backup: there are no comments to keep, and a lost provenance record
causes under-removal, the safe direction. The file carries `version: 1` from the first write. A file
that declares a newer version is refused, as the applist is. A migration runs when the file is read
and reaches the disk at the next write.

**Only the three bundle verbs write, and they hold a lock.** `bundle install`, `bundle update` and
`bundle uninstall` write `state.yaml`. Each takes an exclusive `state.yaml.lock` for its
read-modify-write. The lock records the process ID, and a lock whose process has ended is stale and
is taken over. A second bundle verb that finds a live lock stops with an error that says another
macup run holds the state lock. Every other verb only reads. A reader hides a residue record whose
package is gone. The record leaves the disk at the next bundle verb.

**A damaged file stops the writers, not the readers.** A file that does not parse or fails zod is
never treated as empty, because an empty file would drop every last-known set and a dangling bundle
would stop being maintained without notice (#81 item 5). The three bundle verbs abort at resolve
with a config error (ADR 0038). A verb that only reads warns once, skips the moved and dangling
checks, and exits non-zero if an adopted bundle is dangling. `doctor` reports an error whose hint is
to delete the file.

**`doctor` reports bundle drift in a new Bundles section, with no new fields, and repairs
nothing.** Each finding is one `CheckResult`, so `--json` keeps the `DoctorReport` type. `doctor`
stays read-only and has no `--fix`: each finding's hint names the command that acts on it.

| Finding | Level | Hint |
| --- | --- | --- |
| `state.yaml` does not parse or fails its schema | error | delete the file |
| Dangling reference with no last-known set | error | restore the definition, or `bundle uninstall` |
| Dangling reference with a last-known set | warning | restore the definition |
| Shadowed name | warning | rename one definition, or name it by path |
| Moved bundle | warning | `bundle update <name>` |
| Surplus package | warning | `bundle update <name> --prune` |
| Residue | warning | `bundle uninstall <name>` again, or remove it by hand |
| In `bundles:` with no state on this machine | warning | `bundle install <name>` |
| Last-known set whose name is gone from `bundles:` | warning | `bundle uninstall <name>` |

Only two findings are errors, the two where a bundle's packages can no longer be maintained or
the file cannot be read. ADR 0039 and ADR 0063 already made residue and surplus warnings.

## Alternatives

- The applist's target-keyed shape. Easy to read, but it has no place for a per-record time or
  any later field, and nobody edits the file by hand.
- Provenance tagged with the bundle that installed it. Useful for an audit, and wrong after a
  back-out that leaves the package for another bundle.
- Provenance that lists every claimant. A stored refcount, which drifts the moment someone edits
  the committed applist (ADR 0039).
- Store names as the bundle wrote them. Simpler, and one package can then appear twice under two
  spellings.
- Clear residue only by a retried back-out. A package the person removed by hand would stay
  listed until the next bundle verb looked at it.
- Pins count as movement. The moved warning would need a third part for changed pins.
- No pins in the last-known set. A dangling bundle would lose its own pins until it resolves
  again.
- `bundle forget <name>` to drop a state-only entry and leave its packages. A new verb, and the
  packages keep provenance that nothing can act on.
- Reuse `store.ts`. One write model, but its syntax-tree editing and backups do nothing for a
  file with no comments.
- Keep one backup, `state.yaml.bak`. Recovery from a bad write, and a second file that can go
  stale.
- Every verb aborts on a damaged file. The strictest rule, and one bad file stops every
  scheduled update.
- Move a damaged file aside and start empty. Every later back-out then removes nothing, without
  saying why.
- No lock. The last write wins, and two bundle commands at once can lose provenance.
- Any verb writes, under the lock. The scheduled run would contend for the lock to clear
  residue that every reader already hides.
- Finding codes on `CheckResult`. Scripts could filter without matching labels. It can be added
  later without a breaking change, and no consumer asks for it now.
- `doctor --fix`. It would make `doctor` a mutating command, and every repair that matters
  already has its own verb with its own confirmation.
- Every dangling reference is an error. A dangling bundle with a last-known set is still
  maintained, so failing `doctor` for it overstates the problem.
- Residue is an error. ADR 0039 placed it beside the `Stale pin` and `Stale skip` warnings.

## Consequences

- The bundle core (#27) can write the state module from this ADR: the zod schema, the reader, the
  writer, the lock, and the migration hook.
- `bundle uninstall` (#29) gains the state-only path, and its resolution first checks `bundles:`,
  then the last-known sets.
- `doctor` gains a Bundles section. It needs the resolver (for dangling and shadowed names) and the
  state reader, and it runs no backend beyond the `list()` probes it already runs.
- The state directory now holds `state.yaml`, `state.yaml.lock`, the run records of ADR 0078 and the
  scheduled-run logs of ADR 0079. Each has its own writer.
- `CONTEXT.md` gains the state lock and amends Residue and Last-known set to match.
- PRD section 5.8 picks this up in the single PRD pass that #80 owns.

## Amendment: App Store records carry the app id (2026-12-04, #431)

The rule "Names are stored as the backend reports them, and compared by identity" is amended for
App Store records. ADR 0090 adds an optional `id` to every record. An App Store record carries the
app's id beside its name, and two records that both carry an id are one package when the target and
id match, whatever each is named. A record with no id, such as one an older macup wrote, is still
compared by target, kind and identity. The field came with no format bump, as this ADR allows.
