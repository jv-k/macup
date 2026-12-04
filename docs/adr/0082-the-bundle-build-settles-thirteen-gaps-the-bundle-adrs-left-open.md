# ADR 0082: The bundle build settles thirteen gaps that the bundle ADRs left open

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

The bundle ADRs (0038 to 0041, 0046, 0057, 0061 to 0063 and 0080) decide the design of bundles.
The bundle core (#27) and the bundle surface (#29) are now split into sub-issues. Unattended agent
passes build them, one fresh process per issue, and a pass cannot ask a question. While the
sub-issues were drafted, thirteen questions came up that no ADR answers. Each one would stop a pass
or let two passes answer it in two ways.

These facts about the code bear on the answers:

- The bundle targets are derived from the registry (ADR 0041). Every plugin that declares `track` is
  a target. Today that is brew, npm, pnpm, pip, go, cargo and appstore, and `CONTEXT.md` lists all
  seven. ADR 0039 names only five of them as `uninstall` targets.
- The go plugin finds its binaries with `go env GOBIN GOPATH` and `go version -m <dir>`. A package's
  name is its import path, not the file name of the binary.
- `MutationReport` has one mode for each report (install, update, undo), and `exitCodeFor` holds
  each mode to its own rule.
- `MutateFailure` carries a ref and a bounded message, and nothing else.
- The self-update path downloads with `curl` through `ExecRunner`, and its dry run starts nothing.
  `docs/CODING_STANDARDS.md` says that a dry run gates every network call, with no exceptions.
- The variant-C prototype on `prototype/bundle-view` left two layouts open for `bundle diff`. #31
  said that the completion of bundle names needs an ADR.

## Decision

**1. go and cargo are `uninstall` targets.** cargo runs `cargo uninstall <name>`. go deletes the
binary that `go install` put in `$(go env GOBIN)`, or in `<first GOPATH entry>/bin` when GOBIN is
empty, which is the rule the go plugin's `list()` already follows. The plugin finds the file of
each import path from `go version -m <dir>`, then runs `rm <file>` through `ExecRunner`. A command
can do the deletion, so no file-system call bypasses the runner, and dry run, logging and
redaction hold as they do for every other verb. A dry run still runs the two queries, as a
plugin's `list()` does in every dry run, and prints the `rm` line without running it. An import
path with no binary in the directory fails that ref with a bounded message.

**2. The back-out report has its own mode.** The mode is `uninstall`. Its outcomes are `removed`,
`kept`, `failed`, `unavailable` and `planned`, and `detail` carries the reason: why a package was
kept (`claimed by <bundle>`, `tracked in the applist`, `not installed by macup`), or why it became
residue. A `failed` or `unavailable` package makes the exit non-zero. A `kept` package never does,
because a keep is the rule working (ADR 0039).

**3. A plugin marks a refusal.** `MutateFailure` gains an optional `refused` flag. A plugin sets it
when the backend refused the removal by its own rule. brew sets it when the output holds Homebrew's
"Refusing to uninstall" text. The back-out records such a package as residue with the reason
`refused`, and any other failure as `failed` (ADR 0080).

**4. A GitHub spec maps to the raw file at the default branch.** `owner/repo/path` fetches
`https://raw.githubusercontent.com/owner/repo/HEAD/<path>.yaml`, and `.yaml` is not added twice. A
spec with no path is refused with the expected form in the message. The cache is
`$XDG_CACHE_HOME/macup/bundles`, else `~/.cache/macup/bundles`. A spec caches at
`github/<owner>/<repo>/<path>.yaml`, and a URL caches at `url/<host>/<path>`. A fetched body must
pass the bundle schema before it reaches the cache.

**5. Only the bundle verbs touch the network.** `bundle install` fetches on a cache miss,
`bundle update --refresh` and `bundle install --refresh` always fetch, and `bundle fetch` fetches.
Every other verb resolves offline. An adopted spec with no cache entry is dangling there, and
degrades to its last-known set (ADR 0080).

**6. A dry run never fetches.** On a cache miss it prints the `[dry-run] curl ...` line and stops
resolve with a hint to run `macup bundle fetch <ref>` first. It writes no cache.

**7. A back-out removes the union of the fresh resolution and the last-known set.** A moved
bundle's surplus that macup installed then comes off with the rest of the bundle, under the usual
provenance and refcount rules. A bundle that is only in `state.yaml` uses its last-known set.

**8. `bundle diff` prints as `macup list` prints.** Rows are grouped by target, with `added` and
`removed` markers on the rows, and a final "No longer listed" section that names what `--prune`
would take.

**9. The shells complete bundle names by calling `macup bundle list --names` at TAB time.** The
flag is hidden: help and the docs reference do not list it. It prints one name per line, and the
names include inline definitions and cached remotes, so the completion matches what the ladder
(ADR 0062) can reach.

**10. `bundle export` prints a standalone bundle file.** A file or a cached remote prints its bytes
as stored. An inline definition prints its serialized body, which parses as a bundle file.

**11. `macup list` does not show where a pin came from.** ADR 0057 keeps the pin column out of
ordinary reports, and no use case asks for it in `list`.

**12. `bundle update` returns two reports and renders one table.** The operation returns the place
phase as an install report, the upgrade phase as an update report, the surplus list, and the prune
report when one ran. The command renders them as the one table of ADR 0063. Exit follows the fully
realized rule (ADR 0038), and a prune that leaves residue is non-zero.

**13. Two cached origins that answer one bare name resolve in sorted path order.** The first
wins, and the shadow warning names both (ADR 0062).

## Alternatives

- go with no `uninstall`, so every go package becomes residue `unavailable`. No new code, and a go
  bundle could never be backed out.
- Delete the go binary with `fs.unlink`. One call fewer, and it bypasses the dry-run, logging and
  redaction that `ExecRunner` carries.
- Back-out outcomes in the install vocabulary. No new mode, and `installed` and `already-present`
  say nothing true about a removal.
- Read Homebrew's refusal text in the host. No contract change, and the host would learn one
  backend's wording, which the plugin contract exists to contain.
- A spec that names a branch or a tag. More precise, and a second grammar to parse before anyone
  asks for it. `HEAD` follows the repository's default branch.
- Let every verb fetch on a cache miss. A new laptop's first `macup update` would complete the
  bundle, at the cost of network inside every resolve, which ADR 0038 kept clear.
- A read-only fetch under dry run. A first preview would work on a new machine, and it breaks the
  rule that a dry run makes no network call.
- Back out the fresh resolution only. Simpler, and surplus that macup put on the machine would stay
  after the bundle is gone.
- One table in the shape of the mutation report for `bundle diff`. It reads as a plan, and `diff`
  plans nothing.
- Glob the bundles directory in the shell. Free at TAB time, and it misses inline bundles and
  cached remotes.
- A pin source in `macup list`. It explains a withheld upgrade, and it adds a column to every
  ordinary listing for a question that `bundle show` already answers.
- A new report mode for `bundle update`. One document, and a second copy of the install and update
  outcomes.

## Consequences

- The `Plugin` contract gains one optional field, `MutateFailure.refused`, beside the `uninstall`
  method of ADR 0039.
- The go plugin's `uninstall` runs `rm` on a path it read from `go version -m`. A reviewer reads the
  whole deletion surface in one function.
- A new laptop that adopts a spec runs `macup bundle install` or `macup bundle fetch` once before
  plain verbs see that bundle. `doctor` already says so (ADR 0080).
- Each TAB after a bundle verb starts macup once. The compiled binary keeps that cost low
  (ADR 0065).
- `CONTEXT.md` gains the back-out outcome terms when the back-out lands.
- ADR 0039 carries a dated note that go and cargo are `uninstall` targets.
- PRD section 5.8 picks these up in the single pass that #80 owns.

## Amendment: each cache entry keeps its origin in a file beside it (2026-12-04, #400)

The layout in decision 4 keeps no URL scheme, so the origin of a cached remote could not be rebuilt
from its path: an `http://` URL came back as `https://`. Each fetch now writes `<entry>.origin` beside
the cached body, holding the reference as given, and the cache rung reads the origin from it. An
entry cached before this change has no such file and falls back to its path, with `https` for a URL.

A spec that ends in `.yml` or `.yaml` stays a local path, as the classifier reads it. A remote
`.yml` file is named by its full URL, which the origin file keeps whole.
